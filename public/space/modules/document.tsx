/**
 * The items of what's shown as one document: each item's text is a segment of one editor (interact's
 * `segments`), so writing moves across items as it does in a document, Enter starts a new item, and
 * deleting the line break between two joins them. Each item stays an item in the core, so links,
 * backlinks, search and tables keep working on it.
 *
 * What's written is saved per item, as one splice of its text from what the node holds; a new
 * segment is a new item, a joined one is emptied and hidden from the container (the core removes
 * nothing). The order is the container's `order`, kept as a Loro movable list so reorders made at
 * once on two devices merge. A change made elsewhere, to a text or to the order, is laid into the
 * document over what isn't saved yet.
 */
import { createEffect, createSignal, on, onCleanup, onMount, Show, untrack, type JSX } from "solid-js";
import { ChangeSet, Prec, StateEffect, StateField, type ChangeSpec } from "@codemirror/state";
import { Decoration, EditorView, keymap } from "@codemirror/view";
import { syntaxTree } from "@codemirror/language";
import { startCompletion } from "@codemirror/autocomplete";
import { fromElsewhere, segments, suggestions, viewUpdates } from "@pterror/interact-editor";
import { make } from "../../../src/inputs.ts";
import type { Action, Json, Outcome } from "../../../src/actions.ts";
import { splice, textOf, titleOf, type Thing } from "../../things.ts";
import { extensions, toolsWith, type EditorCommands, type Suggest } from "../../text/editor.tsx";
import { Failed, saveField, useFailure } from "../../failure.tsx";
import { BlockHandle, type Turning } from "../block-handle.tsx";
import { opt, options, type Obj } from "../options.ts";

export interface DocumentOptions {
  /** The kind of item each segment is. */
  kind: string;
  /** Whether the container's title is edited at the top of the document. */
  title: boolean;
  /** Shown in the empty segment that holds the cursor. */
  placeholder: string;
  /** How long after the last keystroke what's written is saved, in ms; it's saved at once when the document loses focus. */
  wait: number;
  /** Whether the block under the pointer shows a handle to add a block, drag it and open its menu. */
  handles: boolean;
}

export const documentOptions = options({
  kind: opt.text("block"),
  title: opt.bool(true),
  placeholder: opt.text("Write, or press Enter for a new block"),
  wait: opt.int(600),
  handles: opt.bool(false),
});

export const decodeDocument = (o: Obj): DocumentOptions => documentOptions.decode(o);

export interface DocumentNeeds {
  act: (action: Action) => Promise<Outcome>;
  editor: EditorCommands;
  shown: () => Thing | null;
  /** What to suggest while writing, asked in order. */
  suggest: readonly Suggest[];
  /** The types a block's menu can turn it into. */
  turnings: () => readonly Turning[];
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function document(o: DocumentOptions, n: DocumentNeeds) {
  return { draw: () => <Document o={o} n={n} /> };
}

const isDatabase = (t: Thing) => t.typed?.kind === "place" && t.typed.place === "database";

function Document(props: { o: DocumentOptions; n: DocumentNeeds }) {
  const page = () => {
    const p = props.n.shown();
    return p === null || isDatabase(p) ? null : p;
  };
  return (
    <Show when={page()?.id} keyed>
      {(id) => <Page o={props.o} n={props.n} id={id} page={page} />}
    </Show>
  );
}

/**
 * What is known of one item: the text the node holds, as last heard or last saved; whether a save of
 * it is out; the text heard when the last save went out, which a read answered before that save
 * landed may still show; and whether the container has listed it since it was known here.
 */
interface Held {
  node: string;
  saving: boolean;
  stale: string | null;
  listed: boolean;
}

/** What the node holds of a page: its items in the order it lists them, with their texts, and its movable list, if its order is one. */
interface Heard {
  items: readonly { id: string; text: string }[];
  list: readonly string[] | null;
}

type LoroChange = { movableList: string; move: number; to: number } | { movableList: string; insert: number; value: Json } | { movableList: string; push: Json };

/** The indexes in `places` of a longest run of them that rises. */
function rising(places: readonly number[]): Set<number> {
  /** For each length of run, the index of the place ending the run of that length that ends lowest. */
  const tails: number[] = [];
  const prior: number[] = [];
  places.forEach((p, i) => {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((places[tails[mid] ?? 0] ?? 0) < p) lo = mid + 1;
      else hi = mid;
    }
    prior[i] = lo > 0 ? (tails[lo - 1] ?? -1) : -1;
    tails[lo] = i;
  });
  const kept = new Set<number>();
  for (let i = tails[tails.length - 1] ?? -1; i >= 0; i = prior[i] ?? -1) kept.add(i);
  return kept;
}

