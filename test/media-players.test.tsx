/**
 * Round 21's media modules drawn against fakes of the shapes each declares: the video player, voice
 * messages (recording through a fake recorder, and the player), the carousel, what `attachments`
 * hands them, the picture grid's marks and tabs, the tray measuring and adding files, the composer
 * sending a recording, Create in the site nav, and the byte ranges blobs are served in.
 */
import { expect, mock, test } from "bun:test";
import { Window } from "happy-dom";
import type { EditorView as View } from "@codemirror/view";

const window = new Window({ url: "http://localhost/" });
const scope = globalThis as unknown as Record<string, unknown>;
const from = window as unknown as Record<string, unknown>;
for (const name of Object.getOwnPropertyNames(window)) if (!(name in scope)) scope[name] = from[name];
scope.window = window;
// happy-dom has no popover API; where menus are placed isn't under test.
Object.assign(window.HTMLElement.prototype, { showPopover: () => undefined, hidePopover: () => undefined, togglePopover: () => undefined });
const DomEvent = from.Event as typeof Event;
const DomKeyboardEvent = from.KeyboardEvent as typeof KeyboardEvent;

const solid = await import("solid-js");
const { EditorView } = await import("@codemirror/view");
/** The editor as a bare CodeMirror view, as in failures.test.tsx: interact's extensions load a second @codemirror/state under Bun. */
function BareEditor(props: { value: string; onChange: (text: string) => void; onView?: (view: View | null) => void }) {
  let parent!: HTMLDivElement;
  solid.onMount(() => {
    const view = new EditorView({ doc: props.value, parent, extensions: [EditorView.updateListener.of((u) => { if (u.docChanged) props.onChange(u.state.doc.toString()); })] });
    props.onView?.(view);
    solid.onCleanup(() => { view.destroy(); });
  });
  return <div ref={parent} />;
}
void mock.module("../public/text/editor.tsx", () => ({ Editor: BareEditor }));

const { render } = await import("solid-js/web");
const { attachments, decodeAttachments, shownOf, waveformOf } = await import("../public/space/modules/attachments.tsx");
const { video, decodeVideo, clock } = await import("../public/space/modules/video.tsx");
const { voicePart, voicePlayer, decodeVoice, resample, encodeWaveform, WAVE_STEPS } = await import("../public/space/modules/voice.tsx");
const { carousel, decodeCarousel, shapeOf, ratioOf } = await import("../public/space/modules/carousel.tsx");
const { gallery, decodeGallery, inTab } = await import("../public/space/modules/gallery.tsx");
const { composer, decodeComposer } = await import("../public/space/modules/composer.tsx");
const { siteNav, decodeSiteNav } = await import("../public/space/modules/site-nav.tsx");
const { createTray, posterProp } = await import("../public/space/attach.tsx");
const { byteRange } = await import("../src/http.ts");
type Thing = import("../src/views.ts").Thing;
type Json = import("../src/actions.ts").Json;
type Action = import("../src/actions.ts").Action;
type Outcome = import("../src/actions.ts").Outcome;
type Recording = import("../public/space/modules/voice.tsx").Recording;
type Measured = import("../public/space/attach.tsx").Measured;

const settled = async () => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
};
const icon = (meaning: string, label?: string) => {
  const i = document.createElement("i");
  i.dataset.icon = meaning;
  if (label !== undefined) i.setAttribute("aria-label", label);
  return i;
};
const none = () => () => undefined;
const draw = (node: () => import("solid-js").JSX.Element): HTMLElement => {
  const host = document.createElement("div");
  document.body.append(host);
  render(node, host);
  return host;
};
const press = (el: Element | null, key: string) => el?.dispatchEvent(new DomKeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));

/** A file as the composer declares it: its prop, name and type, and whatever else it declares. */
type Declared = { prop: string; name: string; type: string; poster?: string } & Record<string, Json>;

