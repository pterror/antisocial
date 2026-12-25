/**
 * What somebody did that hasn't reached the world, wherever in it they are now: words and files the
 * server wouldn't take, kept until they've put them elsewhere or let them go, files that are only
 * partly there, and whether what still waits would outlast this page.
 */
import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import { mediaPath } from "../client/files.ts";
import type { Client, FileState, Json, Key, Queued } from "../client/index.ts";
import { speak } from "../public/live.ts";
import type { Block } from "./blocks/blocks.ts";
import { makePage, NOTEBOOK } from "./blocks/pages.ts";
import { asText, wordsRefused } from "./blocks/refused.ts";
import { meantFor } from "./parts/notebook.ts";
import type { SentNote } from "./parts/sending.ts";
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
const sentOf = (q: Queued): SentNote | null => { const n = q.note as unknown as Partial<SentNote> | undefined; return n?.sent === undefined || n.what === undefined ? null : { sent: n.sent, what: n.what }; };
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
  const [refused, setRefused] = createSignal<readonly Queued[]>([]);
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
  /** Which acts the words of each text were last worked out from. */
  const known = new Map<Key, string>();
  const look = () => {
    setRefused(client.refused.filter((q) => sentOf(q) === null));
    clearTimeout(soon);
    soon = setTimeout(() => {
      const texts = new Map<Key, Queued[]>();
      for (const q of client.refused) if (q.act === "merge" && typeof q.args.thing === "string") texts.set(q.args.thing, [...(texts.get(q.args.thing) ?? []), q]);
      for (const [thing, acts] of texts) {
        const these = acts.map((q) => q.request).join();
        if (known.get(thing) === these) continue;
        known.set(thing, these);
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

/** What was sent together and not taken. */
interface Post {
  readonly id: string;
  readonly what: string;
  readonly why: string;
  readonly words: string;
  readonly files: readonly { thing: Key; name: string; picture: boolean; here: boolean }[];
  readonly acts: readonly Queued[];
}

function postOf(client: Client, id: string, acts: readonly Queued[]): Post {
  const makes = acts.filter((q) => q.act === "add_media");
  // A video's frame is no file of theirs.
  const frames = new Set(makes.map((q) => q.args.poster));
  const things = new Set(strings([...makes.map((q) => q.args.key), ...acts.flatMap((q) => [...(Array.isArray(q.args.with) ? q.args.with : []), q.args.picture])]).filter((k) => !frames.has(k)));
  return {
    id,
    what: acts.map((q) => sentOf(q)?.what).find((w) => w !== undefined) ?? "What you sent",
    why: acts[0] === undefined ? "" : reason(acts[0]),
    words: strings(acts.flatMap((q) => [q.act === "say" || q.act === "create_event" ? q.args.name : null, q.args.text])).filter((w) => w !== "").join("\n"),
    files: [...things].flatMap((thing) => {
      const f = client.file(thing);
      return f === undefined ? [] : [{ thing, name: f.name || "picture", picture: f.type.startsWith("image/"), here: f.here }];
    }),
    acts,
  };
}

function createPosts(client: Client): () => readonly Post[] {
  const [posts, setPosts] = createSignal<readonly Post[]>([]);
  let soon: ReturnType<typeof setTimeout> | undefined;
  const look = () => {
    clearTimeout(soon);
    // Whoever still waits for the answer where it was sent says it there, and takes it back.
    soon = setTimeout(() => {
      const by = new Map<string, Queued[]>();
      for (const q of client.refused) {
        const n = sentOf(q);
        if (n !== null) by.set(n.sent, [...(by.get(n.sent) ?? []), q]);
      }
      setPosts([...by].map(([id, acts]) => postOf(client, id, acts)));
    }, 0);
  };
  look();
  onCleanup(client.onRefusedKept(look));
  onCleanup(() => { clearTimeout(soon); });
  return posts;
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

  const posts = createPosts(client);
  createEffect<number>((was) => {
    const now = posts().length;
    if (now > was) speak(`${posts().at(-1)?.what ?? "What you sent"} wasn't added. It's kept here.`, "assertive");
    return now;
  }, 0);
  const requests = (p: Post) => p.acts.map((q) => q.request);
  const copy = (text: string) => { void navigator.clipboard.writeText(text).then(() => { props.announce("Copied"); }, () => { props.announce("This browser wouldn't copy it. You can select it instead."); }); };

  const [unfinished, setUnfinished] = createSignal<readonly FileState[]>([]);
  const [unstored, setUnstored] = createSignal(client.unstored);
  const [unstoredFile, setUnstoredFile] = createSignal(client.unstoredFile);
  const [waiting, setWaiting] = createSignal(client.waiting > 0);
  onCleanup(client.onWaiting(() => {
    setUnstored(client.unstored);
    setUnstoredFile(client.unstoredFile);
    setUnfinished((was) => (client.unfinished.length === 0 && was.length === 0 ? was : client.unfinished));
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
  const risk = () => {
    const file = unstoredFile();
    if (file === null) return riskOfWords();
    const it = file === "" ? "your file" : `“${file}”`;
    const why = unstored() === "big" ? `${file === "" ? "Your file" : it} is too big to keep on this device.` : unstored() === "full" ? `There's no room on this device to keep ${it}.` : `This browser isn't keeping ${it}.`;
    return `${why} Until it's sent, it's only in this tab: leave it open.`;
  };
  const riskOfWords = () => `${unstored() === "full" ? "There's no room on this device to keep" : "This browser isn't keeping"} what you just did. Until it's sent, it's only in this tab: leave it open, or copy your words elsewhere.`;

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
      <Show when={lost().length + posts().length + unfinished().length > 0}>
        <section class="unsent" aria-label="What wasn't added">
          <For each={posts()}>
            {(p) => (
              <article class="unsent-page" data-what="post">
                <p><strong>{p.what} wasn't added.</strong> {p.why}</p>
                <Show when={p.words !== ""}><pre class="unsent-words" tabIndex={0}>{p.words}</pre></Show>
                <Show when={p.files.length > 0}>
                  <ul class="unsent-files">
                    <For each={p.files}>
                      {(f) => (
                        <li>
                          <Show when={f.here && f.picture}><img src={mediaPath(f.thing)} alt="" /></Show>
                          <Show when={f.here} fallback={f.name}><a href={mediaPath(f.thing)} download={f.name}>{f.name}</a></Show>
                        </li>
                      )}
                    </For>
                  </ul>
                </Show>
                <div class="unsent-choices">
                  <Show when={p.files.every((f) => f.here)}><button type="button" onClick={() => { client.again(requests(p)); }}>Try again</button></Show>
                  <Show when={p.words !== ""}><button type="button" onClick={() => { copy(p.words); }}>Copy</button></Show>
                  <button type="button" onClick={() => { client.letGo(requests(p)); }}>Discard</button>
                </div>
              </article>
            )}
          </For>
          <For each={unfinished()}>
            {(f) => (
              <article class="unsent-page" data-what="file">
                <p><strong>{f.name === "" ? "A file" : `“${f.name}”`} wasn't sent{f.sent > 0 ? " whole" : ""}.</strong> {f.failed} What it went with is there without it.</p>
                <div class="unsent-choices">
                  <Show when={f.here}><button type="button" onClick={() => { client.sendFile(f.hash); }}>Try again</button></Show>
                  <button type="button" onClick={() => { client.dropFile(f.hash); }}>{f.here ? "Stop trying" : "OK"}</button>
                </div>
              </article>
            )}
          </For>
          <For each={lost()}>
            {(l) => (
              <article class="unsent-page">
                <p><strong>What you wrote on “{l.name || "Untitled"}” wasn't added.</strong> {l.why}</p>
                <Show when={words(l) !== ""} fallback={<Show when={l.known}><p>You only took words out.</p></Show>}><pre class="unsent-words" tabIndex={0}>{words(l)}</pre></Show>
                <div class="unsent-choices">
                  <Show when={words(l) !== ""}>
                    <button type="button" onClick={() => { copy(words(l)); }}>Copy</button>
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