/**
 * The movable-list changes that put `want` in its order within `ids`, the ids of a container's
 * `order`, and the list they leave. Ids `want` doesn't name keep their places among the rest; the
 * most of `want` already in order stay where they are, so one block dragged is one move.
 */
export function orderChanges(ids: readonly string[], want: readonly string[], list = "ids"): { changes: LoroChange[]; result: string[] } {
  const now = [...ids];
  const present = want.filter((id) => now.includes(id));
  const keep = new Set([...rising(present.map((id) => now.indexOf(id)))].map((i) => present[i]));
  const changes: LoroChange[] = [];
  let prior: string | undefined;
  for (const id of want) {
    if (!keep.has(id)) {
      const from = now.indexOf(id);
      if (from >= 0) now.splice(from, 1);
      const next = want.slice(want.indexOf(id) + 1).find((x) => now.includes(x));
      const to = prior !== undefined ? now.indexOf(prior) + 1 : next !== undefined ? now.indexOf(next) : now.length;
      now.splice(to, 0, id);
      changes.push(from >= 0 ? { movableList: list, move: from, to } : { movableList: list, insert: to, value: id });
    }
    prior = id;
  }
  return { changes, result: now };
}

/** The empty segment holding the cursor shows what to do there. */
const placeholderLine = (text: string) =>
  EditorView.decorations.compute(["doc", "selection"], (state) => {
    const line = state.doc.lineAt(state.selection.main.head);
    return state.doc.length === 0 || line.length > 0 ? Decoration.none : Decoration.set([Decoration.line({ attributes: { "data-placeholder": text } }).range(line.from)]);
  });

/** Enter inside a fenced code block is a line of the code, not a new block. */
const codeLines = Prec.high(
  keymap.of([
    {
      key: "Enter",
      run: (v) => {
        const range = v.state.selection.main;
        for (let node: ReturnType<ReturnType<typeof syntaxTree>["resolveInner"]> | null = syntaxTree(v.state).resolveInner(range.head, -1); node !== null; node = node.parent) {
          if (node.name !== "FencedCode") continue;
          const close = node.lastChild;
          const closed = close !== null && close.name === "CodeMark" && close.from > (node.firstChild?.to ?? node.from);
          if (closed && range.head >= v.state.doc.lineAt(close.from).from) return false;
          v.dispatch(v.state.replaceSelection("\n"), { userEvent: "input", scrollIntoView: true });
          return true;
        }
        return false;
      },
    },
  ]),
);

