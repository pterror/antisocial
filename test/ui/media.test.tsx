/** What a message carries: its files, the video player, and voice messages recorded and played. */
import { expect, test } from "bun:test";
import { draw, icon, press, settled, texts } from "./draw.ts";
import type { Json, Row } from "../../client/index.ts";
import type { Player, Slide } from "../../ui/modules/attachments.tsx";
import type { Recording } from "../../ui/modules/voice.tsx";

const { createSignal, Show } = await import("solid-js");
const { attachments, attachmentsOptions, filesOf } = await import("../../ui/modules/attachments.tsx");
const { clock, video, videoOptions } = await import("../../ui/modules/video.tsx");
const { resample, voiceOptions, voicePart, voicePlayer, WAVE_STEPS, waveformOf } = await import("../../ui/modules/voice.tsx");

const made_at = "2026-11-01T00:00:00Z";
const file = (thing: string, type: string, more: Record<string, Json> = {}): Row => ({ thing, pos: 0, item: { author: "dae", made_at, is: { named: { name: `${thing}.x` }, media: { type, size: 100, arrived: 100, ...more } } } });
const message = (...parts: Row[]): Row => ({ thing: "m", pos: 1, item: { author: "dae", made_at, is: { said: { body: "" } }, parts } });
const src = (id: string) => `/media/${id}`;
const key = (el: Element | null, k: string) => el?.dispatchEvent(new window.KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));

test("files are read from the parts, in order; one whose bytes aren't all there isn't ready", () => {
  const files = filesOf(message(file("a", "image/png", { width: 400, height: 300 }), file("b", "video/webm", { seconds: 2.2, poster: "p" }), file("c", "audio/ogg", { waveform: [0, 1, 0.5], arrived: 3 }), { thing: "e", pos: 0, item: { author: "dae", made_at, is: { event: {} } } }));
  expect(files.map((f) => [f.id, f.width, f.height, f.duration, f.poster, f.waveform, f.ready])).toEqual([["a", 400, 300, null, null, null, true], ["b", null, null, 2.2, "p", null, true], ["c", null, null, null, null, [0, 1, 0.5], false]]);
});

test("each file is drawn by its type: a picture at its size, a video with its frame, a sound, anything else by name", () => {
  const host = draw(() => attachments(attachmentsOptions.decode({}), { src, players: [], slides: null, like: null, icon }).item(message(file("a", "image/png", { width: 400, height: 300 }), file("b", "video/webm", { poster: "p" }), file("c", "audio/ogg"), file("d", "text/plain"))));
  const img = host.querySelector("img.attachment-image");
  expect(["src", "width", "height"].map((x) => img?.getAttribute(x))).toEqual(["/media/a", "400", "300"]);
  expect(host.querySelector(".attachment")?.getAttribute("style")).toContain("--media-shape: 400 / 300");
  expect(host.querySelector("video")?.getAttribute("poster")).toBe("/media/p");
  expect(host.querySelector("audio")).not.toBeNull();
  expect(texts(host, ".attachment-file").at(-1)).toContain("d.x");
});

test("the first player that takes a file draws it; what places slides is given the pictures and videos; elements stay as the row changes", async () => {
  const players: Player[] = [(a) => (a().type.startsWith("audio/") ? <b class="took-audio" /> : null), (a) => (a().type.startsWith("video/") ? <b class="took-video" /> : null)];
  let slides: readonly Slide[] = [];
  const row = message(file("a", "image/png"), file("b", "video/webm"), file("c", "audio/ogg"));
  const [item, setItem] = createSignal(row.item);
  const host = draw(() => attachments(attachmentsOptions.decode({}), { src, players, icon, like: null, slides: (s) => { slides = s; return <div class="arranged">{s.map((x) => x.view())}</div>; } }).item({ thing: "m", pos: 1, get item() { return item(); } }));
  await settled();
  expect(slides.map((s) => [s.key, s.video])).toEqual([["a", false], ["b", true]]);
  const drawn = host.querySelector(".arranged .took-video");
  expect([drawn, host.querySelector(".arranged img"), host.querySelector(".took-audio")].includes(null)).toBe(false);
  setItem({ author: "dae", made_at, ...row.item, counts: { "reaction 👍": 1 } });
  await settled();
  expect(host.querySelector(".took-video")).toBe(drawn as HTMLElement);
});

test("video: plays at its size with its frame; the options give controls, a sound button and the time left", () => {
  expect([clock(0), clock(75.9)]).toEqual(["0:00", "1:15"]);
  const a = () => ({ id: "v", name: "hop.webm", type: "video/webm", alt: "", width: 360, height: 640, duration: 12, poster: "p" });
  const player = (o: Record<string, Json>, still = false) => video(videoOptions.decode(o), { still: () => still, icon }).player;
  expect(player({})(() => ({ ...a(), type: "image/png" }), src)).toBeNull();
  const plain = draw(() => player({})(a, src));
  const v = plain.querySelector("video");
  expect(["src", "poster", "width", "height", "aria-label"].map((x) => v?.getAttribute(x))).toEqual(["/media/v", "/media/p", "360", "640", "hop.webm"]);
  expect(v?.hasAttribute("controls")).toBe(true);
  expect(plain.querySelector(".video-sound, .video-time, .video-play")).toBeNull();
  const feed = draw(() => player({ autoplay: true, controls: false, sound: true, time: true, loop: true }, true)(a, src));
  const fv = feed.querySelector("video");
  expect([fv?.hasAttribute("controls"), fv?.hasAttribute("loop"), fv?.muted]).toEqual([false, true, true]);
  expect(texts(feed, ".video-time")).toEqual(["0:12"]);
  const sound = feed.querySelector<HTMLButtonElement>(".video-sound");
  expect(sound?.getAttribute("aria-label")).toBe("Turn sound on");
  sound?.click();
  expect([fv?.muted, sound?.getAttribute("aria-pressed")]).toEqual([false, "true"]);
  expect(feed.querySelector(".video-play")?.getAttribute("aria-label")).toBe("Play");
});

