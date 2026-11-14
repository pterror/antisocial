/**
 * The items of what's shown as one document: each item's text is a segment of one editor (interact's
 * `segments`), so writing moves across items as it does in a document, Enter starts a new item, and
 * deleting the line break between two joins them. Each item stays an item in the core, so links,
 * backlinks, search and tables keep working on it.
 *
 * What's written is saved per item, as one splice of its text from what the node holds; a new
 * segment is a new item, a joined one is emptied and hidden from the container (the core removes
 * nothing), and the order is the container's `order`. A change made elsewhere is laid into its
 * segment over what isn't saved yet.
 */
import { createEffect, createSignal, on, onCleanup, onMount, Show, untrack } from "solid-js";
import { ChangeSet, type ChangeSpec } from "@codemirror/state";
import { Decoration, EditorView } from "@codemirror/view";
import { fromElsewhere, segments } from "@pterror/interact-editor";
import { make } from "../../../src/inputs.ts";
import type { Action, Outcome } from "../../../src/actions.ts";
import { splice, textOf, titleOf, type Thing } from "../../things.ts";
import { extensions, toolsWith, type EditorCommands } from "../../text/editor.tsx";
import { Failed, saveField, useFailure } from "../../failure.tsx";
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
}

export const documentOptions = options({
  kind: opt.text("block"),
  title: opt.bool(true),
  placeholder: opt.text("Write, or press Enter for a new block"),
  wait: opt.int(600),
});

export const decodeDocument = (o: Obj): DocumentOptions => documentOptions.decode(o);

export interface DocumentNeeds {
  act: (action: Action) => Promise<Outcome>;
  editor: EditorCommands;
  shown: () => Thing | null;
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

/** The empty segment holding the cursor shows what to do there. */
const placeholderLine = (text: string) =>
  EditorView.decorations.compute(["doc", "selection"], (state) => {
    const line = state.doc.lineAt(state.selection.main.head);
    return state.doc.length === 0 || line.length > 0 ? Decoration.none : Decoration.set([Decoration.line({ attributes: { "data-placeholder": text } }).range(line.from)]);
  });

function Page(props: { o: DocumentOptions; n: DocumentNeeds; id: string; page: () => Thing | null }) {
  const { o, n, id } = props;
  const changing = useFailure();
  const items = (t: Thing | null) => (t?.contains ?? []).filter((c) => c.held && c.kind === o.kind);
  const first = untrack(() => items(props.page()));
  const s = segments({ initial: first.map((b) => ({ key: b.id, text: textOf(b) })) });
  /** Each segment's item, by the segment's key; a segment a split made has none until its item is made. */
  const itemOf = new Map<string, string>(first.map((b) => [b.id, b.id]));
  const held = new Map<string, Held>(first.map((b) => [b.id, { node: textOf(b), saving: false, stale: null, listed: true }]));
  /** Items this document hid from the container by joining them into another; a segment brought back by undo shows its item again. */
  const hidden = new Set<string>();
  let order = first.map((b) => b.id);
  let making = 0;
  let view: EditorView | null = null;
  let host!: HTMLDivElement;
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
    const b = items(untrack(props.page)).find((x) => x.id === item);
    return b === undefined ? null : textOf(b);
  };

  /** Lays what the node holds into the document: items new to it, items gone from it, and each item's text over what isn't saved yet. */
  const receive = () => {
    const v = view;
    const page = untrack(props.page);
    if (v === null || page === null) return;
    const now = items(page);
    let prior: string | undefined;
    for (const b of now) {
      const key = keyOf(b.id);
      const text = textOf(b);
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

  /** Saves what `v` shows: new items first, then each changed item's text, joined items emptied and hidden, then the order. */
  const write = async (v: EditorView): Promise<void> => {
    const segs = s.of(v.state).map((x) => ({ key: x.key, text: v.state.sliceDoc(x.from, x.to) }));
    for (const seg of segs) {
      if (itemOf.has(seg.key) || (segs.length === 1 && seg.text === "")) continue;
      making++;
      const made = await changing.attempt(n.act(make(o.kind, { in: id, props: { text: seg.text }, readers: [`read@${id}`] })));
      making--;
      if (!made.ok || made.made === undefined) return;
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
    const next = segs.map((x) => itemOf.get(x.key)).filter((x): x is string => x !== undefined);
    if (next.join(" ") !== order.join(" ")) {
      const out = await changing.attempt(n.act({ do: "set", scope: id, prop: "order", value: next }));
      if (out.ok) order = next;
    }
  };

  // Saves run one at a time; one asked for while another runs goes after it, with what is shown then.
  let running: Promise<void> | null = null;
  let queued: EditorView | null = null;
  const flush = (v: EditorView): Promise<void> => {
    if (running !== null) {
      queued = v;
      return running;
    }
    running = write(v).finally(() => {
      running = null;
      receive();
      const next = queued;
      queued = null;
      if (next !== null) void flush(next);
    });
    return running;
  };

  let timer: ReturnType<typeof setTimeout> | undefined;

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
        s.extension,
        extensions("Page", o.placeholder, "markdown"),
        placeholderLine(o.placeholder),
        EditorView.updateListener.of((u) => {
          if (!u.transactions.some((t) => t.docChanged && !fromElsewhere(t))) return;
          clearTimeout(timer);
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
            clearTimeout(timer);
            void flush(v);
          },
        }),
      ],
    });
    view = v;
    onCleanup(() => {
      clearTimeout(timer);
      stopProviding();
      view = null;
      void flush(v).finally(() => { v.destroy(); });
    });
  });

  createEffect(on(() => props.page()?.contains, receive, { defer: true }));
  createEffect(on(focusing, (k) => {
    const v = view;
    if (k === 0 || v === null) return;
    v.focus();
    v.dispatch({ selection: { anchor: 0 } });
  }, { defer: true }));

  const day = () => {
    const t = props.page()?.typed;
    return t?.kind === "page" ? t.day : null;
  };
  return (
    <article class="page document">
      <Show when={o.title ? props.page() : null}>
        {(t) => (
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
        )}
      </Show>
      <Show when={day() !== null}>
        <p class="page-day">Daily note</p>
      </Show>
      <div class="editor document-body" data-editor="document" data-language="markdown" ref={host} />
      <div
        class="document-end"
        aria-hidden="true"
        onMouseDown={(e) => {
          const v = view;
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
