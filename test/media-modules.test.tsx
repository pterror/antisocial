/**
 * The attachments, editing and link-preview modules, and the composer's upload tray, drawn against
 * fakes of the shapes each declares (no session, no API): what each draws for an item, what each
 * does through the acts it's handed, failures said in place, and late answers.
 */
import { expect, mock, test } from "bun:test";
import { Window } from "happy-dom";
import { EditorView } from "@codemirror/view";

const window = new Window({ url: "http://localhost/" });
const scope = globalThis as unknown as Record<string, unknown>;
const from = window as unknown as Record<string, unknown>;
for (const name of Object.getOwnPropertyNames(window)) if (!(name in scope)) scope[name] = from[name];
scope.window = window;

const solid = await import("solid-js");
const { render } = await import("solid-js/web");
const { createSignal } = solid;

/** The editor as a bare CodeMirror view, as in failures.test.tsx: interact's extensions would load a second @codemirror/state under Bun. */
function BareEditor(props: { value: string; onChange: (text: string) => void; onView?: (view: EditorView | null) => void }) {
  let parent!: HTMLDivElement;
  solid.onMount(() => {
    const view = new EditorView({ doc: props.value, parent, extensions: [EditorView.updateListener.of((u) => { if (u.docChanged) props.onChange(u.state.doc.toString()); })] });
    props.onView?.(view);
    solid.onCleanup(() => { view.destroy(); });
  });
  return <div ref={parent} />;
}
void mock.module("../public/text/editor.tsx", () => ({ Editor: BareEditor }));
const { attachments, decodeAttachments } = await import("../public/space/modules/attachments.tsx");
const { edit, decodeEdit } = await import("../public/space/modules/edit.tsx");
const { linkPreview, decodeLinkPreview, linksIn } = await import("../public/space/modules/link-preview.tsx");
const { createTray } = await import("../public/space/attach.tsx");
type Thing = import("../src/views.ts").Thing;
type Attachment = import("../src/kinds.ts").Attachment;
type Action = import("../src/actions.ts").Action;
type Outcome = import("../src/actions.ts").Outcome;
type Previewed = import("../src/preview.ts").Previewed;
type Tray = import("../public/space/attach.tsx").Tray;

const settled = async () => {
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
};
const icon = (meaning: string, label?: string) => {
  const i = document.createElement("i");
  i.dataset.icon = meaning;
  if (label !== undefined) i.setAttribute("aria-label", label);
  return i;
};

const message = (o: { id?: string; owner?: string; text?: string; attachments?: Attachment[]; at?: number; edited?: Thing["edited"] }): Thing => ({
  id: o.id ?? "m",
  held: true,
  kind: "message",
  owner: { id: o.owner ?? "ana", name: o.owner ?? "ana" },
  at: o.at ?? Date.now(),
  ...(o.edited === undefined ? {} : { edited: o.edited }),
  typed: { kind: "message", text: o.text ?? "", title: null, image: null, attachments: o.attachments ?? [], published: null, replyTo: null },
});

function draw(el: () => unknown) {
  const host = document.createElement("div");
  document.body.append(host);
  const dispose = render(() => el() as Element, host);
  return { host, stop: () => { dispose(); host.remove(); } };
}

const file = (prop: string, name: string, type: string, extra: Partial<Attachment> = {}): Attachment => ({ prop, name, type, size: 2048, alt: "", ready: true, ...extra });

