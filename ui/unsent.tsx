/**
 * What somebody did that hasn't reached the world, wherever in it they are now: words the server
 * wouldn't take, kept until they've put them elsewhere or let them go, and whether what still waits
 * would outlast this page.
 */
import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import type { Client, Json, Key, Queued } from "../client/index.ts";
import { speak } from "../public/live.ts";
import type { Block } from "./blocks/blocks.ts";
import { makePage, NOTEBOOK } from "./blocks/pages.ts";
import { asText, wordsRefused } from "./blocks/refused.ts";
import { meantFor } from "./parts/notebook.ts";
import type { Settings } from "./settings.ts";

/** What was meant for one page. */
interface Lost {
  readonly page: Key;
  readonly name: string;
  readonly why: string;
  readonly title: string | null;
  readonly blocks: readonly Block[];
  readonly acts: readonly Queued[];
  /** Whether what they wrote has been worked out. */
  readonly known: boolean;
}
interface Note {
  readonly page: Key;
  readonly name: string;
  /** What the edits came to when they were refused, since later the page may be out of reach. */
  readonly words?: readonly Block[];
}
const noteOf = (q: Queued): Note => q.note as unknown as Note;
const reason = (q: Queued): string => (q.refused?.code === "AN403" ? "You may not write there." : q.refused?.code === "AN404" ? "It's gone, or not yours to see any more." : q.refused?.why ?? "");
const strings = (all: readonly unknown[]): string[] => all.filter((e): e is string => typeof e === "string");

function createRefused(client: Client): () => readonly Lost[] {
  /** The edits each text was made of without theirs, from the first time some of theirs were refused. */
  const pages = new Map<Key, Promise<string[] | null>>();
  const pageOf = (thing: Key): Promise<string[] | null> => {
    let page = pages.get(thing);
    if (page !== undefined) return page;
    page = new Promise((yes) => {
      const view = client.open("text", { thing });
      let read = false;
      const look = () => {
        // What the store has may come after the server said no, and only that has what was there.
        if (!read || view.state === "waiting") return false;
        const rows = view.lastRead.length > 0 ? view.lastRead : [...view.rows.values()];
        const edits = strings(rows.filter((r) => typeof r.version === "number").map((r) => r.edit));
        yes(edits.length === 0 ? null : edits);
        view.close();
        return true;
      };
      view.watch(() => { look(); });
      void view.stored.then(() => {
        read = true;
        look();
      });
    });
    pages.set(thing, page);
    return page;
  };
  const [refused, setRefused] = createSignal(client.refused);
  const work = async (thing: Key, acts: readonly Queued[]) => {
    const page = await pageOf(thing);
    const [first] = acts;
    if (first === undefined) return;
    if (page === null && noteOf(first).words !== undefined) {
      client.noteAgain(first.request, noteOf(first) as unknown as Json);
      return;
    }
    const words = wordsRefused(page, strings(acts.map((q) => q.args.edit)));
    client.noteAgain(first.request, { ...noteOf(first), words: words.map(({ text, type, checked }) => ({ text, type, checked })) });
  };
  let soon: ReturnType<typeof setTimeout> | undefined;
  const known = new Map<Key, number>();
  const look = () => {
    setRefused(client.refused);
    clearTimeout(soon);
    soon = setTimeout(() => {
      const texts = new Map<Key, Queued[]>();
      for (const q of client.refused) if (q.act === "merge" && typeof q.args.thing === "string") texts.set(q.args.thing, [...(texts.get(q.args.thing) ?? []), q]);
      for (const [thing, acts] of texts) {
        if (known.get(thing) === acts.length) continue;
        known.set(thing, acts.length);
        void work(thing, acts);
      }
    }, 30);
    // The page as it was is taken note of now: it may be out of reach in a moment.
    for (const q of client.refused) if (q.act === "merge" && typeof q.args.thing === "string") void pageOf(q.args.thing);
  };
  look();
  onCleanup(client.onRefusedKept(look));
  onCleanup(() => { clearTimeout(soon); });
  return createMemo(() => {
    const by = new Map<Key, Queued[]>();
    for (const q of refused()) by.set(noteOf(q).page, [...(by.get(noteOf(q).page) ?? []), q]);
    return [...by].flatMap(([page, acts]): Lost[] => {
      const [first] = acts;
      const last = acts.at(-1);
      if (first === undefined || last === undefined) return [];
      const title = acts.filter((q) => q.act === "rename").at(-1)?.args.name;
      return [{ page, acts, known: acts.every((q) => q.act !== "merge") || acts.some((q) => noteOf(q).words !== undefined), name: noteOf(first).name, why: reason(last), title: typeof title === "string" ? title : null, blocks: acts.flatMap((q) => noteOf(q).words ?? []) }];
    });
  });
}