test("voice: a sound with a waveform is a voice message, drawn with its bars, length and speeds", async () => {
  expect(resample([0.1, 0.9, 0.2, 0.4], 2)).toEqual([0.9, 0.4]);
  expect(resample([0.5], 3)).toEqual([0.5, 0.5, 0.5]);
  const w = waveformOf([0.1, 0.5]);
  expect([w.length, Math.max(...w)]).toEqual([WAVE_STEPS, 1]);
  const player = voicePlayer(voiceOptions.decode({ bars: 8, speeds: [1, 1.5, 2] }), { icon });
  const sound = { id: "s", name: "voice-message.ogg", type: "audio/ogg", duration: 7.4, waveform: [0, 0.5, 1, 0.5] };
  expect(player(() => ({ ...sound, waveform: null }), src)).toBeNull();
  expect(player(() => ({ ...sound, type: "image/png" }), src)).toBeNull();
  const host = draw(() => player(() => sound, src));
  expect(host.querySelectorAll(".voice-bar").length).toBe(8);
  expect(host.querySelector(".voice")?.getAttribute("aria-label")).toBe("Voice message, 0:07");
  expect(host.querySelector("audio")?.getAttribute("src")).toBe("/media/s");
  const wave = host.querySelector(".voice-wave");
  expect(["role", "aria-valuemax", "aria-valuetext"].map((x) => wave?.getAttribute(x))).toEqual(["slider", "7", "0:00 of 0:07"]);
  key(wave, "ArrowRight");
  await settled();
  expect(wave?.getAttribute("aria-valuetext")).toBe("0:05 of 0:07");
  expect(host.querySelectorAll(".voice-bar[data-played]").length).toBeGreaterThan(0);
  key(wave, "End");
  expect(wave?.getAttribute("aria-valuenow")).toBe("7");
  await press(host, ".voice-speed");
  expect(texts(host, ".voice-speed")).toEqual(["1.5×"]);
  expect(host.querySelector("audio")?.playbackRate).toBe(1.5);
  expect(draw(() => voicePlayer(voiceOptions.decode({}), { icon })(() => sound, src)).querySelector(".voice-speed")).toBeNull();
});

test("voice: recording from the composer's part, then sending it as a file with its length and waveform; deleting keeps nothing", async () => {
  const made: { canceled: boolean; stopped: boolean }[] = [];
  let refusal: string | null = null;
  const record = (): Promise<Recording | string> => {
    if (refusal !== null) return Promise.resolve(refusal);
    const state = { canceled: false, stopped: false };
    made.push(state);
    let level = 0;
    return Promise.resolve({
      level: () => (level = (level + 0.3) % 1),
      stop: () => { state.stopped = true; return Promise.resolve(new Blob(["opus"], { type: "audio/ogg" })); },
      cancel: () => { state.canceled = true; },
    });
  };
  const attached: { file: File; about: Readonly<Record<string, unknown>> | undefined }[] = [];
  const posted: string[] = [];
  const part = voicePart(voiceOptions.decode({ bars: 10 }), { record, icon });
  const host = draw(() => <Show when={part.active()}>{part.View((text) => { posted.push(text); return Promise.resolve(true); }, (f, about) => { attached.push({ file: f, about }); })}</Show>);
  part.start();
  await settled();
  expect(host.querySelector(".voice-recorder")?.getAttribute("data-state")).toBe("recording");
  expect(part.problem()).toBe("Send or delete the voice message first.");
  await new Promise((r) => setTimeout(r, 350));
  expect(host.querySelectorAll(".voice-recorder .voice-bar").length).toBeGreaterThan(1);
  await press(host, ".voice-send");
  expect([made[0]?.stopped, posted]).toEqual([true, [""]]);
  expect([attached[0]?.file.name, attached[0]?.file.type]).toEqual(["voice-message.ogg", "audio/ogg"]);
  expect(attached[0]?.about?.duration).toBeGreaterThan(0.2);
  expect((attached[0]?.about?.waveform as number[]).length).toBe(WAVE_STEPS);
  part.stop();
  await settled();
  part.start();
  await settled();
  await press(host, ".voice-delete");
  expect([made[1]?.canceled, attached.length]).toEqual([true, 1]);
  expect(host.querySelector(".voice-recorder")).toBeNull();
  refusal = "The microphone wasn't allowed.";
  part.start();
  await settled();
  expect(texts(host, "[role=alert]")).toEqual(["The microphone wasn't allowed."]);
  expect(host.querySelector<HTMLButtonElement>(".voice-send")?.disabled).toBe(true);
});