/** A message carrying `files` as the composer declares them, each attached unless named in `missing`. */
function withFiles(id: string, files: Declared[], missing: string[] = []): Thing {
  const props: Record<string, Json> = { text: "", attachments: files };
  for (const f of files) {
    if (!missing.includes(f.prop)) props[f.prop] = { blob: `h-${f.prop}`, type: f.type };
    if (f.poster !== undefined && !missing.includes(f.poster)) props[f.poster] = { blob: `h-${f.poster}`, type: "image/jpeg" };
  }
  const typed = files.map((f) => ({ prop: f.prop, name: f.name, type: f.type, size: 100, alt: "", ready: !missing.includes(f.prop) }));
  return { id, held: true, kind: "message", owner: { id: "dae", name: "dae" }, props, typed: { kind: "message", text: "", title: null, image: null, attachments: typed, published: null, replyTo: null } };
}
const file = (i: number, type: string, extra: Record<string, Json> = {}): Declared => ({ ...extra, prop: `file:${String(i)}`, name: `f${String(i)}`, type, ...(typeof extra.poster === "string" ? { poster: extra.poster } : {}) });
const needsOf = (extra: Partial<import("../public/space/modules/attachments.tsx").AttachmentsNeeds> = {}) => ({ file: (_i: string, p: string, _n: string, d: boolean) => `/file/${p}${d ? "?dl" : ""}`, blob: (_i: string, p: string) => `/blob/${p}`, players: [], arrange: null, icon, ...extra });

test("attachments: what each file declares is read from the item; images carry their size; a video its frame", async () => {
  const item = withFiles("m", [file(0, "image/png", { width: 400, height: 300 }), file(1, "video/webm", { width: 360, height: 640, duration: 2.2, poster: posterProp("file:1") }), file(2, "audio/ogg", { duration: 3.5, waveform: btoa(String.fromCharCode(0, 255, 128)) })]);
  const shown = shownOf(item);
  expect(shown.map((a) => [a.width, a.height, a.duration, a.poster])).toEqual([[400, 300, null, null], [360, 640, 2.2, "file:1:poster"], [null, null, 3.5, null]]);
  expect(shown[2]?.waveform?.map((v) => Math.round(v * 100))).toEqual([0, 100, 50]);
  expect(waveformOf([0.5, 2, -1])).toEqual([0.5, 1, 0]);
  expect(waveformOf("")).toBeNull();
  const host = draw(() => attachments(decodeAttachments({}), needsOf()).item(item));
  await settled();
  const img = host.querySelector("img.attachment-image");
  expect([img?.getAttribute("width"), img?.getAttribute("height")]).toEqual(["400", "300"]);
  expect(host.querySelector(".attachment")?.getAttribute("style")).toContain("--media-shape: 400 / 300");
  expect(host.querySelector("video.attachment-video")?.getAttribute("poster")).toBe("/blob/file:1:poster");
  expect(host.querySelector("audio.attachment-audio")).not.toBeNull();
  // A frame that hasn't arrived isn't drawn.
  const late = withFiles("n", [file(0, "video/webm", { poster: posterProp("file:0") })], [posterProp("file:0")]);
  expect(shownOf(late)[0]?.poster).toBeNull();
});