export function Unsent(props: { client: Client; settings: Settings; announce: (text: string) => void; away: boolean }) {
  const { client } = props;
  const lost = createRefused(client);
  const notebook = (): Key | null => { const v = props.settings.of(NOTEBOOK).get(); return typeof v === "string" ? v : null; };
  const words = (l: Lost) => [...(l.title === null ? [] : [l.title]), ...(l.blocks.length === 0 ? [] : [asText(l.blocks)])].join("\n");
  const letGo = (l: Lost) => { client.letGo(l.acts.map((q) => q.request)); };
  const putAside = (l: Lost, into: Key) => {
    const name = l.title ?? `From “${l.name || "Untitled"}”`;
    const { page, acts } = makePage(into, name, { blocks: l.blocks });
    for (const [act, args] of acts) client.act(act, args, act === "merge" ? { note: meantFor(page, name) } : {});
    letGo(l);
    props.announce(`It's on a page of yours now: ${name}`);
  };
  createEffect<number>((was) => {
    const now = lost().length;
    if (now > was) speak(`What you wrote on ${lost().at(-1)?.name ?? "a page"} wasn't added. It's kept here.`, "assertive");
    return now;
  }, 0);

  const [unstored, setUnstored] = createSignal(client.unstored);
  const [waiting, setWaiting] = createSignal(client.waiting > 0);
  onCleanup(client.onWaiting(() => {
    setUnstored(client.unstored);
    setWaiting(client.waiting > 0);
  }));
  // It's written down in a moment, mostly.
  const [atRisk, setAtRisk] = createSignal(false);
  createEffect(() => {
    if (unstored() === null) {
      setAtRisk(false);
      return;
    }
    const t = setTimeout(() => { setAtRisk(true); }, 1500);
    onCleanup(() => { clearTimeout(t); });
  });
  createEffect(() => {
    if (!atRisk()) return;
    speak(risk(), "assertive");
    const stay = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", stay);
    onCleanup(() => { window.removeEventListener("beforeunload", stay); });
  });
  const risk = () => `${unstored() === "full" ? "There's no room on this device to keep" : "This browser isn't keeping"} what you just did. Until it's sent, it's only in this tab: leave it open, or copy your words elsewhere.`;

  // Asked when something is waiting here for a connection, which is when it matters and when a question about it makes sense.
  let asked = false;
  createEffect(() => {
    if (asked || !props.away || !waiting()) return;
    asked = true;
    const { storage } = navigator as { storage?: StorageManager };
    // Without it the browser may throw it out when it's short of room, and there's nothing more to be done about that.
    void storage?.persisted().then((yes) => yes || storage.persist()).catch(() => undefined);
  });

  return (
    <>
      <Show when={atRisk()} fallback={<Show when={props.away}><div class="toast" data-offline role="status">You're offline. What you do is kept, and sent when you're back.</div></Show>}>
        <div class="toast" data-offline data-risk>{props.away ? "You're offline. " : ""}{risk()}</div>
      </Show>
      <Show when={lost().length > 0}>
        <section class="unsent" aria-label="What wasn't added">
          <For each={lost()}>
            {(l) => (
              <article class="unsent-page">
                <p><strong>What you wrote on “{l.name || "Untitled"}” wasn't added.</strong> {l.why}</p>
                <Show when={words(l) !== ""} fallback={<Show when={l.known}><p>You only took words out.</p></Show>}><pre class="unsent-words" tabIndex={0}>{words(l)}</pre></Show>
                <div class="unsent-choices">
                  <Show when={words(l) !== ""}>
                    <button type="button" onClick={() => { void navigator.clipboard.writeText(words(l)).then(() => { props.announce("Copied"); }, () => { props.announce("This browser wouldn't copy it. You can select it instead."); }); }}>Copy</button>
                    <Show when={notebook()}>{(into) => <button type="button" onClick={() => { putAside(l, into()); }}>Put on a page of mine</button>}</Show>
                  </Show>
                  <button type="button" onClick={() => { letGo(l); }}>Discard</button>
                </div>
              </article>
            )}
          </For>
        </section>
      </Show>
    </>
  );
}