test("attachments: images and video in place, other files as cards to download, missing ones said", () => {
  const item = message({ attachments: [file("file:0", "frog.png", "image/png", { alt: "a frog on a lily pad" }), file("file:1", "pond.mp4", "video/mp4"), file("file:2", "notes.pdf", "application/pdf"), file("file:3", "late.png", "image/png", { ready: false }), file("file:4", "song.ogg", "audio/ogg")] });
  const urls: string[] = [];
  const made = attachments(decodeAttachments({ layout: "grid", altBadge: true }), { file: (i, p, n, d) => { urls.push(`${i}/${p}/${n}/${String(d)}`); return `/blob/${p}${d ? "?dl" : ""}`; }, blob: (_i, p) => `/blob/${p}`, players: [], arrange: null, icon });
  const d = draw(() => made.item(item));
  const img = d.host.querySelector("img.attachment-image");
  expect(img?.getAttribute("alt")).toBe("a frog on a lily pad");
  expect(img?.getAttribute("src")).toBe("/blob/file:0");
  expect(d.host.querySelector("video.attachment-video")?.hasAttribute("controls")).toBe(true);
  expect(d.host.querySelector(".attachment-alt summary")?.textContent).toBe("ALT");
  expect(d.host.querySelector(".attachments")?.getAttribute("data-count")).toBe("3");
  const cards = [...d.host.querySelectorAll(".attachment-file")];
  expect(cards.map((c) => c.querySelector(".attachment-name")?.textContent)).toEqual(["notes.pdf", "song.ogg"]);
  expect(cards[0]?.querySelector("a.attachment-download")?.getAttribute("href")).toBe("/blob/file:2?dl");
  expect(cards[0]?.querySelector(".attachment-size")?.textContent).toBe("2.0 KB");
  expect(cards[1]?.querySelector("audio")).not.toBeNull();
  expect(d.host.querySelector('.attachment[data-state="missing"]')?.textContent).toBe("late.png isn't here yet");
  d.stop();
  const none = draw(() => made.item(message({ text: "no files" })));
  expect(none.host.innerHTML).toBe("");
  none.stop();
});

function editing(o: import("../public/space/options.ts").Obj, item: Thing, answer: Outcome = { ok: true }) {
  const acted: Action[] = [];
  const d = draw(() => {
    const [at, setAt] = createSignal<string | null>(null);
    return edit(decodeEdit(o), {
      act: (a) => { acted.push(a); return Promise.resolve(answer); },
      me: () => "ana",
      edits: (id, prop) => Promise.resolve([{ value: "first", by: { id: "ana", name: "ana" }, at: 1 }, { value: `${id} ${prop} now`, by: { id: "ana", name: "ana" }, at: 2 }]),
      changes: () => () => undefined,
      editing: { get: at, set: setAt },
      editor: { provide: () => () => undefined, keysOf: () => undefined },
      icon,
    }).item(item, 0, null);
  });
  return { acted, d };
}

async function retype(host: Element, text: string): Promise<void> {
  const content = host.querySelector<HTMLElement>(".cm-content");
  const view = content === null ? null : EditorView.findFromDOM(content);
  view?.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
  await settled();
}

const submit = async (host: Element) => {
  host.querySelector("form")?.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }) as unknown as Event);
  await settled();
};

test("editing: only the author gets the button, within the platform's window and count", () => {
  const mine = editing({ part: "tool" }, message({}));
  expect(mine.d.host.querySelector("button.edit-open")).not.toBeNull();
  mine.d.stop();
  const theirs = editing({ part: "tool" }, message({ owner: "ben" }));
  expect(theirs.d.host.querySelector("button.edit-open")).toBeNull();
  theirs.d.stop();
  const late = editing({ part: "tool", within: 60 }, message({ at: Date.now() - 61 * 60_000 }));
  expect(late.d.host.querySelector("button.edit-open")).toBeNull();
  late.d.stop();
  const often = editing({ part: "tool", times: 5 }, message({ edited: { text: { at: 1, times: 5 } } }));
  expect(often.d.host.querySelector("button.edit-open")).toBeNull();
  often.d.stop();
});