test("attachments: the first player that takes a file draws it; an arrangement places the pictures, rows keeping their elements", async () => {
  const item = withFiles("m", [file(0, "image/png"), file(1, "video/webm"), file(2, "audio/ogg", { waveform: [0.2, 0.9] })]);
  const took: string[] = [];
  const players = [
    (a: () => { type: string; prop: string }) => (a().type.startsWith("audio/") ? <b class="took-audio" /> : null),
    (a: () => { type: string; prop: string }) => {
      took.push(a().prop);
      return a().type.startsWith("video/") ? <b class="took-video" /> : null;
    },
  ];
  let slides: { key: string; video: boolean }[] = [];
  const [it, setIt] = solid.createSignal(item);
  const host = draw(() =>
    attachments(decodeAttachments({}), needsOf({
      players,
      arrange: (s) => {
        slides = s.map((x) => ({ key: x.key, video: x.video }));
        return <div class="arranged">{s.map((x) => x.view())}</div>;
      },
    })).item(it()),
  );
  await settled();
  expect(slides).toEqual([{ key: "file:0", video: false }, { key: "file:1", video: true }]);
  expect(host.querySelector(".arranged .took-video")).not.toBeNull();
  expect(host.querySelector(".arranged img.attachment-image")).not.toBeNull();
  expect(host.querySelector(".took-audio")).not.toBeNull();
  expect(host.querySelector(".attachment-file")).toBeNull();
  const drawn = host.querySelector(".took-video");
  setIt({ ...item, marks: { like: { "1": 1 } } });
  await settled();
  expect(host.querySelector(".took-video")).toBe(drawn);
});

test("video: plays at its declared size with its frame; the options give controls, a sound button and the time left", () => {
  expect(clock(0)).toBe("0:00");
  expect(clock(75.9)).toBe("1:15");
  const a = () => ({ prop: "file:0", name: "hop.webm", type: "video/webm", alt: "", width: 360, height: 640, duration: 12, poster: "file:0:poster" });
  const src = (p: string) => `/b/${p}`;
  expect(video(decodeVideo({}), { still: () => false, icon }).player(() => ({ ...a(), type: "image/png" }), src)).toBeNull();
  const plain = draw(() => video(decodeVideo({}), { still: () => false, icon }).player(a, src));
  const v = plain.querySelector("video");
  expect([v?.getAttribute("src"), v?.getAttribute("poster"), v?.getAttribute("width"), v?.getAttribute("height")]).toEqual(["/b/file:0", "/b/file:0:poster", "360", "640"]);
  expect(v?.hasAttribute("controls")).toBe(true);
  expect(v?.getAttribute("aria-label")).toBe("hop.webm");
  expect(plain.querySelector(".video-sound, .video-time, .video-play")).toBeNull();
  const feed = draw(() => video(decodeVideo({ autoplay: true, controls: false, sound: true, time: true, loop: true }), { still: () => true, icon }).player(a, src));
  const fv = feed.querySelector("video");
  expect(fv?.hasAttribute("controls")).toBe(false);
  expect(fv?.hasAttribute("loop")).toBe(true);
  expect(fv?.muted).toBe(true);
  expect(feed.querySelector(".video-time")?.textContent).toBe("0:12");
  const sound = feed.querySelector<HTMLButtonElement>(".video-sound");
  expect(sound?.getAttribute("aria-pressed")).toBe("false");
  expect(sound?.getAttribute("aria-label")).toBe("Turn sound on");
  sound?.click();
  expect(fv?.muted).toBe(false);
  expect(sound?.getAttribute("aria-pressed")).toBe("true");
  expect(feed.querySelector(".video-play")?.getAttribute("aria-label")).toBe("Play");
});