function Page(props: { o: DocumentOptions; n: DocumentNeeds; id: string; page: () => Thing | null }) {
  const { o, n, id } = props;
  const changing = useFailure();
  const items = (t: Thing | null) => (t?.contains ?? []).filter((c) => c.held && c.kind === o.kind);
  /** The page while it is the one shown. */
  const here = () => {
    const p = props.page();
    return p?.id === id ? p : null;
  };
  /**
   * What the node holds of the page, as last heard while it was shown, which a save made on leaving
   * goes by. Copied out: the store reconciles what was shown into the next page shown.
   */
  let seen: Heard = { items: [], list: null };
  const heard = (): Heard => {
    const p = untrack(here);
    if (p !== null) seen = { items: items(p).map((b) => ({ id: b.id, text: textOf(b) })), list: p.typed?.kind === "page" && p.typed.orderList !== null ? [...p.typed.orderList] : null };
    return seen;
  };
  const first = heard().items;
  const s = segments({ initial: first.map((b) => ({ key: b.id, text: b.text })) });
  /** Each segment's item, by the segment's key; a segment a split made has none until its item is made. */
  const itemOf = new Map<string, string>(first.map((b) => [b.id, b.id]));
  const held = new Map<string, Held>(first.map((b) => [b.id, { node: b.text, saving: false, stale: null, listed: true }]));
  /** Items this document hid from the container by joining them into another; a segment brought back by undo shows its item again. */
  const hidden = new Set<string>();
  /** The items the document has shown, in order, so a segment gone from it is known to have been joined. */
  let order = first.map((b) => b.id);
  /**
   * The container's order as this document last wrote it: the movable list it left, and the lists a
   * read answered before the write landed may still show (the one heard when it went out, and none
   * while a plain order is replaced), which the document doesn't lay in.
   */
  let written: { list: string[]; stale: ReadonlySet<string> } | null = null;
  let making = 0;
  let copies = 0;
  const [view, setView] = createSignal<EditorView | null>(null);
  let host!: HTMLDivElement;
  let frame!: HTMLDivElement;
  const [focusing, setFocusing] = createSignal(0);

  const keyOf = (item: string): string | undefined => {
    for (const [k, v] of itemOf) if (v === item) return k;
    return undefined;
  };
  const textIn = (v: EditorView, key: string): string | undefined => {
    const seg = s.of(v.state).find((x) => x.key === key);
    return seg === undefined ? undefined : v.state.sliceDoc(seg.from, seg.to);
  };
  const heardText = (item: string) => {
    return heard().items.find((x) => x.id === item)?.text ?? null;
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  let waiting = false;
  let running: Promise<boolean> | null = null;
  let again: Promise<boolean> | null = null;


  /** Moves the segments the container lists into its order, unless a write of this document's is due, out, or not yet heard back. */
  const follow = (v: EditorView, page: Heard) => {
    if (waiting || running !== null || again !== null) return;
    if (written !== null) {
      if (written.stale.has(JSON.stringify(page.list))) return;
      written = null;
    }
    const listedItems = page.items.map((b) => b.id).filter((item) => !hidden.has(item));
    const listed = new Set(listedItems.map(keyOf).filter((k): k is string => k !== undefined));
    const want = listedItems.map(keyOf).filter((k): k is string => k !== undefined);
    for (let i = 0; i < want.length; i++) {
      const at = s.of(v.state).map((x) => x.key).filter((k) => listed.has(k));
      const w = want[i];
      const c = at[i];
      if (w !== undefined && c !== undefined && w !== c) s.move(v, w, c, false);
    }
  };

  /** Lays what the node holds into the document: items new to it, items gone from it, each item's text over what isn't saved yet, and its order. */
  const receive = () => {
    const v = view();
    if (v === null) return;
    const page = heard();
    const now = page.items;
    let prior: string | undefined;
    for (const b of now) {
      const key = keyOf(b.id);
      const text = b.text;
      if (key === undefined) {
        if (making === 0 && !hidden.has(b.id)) {
          s.insert(v, prior, b.id, text);
          itemOf.set(b.id, b.id);
          held.set(b.id, { node: text, saving: false, stale: null, listed: true });
          order = [...order, b.id];
          prior = b.id;
        }
        continue;
      }
      prior = key;
      const h = held.get(b.id);
      if (h === undefined) continue;
      h.listed = true;
      if (h.saving) continue;
      if (h.stale !== null && text === h.stale) continue;
      h.stale = null;
      const shown = textIn(v, key);
      if (shown === undefined || text === h.node) continue;
      const theirs = between(h.node, text);
      const changes: { from: number; to: number; insert: string }[] = [];
      theirs.map(between(h.node, shown), true).iterChanges((from, to, _fromB, _toB, inserted) => {
        changes.push({ from, to, insert: inserted.toString() });
      });
      h.node = text;
      if (changes.length > 0) s.replace(v, key, changes);
    }
    if (making > 0) return;
    const there = new Set(now.map((b) => b.id));
    for (const seg of s.of(v.state)) {
      const item = itemOf.get(seg.key);
      const h = item === undefined ? undefined : held.get(item);
      if (item === undefined || h === undefined || there.has(item) || hidden.has(item) || h.saving || !h.listed) continue;
      if (v.state.sliceDoc(seg.from, seg.to) === h.node) {
        s.remove(v, seg.key);
        itemOf.delete(seg.key);
        order = order.filter((x) => x !== item);
      }
    }
    follow(v, page);
  };

  /** Saves one item's text as the splice from what the node holds. */
  const save = (item: string, h: Held, text: string): Promise<unknown> | null => {
    const change = splice(h.node, text);
    if (change === null) return null;
    h.saving = true;
    h.stale = heardText(item);
    return changing.attempt(n.act({ do: "edit", scope: item, prop: "text", ...change })).then((out) => {
      h.saving = false;
      if (out.ok) h.node = text;
      else h.stale = null;
    });
  };

  /** Writes the container's order as `next`, the items in the order the document shows them; answers whether the container took it. */
  const saveOrder = async (next: readonly string[]): Promise<boolean> => {
    const page = heard();
    const heardItems = page.items.map((b) => b.id).filter((item) => !hidden.has(item));
    const known = new Set(heardItems);
    const mine = new Set(next);
    const shared = heardItems.filter((item) => mine.has(item));
    if (next.every((item, i) => known.has(item) && shared[i] === item)) return true;
    const listKey = JSON.stringify(page.list);
    const list = written?.stale.has(listKey) === true ? written.list : page.list;
    let out: Outcome;
    if (list === null) {
      // The order is a plain list or none, which a change can't edit: it's replaced by a movable list.
      const whole = orderChanges(heardItems, next).result;
      written = { list: whole, stale: new Set([listKey, "null"]) };
      const cleared = await changing.attempt(n.act({ do: "set", scope: id, prop: "order", value: null }));
      out = cleared.ok ? await changing.attempt(n.act({ do: "change", scope: id, prop: "order", changes: whole.map((item) => ({ movableList: "ids", push: item })) })) : cleared;
    } else {
      const c = orderChanges(list, next);
      if (c.changes.length === 0) return true;
      written = { list: c.result, stale: new Set([listKey]) };
      out = await changing.attempt(n.act({ do: "change", scope: id, prop: "order", changes: c.changes }));
    }
    if (!out.ok) written = null;
    return out.ok;
  };

  /** Saves what `v` shows: new items first, then each changed item's text, joined items emptied and hidden, then the order. Answers whether the order was taken. */
  const write = async (v: EditorView): Promise<boolean> => {
    const segs = s.of(v.state).map((x) => ({ key: x.key, text: v.state.sliceDoc(x.from, x.to) }));
    for (const seg of segs) {
      if (itemOf.has(seg.key) || (segs.length === 1 && seg.text === "")) continue;
      making++;
      const made = await changing.attempt(n.act(make(o.kind, { in: id, props: { text: seg.text }, readers: [`read@${id}`] })));
      making--;
      if (!made.ok || made.made === undefined) return false;
      itemOf.set(seg.key, made.made);
      held.set(made.made, { node: seg.text, saving: false, stale: null, listed: false });
    }
    const work: Promise<unknown>[] = [];
    for (const seg of segs) {
      const item = itemOf.get(seg.key);
      const h = item === undefined ? undefined : held.get(item);
      if (item === undefined || h === undefined) continue;
      if (hidden.has(item)) {
        hidden.delete(item);
        h.listed = false;
        work.push(changing.attempt(n.act({ do: "unrelate", scope: id, rel: "hides", to: item })));
      }
      const saving = save(item, h, seg.text);
      if (saving !== null) work.push(saving);
    }
    const kept = new Set(segs.map((x) => itemOf.get(x.key)));
    for (const item of order) {
      if (kept.has(item) || hidden.has(item)) continue;
      hidden.add(item);
      const h = held.get(item);
      const emptying = h === undefined ? null : save(item, h, "");
      if (emptying !== null) work.push(emptying);
      work.push(changing.attempt(n.act({ do: "relate", scope: id, rel: "hides", to: item })));
    }
    await Promise.all(work);
    order = segs.map((x) => itemOf.get(x.key)).filter((x): x is string => x !== undefined);
    return saveOrder(order);
  };

  /** Saves what `v` shows once any write under way is done; answers whether the order was taken. */
  const flush = (v: EditorView): Promise<boolean> => {
    clearTimeout(timer);
    waiting = false;
    if (running === null) {
      running = write(v).finally(() => {
        running = null;
        receive();
      });
      return running;
    }
    again ??= running.then(() => {
      again = null;
      return flush(v);
    });
    return again;
  };

  /** The segment being dragged, whose lines are marked so it can be drawn as lifted out. */
  const setDragged = StateEffect.define<string | undefined>();
  const dragged = StateField.define<string | undefined>({
    create: () => undefined,
    update: (key, tr) => tr.effects.reduce((k, e) => (e.is(setDragged) ? e.value : k), key),
    provide: (field) =>
      EditorView.decorations.compute([field, "doc"], (state) => {
        const seg = s.of(state).find((x) => x.key === state.field(field));
        if (seg === undefined) return Decoration.none;
        const marks = [];
        for (let pos = seg.from; pos <= seg.to; ) {
          const line = state.doc.lineAt(pos);
          marks.push(Decoration.line({ class: "block-dragged" }).range(line.from));
          pos = line.to + 1;
        }
        return Decoration.set(marks);
      }),
  });

  /** The segments' keys, heard as they change, and the key a drag holds, let go of when its segment goes. */
  const keysHeard = new Set<() => void>();
  let holding: string | undefined;
  const holdHeard = new Set<() => void>();
  const hold = (key: string | undefined) => {
    if (key === holding) return;
    holding = key;
    for (const l of holdHeard) l();
  };

  onMount(() => {
    const formatting = toolsWith(n.editor.icon);
    let unprovide: (() => void)[] = [];
    const stopProviding = () => {
      for (const u of unprovide) u();
      unprovide = [];
    };
    const v: EditorView = new EditorView({
      parent: host,
      doc: s.doc,
      extensions: [
        codeLines,
        s.extension,
        extensions("Page", o.placeholder, "markdown"),
        placeholderLine(o.placeholder),
        dragged,
        ...(n.suggest.length === 0 ? [] : [suggestions(n.suggest)]),
        EditorView.updateListener.of((u) => {
          if (!u.transactions.some((t) => t.docChanged && !fromElsewhere(t))) return;
          clearTimeout(timer);
          waiting = true;
          timer = setTimeout(() => void flush(v), o.wait);
        }),
        EditorView.domEventHandlers({
          focusin: () => {
            stopProviding();
            unprovide = formatting.map((tool) => n.editor.provide(tool.id, { run: () => tool.run(v) }));
          },
          focusout: (e) => {
            if (e.relatedTarget instanceof Node && v.dom.contains(e.relatedTarget)) return;
            stopProviding();
            void flush(v);
          },
        }),
      ],
    });
    let keys = s.of(v.state).map((x) => x.key).join(" ");
    const stopHearing = viewUpdates(v, (u) => {
      const now = s.of(u.state).map((x) => x.key);
      const joined = now.join(" ");
      if (joined === keys) return;
      keys = joined;
      if (holding !== undefined && !now.includes(holding)) hold(undefined);
      for (const l of keysHeard) l();
    });
    setView(v);
    onCleanup(() => {
      stopHearing();
      stopProviding();
      setView(null);
      void flush(v).finally(() => { v.destroy(); });
    });
  });

  createEffect(on(() => items(here()).map((b) => `${b.id} ${textOf(b)}`).join("\n"), receive, { defer: true }));
  createEffect(on(focusing, (k) => {
    const v = view();
    if (k === 0 || v === null) return;
    v.focus();
    v.dispatch({ selection: { anchor: 0 } });
  }, { defer: true }));

  /** The block's segment in `v`, and the line before it. */
  const segmentOf = (v: EditorView, key: string) => {
    const seg = s.of(v.state).find((x) => x.key === key);
    if (seg === undefined) return null;
    const line = v.state.doc.lineAt(seg.from);
    return { seg, before: line.number > 1 ? v.state.doc.line(line.number - 1).text : "" };
  };

  const blockActions = (v: EditorView) => ({
    reorder: (key: string, target: string, after: boolean) => {
      s.move(v, key, target, after);
      return flush(v);
    },
    add: (key: string) => {
      const made = `+copy${String(++copies)}`;
      s.insert(v, key, made, "");
      const seg = s.of(v.state).find((x) => x.key === made);
      if (seg === undefined) return;
      v.focus();
      v.dispatch({ changes: { from: seg.from, insert: "/" }, selection: { anchor: seg.from + 1 }, userEvent: "input.type" });
      startCompletion(v);
    },
    duplicate: (key: string) => {
      const at = segmentOf(v, key);
      if (at === null) return;
      s.insert(v, key, `+copy${String(++copies)}`, v.state.sliceDoc(at.seg.from, at.seg.to));
      void flush(v);
    },
    remove: (key: string) => {
      const all = s.of(v.state);
      const i = all.findIndex((x) => x.key === key);
      const seg = all[i];
      if (seg === undefined) return;
      const whole = all.length === 1 ? { from: seg.from, to: seg.to } : i === 0 ? { from: seg.from, to: seg.to + 1 } : { from: seg.from - 1, to: seg.to };
      v.dispatch({ changes: whole, userEvent: "delete" });
    },
    turn: (key: string, to: Turning) => {
      const at = segmentOf(v, key);
      if (at === null) return;
      const t = to.turn(v.state.sliceDoc(at.seg.from, at.seg.to), at.before);
      v.focus();
      v.dispatch({ changes: { from: at.seg.from, to: at.seg.to, insert: t.text }, selection: { anchor: at.seg.from + t.cursor }, userEvent: "input" });
    },
  });

  const day = () => {
    const t = props.page()?.typed;
    return t?.kind === "page" ? t.day : null;
  };
  return (
    <article class="page document">
      <Show when={o.title ? props.page() : null}>
        {(t) => (
          <h1 class="page-heading">
          <input
            class="page-title"
            aria-label="Title"
            placeholder="Untitled"
            value={titleOf(t())}
            onKeyDown={(e) => {
              if (e.key !== "Enter" && e.key !== "ArrowDown") return;
              e.preventDefault();
              setFocusing((k) => k + 1);
            }}
            onChange={(e) => {
              const value = e.currentTarget.value;
              void saveField(changing.attempt, () => n.act({ do: "set", scope: id, prop: t().typed?.kind === "page" ? "title" : "name", value }), e.currentTarget, () => titleOf(t()));
            }}
          />
          </h1>
        )}
      </Show>
      <Show when={day() !== null}>
        <p class="page-day">Daily note</p>
      </Show>
      <div class="document-frame" ref={frame}>
        <div class="editor document-body" data-editor="document" data-language="markdown" ref={host} />
        <Show when={o.handles ? view() : null}>
          {(v) => (
            <BlockHandle
              view={v()}
              of={s.of}
              drawn={{ watch: (l) => { keysHeard.add(l); return () => { keysHeard.delete(l); }; } }}
              held={{ get: () => holding, set: hold, watch: (l) => { holdHeard.add(l); return () => { holdHeard.delete(l); }; } }}
              {...blockActions(v())}
              turnings={n.turnings()}
              dragging={(key) => { v().dispatch({ effects: setDragged.of(key) }); }}
              frame={frame}
              icon={n.icon}
            />
          )}
        </Show>
      </div>
      <div
        class="document-end"
        aria-hidden="true"
        onMouseDown={(e) => {
          const v = view();
          if (v === null) return;
          e.preventDefault();
          v.focus();
          v.dispatch({ selection: { anchor: v.state.doc.length } });
        }}
      />
      <Failed reason={changing.failed()} />
    </article>
  );
}

/** The change from one text to another, as one replacement of what differs. */
function between(was: string, now: string): ChangeSet {
  const c = splice(was, now);
  const spec: ChangeSpec = c === null ? [] : { from: c.index, to: c.index + c.deleteCount, insert: c.insert };
  return ChangeSet.of(spec, was.length);
}