test("editing: the marker as each platform writes it, and the versions it opens", async () => {
  const edited = { text: { at: Date.now() - 2 * 3600_000, times: 1 } };
  const discord = editing({ part: "mark", marker: "edited" }, message({ edited }));
  expect(discord.d.host.querySelector(".edited")?.textContent).toBe("(edited)");
  expect(discord.d.host.querySelector("button.edited")).toBeNull();
  discord.d.stop();
  const reddit = editing({ part: "mark", marker: "edited-ago" }, message({ edited }));
  expect(reddit.d.host.querySelector(".edited")?.textContent).toBe("Edited 2h ago");
  reddit.d.stop();
  const none = editing({ part: "mark", marker: "none" }, message({ edited }));
  expect(none.d.host.querySelector(".edited")).toBeNull();
  none.d.stop();
  const plain = editing({ part: "mark" }, message({}));
  expect(plain.d.host.querySelector(".edited")).toBeNull();
  plain.d.stop();
  const x = editing({ part: "mark", marker: "last-edited", history: true }, message({ edited }));
  const mark = x.d.host.querySelector<HTMLButtonElement>("button.edited");
  expect(mark?.textContent.startsWith("Last edited ")).toBe(true);
  mark?.click();
  await settled();
  const versions = [...x.d.host.querySelectorAll(".edit-version")];
  expect(versions.map((v) => v.querySelector(".edit-version-when")?.textContent.split(" · ")[0])).toEqual(["Latest", "Original"]);
  expect(versions.map((v) => v.querySelector(".text")?.textContent)).toEqual(["m text now", "first"]);
  x.d.stop();
});

test("editing: saving sets the item's text through the handed act; a refusal is said in place and the words kept", async () => {
  const ok = editing({}, message({ text: "frgo" }));
  ok.d.host.querySelector<HTMLButtonElement>("button.edit-open")?.click();
  await settled();
  expect(ok.d.host.querySelector(".cm-content")?.textContent).toBe("frgo");
  await submit(ok.d.host);
  expect(ok.acted).toEqual([]);
  expect(ok.d.host.querySelector(".edit-form")).toBeNull();
  ok.d.host.querySelector<HTMLButtonElement>("button.edit-open")?.click();
  await settled();
  await retype(ok.d.host, "frog");
  await submit(ok.d.host);
  expect(ok.acted).toEqual([{ do: "set", scope: "m", prop: "text", value: "frog" }]);
  expect(ok.d.host.querySelector(".edit-form")).toBeNull();
  ok.d.host.querySelector<HTMLButtonElement>("button.edit-open")?.click();
  await settled();
  ok.d.host.querySelector<HTMLButtonElement>(".edit-cancel")?.click();
  await settled();
  expect(ok.d.host.querySelector(".edit-form")).toBeNull();
  ok.d.stop();

  const no = editing({}, message({ text: "frgo" }), { ok: false, reason: "You aren't allowed to do that here." });
  no.d.host.querySelector<HTMLButtonElement>("button.edit-open")?.click();
  await settled();
  await retype(no.d.host, "frog");
  await submit(no.d.host);
  expect(no.d.host.querySelector(".edit-form [data-failed]")?.textContent).toBe("You aren't allowed to do that here.");
  expect(no.d.host.querySelector(".cm-content")?.textContent).toBe("frog");
  no.d.stop();
});

test("links are found in what's written, code left out", () => {
  expect(linksIn("see https://a.example/x, and [b](https://b.example/y?q=1). `https://code.example` https://a.example/x")).toEqual(["https://a.example/x", "https://b.example/y?q=1"]);
  expect(linksIn("```\nhttps://fenced.example\n```")).toEqual([]);
});