test("voice: a sound declaring a waveform is a voice message, drawn with its bars, length and speeds", async () => {
  expect(resample([0.1, 0.9, 0.2, 0.4], 2)).toEqual([0.9, 0.4]);
  expect(resample([0.5], 3)).toEqual([0.5, 0.5, 0.5]);
  const w = atob(encodeWaveform([0.1, 0.5]));
  expect(w.length).toBe(WAVE_STEPS);
  expect(Math.max(...Array.from({ length: w.length }, (_, i) => w.charCodeAt(i)))).toBe(255);
  const o = decodeVoice({ bars: 8, speeds: [1, 1.5, 2] });
  const player = voicePlayer(o, { icon });
  const src = (p: string) => `/b/${p}`;
  expect(player(() => ({ prop: "file:0", name: "song.ogg", type: "audio/ogg", duration: 3, waveform: null }), src)).toBeNull();
  expect(player(() => ({ prop: "file:0", name: "v.png", type: "image/png", duration: 3, waveform: [1] }), src)).toBeNull();
  const host = draw(() => player(() => ({ prop: "file:0", name: "voice-message.ogg", type: "audio/ogg", duration: 7.4, waveform: [0, 0.5, 1, 0.5] }), src));
  expect(host.querySelectorAll(".voice-bar").length).toBe(8);
  expect(host.querySelector(".voice")?.getAttribute("aria-label")).toBe("Voice message, 0:07");
  expect(host.querySelector(".voice-time")?.textContent).toBe("0:07");
  expect(host.querySelector("audio")?.getAttribute("src")).toBe("/b/file:0");
  const wave = host.querySelector(".voice-wave");
  expect([wave?.getAttribute("role"), wave?.getAttribute("aria-valuemax"), wave?.getAttribute("aria-valuetext")]).toEqual(["slider", "7", "0:00 of 0:07"]);
  press(wave, "ArrowRight");
  await settled();
  expect(wave?.getAttribute("aria-valuetext")).toBe("0:05 of 0:07");
  expect(host.querySelectorAll(".voice-bar[data-played]").length).toBeGreaterThan(0);
  press(wave, "End");
  expect(wave?.getAttribute("aria-valuenow")).toBe("7");
  const speed = host.querySelector<HTMLButtonElement>(".voice-speed");
  expect(speed?.textContent).toBe("1×");
  speed?.click();
  expect(speed?.textContent).toBe("1.5×");
  expect(host.querySelector("audio")?.playbackRate).toBe(1.5);
  const one = draw(() => voicePlayer(decodeVoice({}), { icon })(() => ({ prop: "file:0", name: "v.ogg", type: "audio/ogg", duration: 1, waveform: [1] }), src));
  expect(one.querySelector(".voice-speed")).toBeNull();
});

function fakeRecorder() {
  const made: { cancelled: boolean; stopped: boolean }[] = [];
  let answer: Recording | string | null = null;
  return {
    made,
    refuse: (why: string) => { answer = why; },
    record: (): Promise<Recording | string> => {
      if (answer !== null) return Promise.resolve(answer);
      const state = { cancelled: false, stopped: false };
      made.push(state);
      let level = 0;
      return Promise.resolve({
        level: () => (level = (level + 0.3) % 1),
        stop: () => {
          state.stopped = true;
          return Promise.resolve(new Blob(["opus"], { type: "audio/ogg" }));
        },
        cancel: () => { state.cancelled = true; },
      });
    },
  };
}

test("voice: recording from the composer's part, then sending it as a chosen file with its length and waveform", async () => {
  const rec = fakeRecorder();
  const attached: { file: File; about: Record<string, Json> }[] = [];
  const posted: string[] = [];
  const host = draw(() => {
    const part = voicePart(decodeVoice({ bars: 10 }), { record: rec.record, icon });
    return (
      <div>
        <button type="button" class="start" onClick={part.start} />
        <solid.Show when={part.active()}>{part.View((text) => { posted.push(text); return Promise.resolve(true); }, (f, about) => { attached.push({ file: f, about }); })}</solid.Show>
        <span class="problem-now">{part.problem() ?? ""}</span>
      </div>
    );
  });
  host.querySelector<HTMLButtonElement>(".start")?.click();
  await settled();
  expect(host.querySelector(".voice-recorder")?.getAttribute("data-state")).toBe("recording");
  expect(host.querySelector(".problem-now")?.textContent).toBe("Send or delete the voice message first.");
  await new Promise((r) => setTimeout(r, 350));
  expect(host.querySelectorAll(".voice-recorder .voice-bar").length).toBeGreaterThan(1);
  host.querySelector<HTMLButtonElement>(".voice-send")?.click();
  await settled();
  expect(rec.made[0]?.stopped).toBe(true);
  expect(posted).toEqual([""]);
  expect(attached[0]?.file.name).toBe("voice-message.ogg");
  expect(attached[0]?.file.type).toBe("audio/ogg");
  expect(attached[0]?.about.duration).toBeGreaterThan(0.2);
  const sent = attached[0]?.about.waveform;
  expect(typeof sent === "string" ? atob(sent).length : 0).toBe(WAVE_STEPS);
  // Delete ends a recording keeping nothing.
  host.querySelector<HTMLButtonElement>(".start")?.click();
  await settled();
  host.querySelector<HTMLButtonElement>(".voice-delete")?.click();
  await settled();
  expect(rec.made[1]?.cancelled).toBe(true);
  expect(host.querySelector(".voice-recorder")).toBeNull();
  expect(attached.length).toBe(1);
  // A microphone that can't be used is said in place.
  rec.refuse("The microphone wasn't allowed.");
  host.querySelector<HTMLButtonElement>(".start")?.click();
  await settled();
  expect(host.querySelector('.voice-recorder [role="alert"]')?.textContent).toBe("The microphone wasn't allowed.");
  expect(host.querySelector<HTMLButtonElement>(".voice-send")?.disabled).toBe(true);
});

test("the composer: a recording goes as an attachment of the item its part sends; a bar part sits beside the menu", async () => {
  const acts: Action[] = [];
  const uploads: string[] = [];
  const act = (a: Action): Promise<Outcome> => {
    acts.push(a);
    return Promise.resolve({ ok: true, made: "new" });
  };
  const space: Thing = { id: "server", held: true, typed: { kind: "place", place: "place.server", name: "s", topic: "", columns: [], look: { composition: null, style: "" } } };
  const rec = fakeRecorder();
  const host = draw(() =>
    composer(decodeComposer({ enter: "submit", menu: "Add", attach: "files", bar: ["voice"] }), {
      act,
      provide: () => () => undefined,
      editor: { provide: () => () => undefined, keysOf: () => undefined },
      space: () => space,
      into: () => "general",
      name: () => "#general",
      own: () => null,
      probe: () => Promise.resolve({}),
      focused: () => false,
      keyed: false,
      replying: { get: () => null, set: () => undefined },
      changes: none,
      thing: () => Promise.reject(new Error("unused")),
      me: () => ({ id: "me", name: "me" }),
      isOpen: () => false,
      close: () => undefined,
      suggest: [],
      icon,
      upload: (s, p) => {
        uploads.push(`${s}/${p}`);
        return Promise.resolve({ ok: true });
      },
      parts: [() => voicePart(decodeVoice({}), { record: rec.record, icon })],
      avatarOf: () => null,
      typing: null,
    }).draw(),
  );
  await settled();
  const mic = host.querySelector<HTMLButtonElement>('.composer-bar > .composer-part[data-part="voice"]');
  expect(mic).not.toBeNull();
  expect(host.querySelector('.composer-menu-panel [data-part="voice"]')).toBeNull();
  mic?.click();
  await settled();
  expect(host.querySelector<HTMLButtonElement>(".composer-submit")?.disabled).toBe(true);
  await new Promise((r) => setTimeout(r, 150));
  host.querySelector<HTMLButtonElement>(".voice-send")?.click();
  await settled();
  const made = acts.find((a) => a.do === "make");
  if (made?.do !== "make") throw new Error("nothing made");
  expect(made.props.text).toBe("");
  const declared = made.props.attachments as Record<string, Json>[];
  expect(declared.map((d) => [d.prop, d.name, d.type])).toEqual([["file:0", "voice-message.ogg", "audio/ogg"]]);
  expect(typeof declared[0]?.waveform).toBe("string");
  expect(uploads).toEqual(["new/file:0"]);
  expect(host.querySelector(".voice-recorder")).toBeNull();
});