test("link previews: a card per link as the node read it, answers that come late, nothing for one it can't preview", async () => {
  const answers = new Map<string, (p: Previewed) => void>();
  const made = linkPreview(decodeLinkPreview({ max: 2, layout: "card" }), {
    preview: (url) => new Promise((resolve) => { answers.set(url, resolve); }),
    image: (url) => `/proxy?${url}`,
  });
  const d = draw(() => made.item(message({ text: "https://one.example/ and https://two.example/ and https://three.example/" })));
  expect([...answers.keys()]).toEqual(["https://one.example/", "https://two.example/"]);
  expect(d.host.querySelector(".link-preview")).toBeNull();
  answers.get("https://two.example/")?.({ ok: true, preview: { url: "https://two.example/", title: "Two", description: "second", site: "two", image: "https://img.example/t.png" } });
  answers.get("https://one.example/")?.({ ok: false, reason: "the site answered 404" });
  await settled();
  const cards = [...d.host.querySelectorAll("a.link-preview")];
  expect(cards.map((c) => c.querySelector(".link-preview-title")?.textContent)).toEqual(["Two"]);
  expect(cards[0]?.getAttribute("href")).toBe("https://two.example/");
  expect(cards[0]?.getAttribute("rel")).toBe("noopener noreferrer nofollow");
  expect(cards[0]?.querySelector("img")?.getAttribute("src")).toBe("/proxy?https://img.example/t.png");
  d.stop();

  const last = linkPreview(decodeLinkPreview({ pick: "last", withMedia: false }), { preview: (url) => { answers.set(`last ${url}`, () => undefined); return new Promise(() => undefined); }, image: (u) => u });
  const withPic = draw(() => last.item(message({ text: "https://a.example/ https://b.example/", attachments: [file("file:0", "p.png", "image/png")] })));
  expect([...answers.keys()].filter((k) => k.startsWith("last "))).toEqual([]);
  withPic.stop();
  const without = draw(() => last.item(message({ text: "https://a.example/ https://b.example/" })));
  expect([...answers.keys()].filter((k) => k.startsWith("last "))).toEqual(["last https://b.example/"]);
  without.stop();
});

test("the upload tray: files declared for the send, uploads into the item with progress, failure said with a retry", async () => {
  {
    const calls: { scope: string; prop: string }[] = [];
    const progressOf: ((sent: number, total: number) => void)[] = [];
    const finish: ((o: Outcome) => void)[] = [];
    const made: Tray[] = [];
    const host = document.createElement("div");
    document.body.append(host);
    const stop = render(() => {
      const t = createTray({ accepts: "files", max: 2, maxBytes: 1000, alt: true }, {
        upload: (sc, pr, _f, progress) => {
          calls.push({ scope: sc, prop: pr });
          progressOf.push(progress);
          return new Promise((resolve) => { finish.push(resolve); });
        },
        probe: () => Promise.resolve({}),
        icon,
      });
      made.push(t);
      return [t.Choose(), t.View()];
    }, host);
    const tray = made[0];
    if (tray === undefined) throw new Error("no tray");
    const input = host.querySelector<HTMLInputElement>("input.attach-input");
    const pick = (files: File[]) => {
      Object.defineProperty(input, "files", { value: files, configurable: true });
      input?.dispatchEvent(new window.Event("change") as unknown as Event);
    };
    pick([new File(["x".repeat(2000)], "big.bin")]);
    expect(host.querySelector(".problem")?.textContent).toBe("Files here can be up to 1000 B.");
    pick([new File(["hi"], "a.txt", { type: "text/plain" }), new File(["png"], "b.png", { type: "image/png" })]);
    expect(tray.any()).toBe(true);
    expect(host.querySelectorAll(".attach-alt").length).toBe(1);
    expect(tray.declared()).toEqual([{ prop: "file:0", name: "a.txt", type: "text/plain", size: 2, alt: "" }, { prop: "file:1", name: "b.png", type: "image/png", size: 3, alt: "" }]);
    tray.sendInto("msg");
    expect(tray.any()).toBe(false);
    expect(calls).toEqual([{ scope: "msg", prop: "file:0" }, { scope: "msg", prop: "file:1" }]);
    progressOf[0]?.(1, 2);
    await settled();
    expect(host.querySelector<HTMLProgressElement>("progress.attach-progress")?.getAttribute("value")).toBe("1");
    finish[0]?.({ ok: true });
    finish[1]?.({ ok: false, reason: "This node isn't answering." });
    await settled();
    const failed = host.querySelector('.attach-file[data-state="failed"]');
    expect(failed?.querySelector(".problem")?.textContent).toBe("This node isn't answering.");
    expect(host.querySelectorAll('.attach-file[data-state="uploading"]').length).toBe(0);
    failed?.querySelector<HTMLButtonElement>(".attach-retry")?.click();
    await settled();
    expect(calls.at(-1)).toEqual({ scope: "msg", prop: "file:1" });
    finish[2]?.({ ok: true });
    await settled();
    expect(host.querySelectorAll(".attach-file").length).toBe(0);
    stop();
    host.remove();
  }
});