test("the tray: a chosen file is measured before it can be sent; a video's frame goes up beside it; a made file is added as chosen", async () => {
  let measure: ((m: Measured) => void) | null = null;
  const uploads: string[] = [];
  const t = solid.createRoot(() =>
    createTray({ accepts: "media", max: 2, maxBytes: null, alt: false }, {
      upload: (s, p) => {
        uploads.push(`${s}/${p}`);
        return Promise.resolve({ ok: true });
      },
      probe: () => new Promise((r) => { measure = r; }),
      icon,
    }),
  );
  const host = draw(() => t.Choose());
  const input = host.querySelector<HTMLInputElement>("input.attach-input");
  if (input === null) throw new Error("no input");
  const clip = new window.File(["vid"], "hop.webm", { type: "video/webm" }) as unknown as File;
  Object.defineProperty(input, "files", { value: [clip], configurable: true });
  input.dispatchEvent(new DomEvent("change", { bubbles: true }));
  await settled();
  expect(t.waiting()).toBe("Getting the files ready…");
  (measure as ((m: Measured) => void) | null)?.({ width: 360, height: 640, duration: 2.234, poster: new Blob(["jpg"], { type: "image/jpeg" }) });
  await settled();
  expect(t.waiting()).toBeNull();
  expect(t.declared()).toEqual([{ width: 360, height: 640, duration: 2.23, prop: "file:0", name: "hop.webm", type: "video/webm", size: 3, alt: "", poster: "file:0:poster" }]);
  t.add(new window.File(["ogg"], "voice-message.ogg", { type: "audio/ogg" }) as unknown as File, { duration: 1.5, waveform: "AAA=" });
  expect(t.declared()[1]).toEqual({ duration: 1.5, waveform: "AAA=", prop: "file:1", name: "voice-message.ogg", type: "audio/ogg", size: 3, alt: "" });
  t.sendInto("post");
  await settled();
  expect(uploads.sort()).toEqual(["post/file:0", "post/file:0:poster", "post/file:1"]);
  expect(t.any()).toBe(false);
});

test("carousel: one at a time at the first one's shape within bounds, stepped by arrows and keys, with dots and a count", () => {
  expect(ratioOf("4/5")).toBe(0.8);
  expect(ratioOf("1.91/1")).toBe(1.91);
  expect(ratioOf("x")).toBeNull();
  const o = decodeCarousel({ counter: true });
  expect(shapeOf(o, { width: 360, height: 640 })).toBe(0.8);
  expect(shapeOf(o, { width: 400, height: 400 })).toBe(1);
  expect(shapeOf(o, { width: 3000, height: 1000 })).toBe(1.91);
  expect(shapeOf(o, undefined)).toBe(1);
  const slide = (key: string, video = false) => ({ key, width: 400, height: 400, video, view: () => <i data-slide={key} /> });
  const host = draw(() => carousel(o, { still: () => true, icon }).arrange([slide("a"), slide("b", true), slide("c")]));
  const root = host.querySelector(".carousel");
  expect([root?.getAttribute("role"), root?.getAttribute("aria-roledescription"), root?.getAttribute("aria-label")]).toEqual(["region", "carousel", "3 items"]);
  expect([...host.querySelectorAll(".carousel-slide")].map((s) => s.getAttribute("aria-label"))).toEqual(["1 of 3", "2 of 3", "3 of 3"]);
  expect(host.querySelector('.carousel-slide[data-video]')?.querySelector("[data-slide]")?.getAttribute("data-slide")).toBe("b");
  const current = () => [...host.querySelectorAll(".carousel-dot")].findIndex((d) => d.hasAttribute("data-current"));
  expect(current()).toBe(0);
  expect(host.querySelector('[data-step="previous"]')).toBeNull();
  expect(host.querySelector(".carousel-counter")?.textContent).toBe("1/3");
  host.querySelector<HTMLButtonElement>('[data-step="next"]')?.click();
  expect(current()).toBe(1);
  expect(host.querySelector(".carousel-counter")?.textContent).toBe("2/3");
  let outside = 0;
  host.addEventListener("keydown", () => { outside++; });
  press(root, "ArrowRight");
  expect(current()).toBe(2);
  expect(outside).toBe(0);
  expect(host.querySelector('[data-step="next"]')).toBeNull();
  press(root, "ArrowRight");
  expect(current()).toBe(2);
  press(root, "ArrowLeft");
  expect(current()).toBe(1);
  const single = draw(() => carousel(o, { still: () => true, icon }).arrange([slide("only")]));
  expect(single.querySelector(".carousel-step, .carousel-dots, .carousel-counter")).toBeNull();
});

test("the picture grid marks albums and videos, and under a tab its options name tiles only that tab's items at its shape", async () => {
  const items = [withFiles("album", [file(0, "image/png"), file(1, "image/png")]), withFiles("clip", [file(0, "video/webm")]), withFiles("one", [file(0, "image/png")])];
  const tiled = (t: Thing) => ({ src: `/t/${t.id}`, type: t.id === "clip" ? "video/webm" : "image/png", count: t.id === "album" ? 2 : 1 });
  expect(inTab(items, { types: ["video/"], shape: null, columns: null }, tiled).map((t) => t.id)).toEqual(["clip"]);
  expect(inTab(items, undefined, tiled).length).toBe(3);
  const [tab, setTab] = solid.createSignal<string | null>(null);
  const o = decodeGallery({ tabs: { reels: { types: ["video/"], shape: "9/16" } }, emptyTabs: { reels: "No reels yet." } });
  const host = draw(() => gallery(o, { changes: none, items: () => Promise.resolve(items), shown: () => withFiles("g", []), tiled, tab, open: () => undefined, icon }).draw());
  await settled();
  const mark = (id: string) => host.querySelector(`[data-id="${id}"] .gallery-mark`)?.getAttribute("data-mark") ?? null;
  expect([mark("album"), mark("clip"), mark("one")]).toEqual(["album", "video", null]);
  expect(host.querySelector('[data-id="album"] .gallery-mark i')?.getAttribute("aria-label")).toBe("Carousel");
  setTab("reels");
  await settled();
  expect([...host.querySelectorAll(".gallery-tile")].map((t) => t.getAttribute("data-id"))).toEqual(["clip"]);
  expect(host.querySelector(".gallery")?.getAttribute("style")).toContain("--tile-shape: 9/16");
  setTab("tagged");
  await settled();
  expect(host.querySelectorAll(".gallery-tile").length).toBe(3);
  const empty = draw(() => gallery(o, { changes: none, items: () => Promise.resolve(items.slice(0, 1)), shown: () => withFiles("g", []), tiled, tab: () => "reels", open: () => undefined, icon }).draw());
  await settled();
  expect(empty.querySelector(".gallery-empty")?.textContent).toBe("No reels yet.");
});

test("the site nav: an entry named in `acts` does the site's main action (Instagram's Create)", () => {
  let acted = 0;
  const host = draw(() => siteNav(decodeSiteNav({ items: ["home", "create"], acts: ["create"] }), { linkTo: (n) => (n === "home" ? "/" : null), current: () => "home", act: () => { acted++; }, logo: () => null, badge: () => 0, icon }).draw());
  const create = host.querySelector<HTMLButtonElement>('button.site-nav-item[data-page="create"]');
  expect(create?.textContent).toContain("Create");
  create?.click();
  expect(acted).toBe(1);
});

test("blobs are served in the one byte range a media element asks for", () => {
  expect(byteRange(null, 100)).toBeNull();
  expect(byteRange("bytes=0-", 100)).toEqual({ from: 0, to: 99 });
  expect(byteRange("bytes=10-19", 100)).toEqual({ from: 10, to: 19 });
  expect(byteRange("bytes=90-200", 100)).toEqual({ from: 90, to: 99 });
  expect(byteRange("bytes=-10", 100)).toEqual({ from: 90, to: 99 });
  expect(byteRange("bytes=100-", 100)).toBe("unsatisfiable");
  expect(byteRange("bytes=5-3", 100)).toBeNull();
  expect(byteRange("bytes=0-1,5-6", 100)).toBeNull();
  expect(byteRange("items=0-1", 100)).toBeNull();
});
