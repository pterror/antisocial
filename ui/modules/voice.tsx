/**
 * Voice messages: recorded in the composer from the browser's microphone and sent as an attached
 * sound with its length and how loud it is along it, then drawn as a voice-message player (a play
 * button, the waveform filling as it plays, the time, and the speeds the options offer) in place of
 * a plain sound file. Any sound with a waveform is drawn so, whatever recorded it.
 */
import { createSignal, For, onCleanup, Show, type JSX } from "solid-js";
import type { Key } from "../../client/index.ts";
import { opt, options } from "../../public/space/options.ts";
import type { ComposerPart } from "./composer.tsx";

export const voiceOptions = options({
  /** The composer's button that starts recording. */
  label: opt.text("Voice message"),
  /** How many bars the waveform is drawn as. */
  bars: opt.int(40),
  /** The playback speeds offered, cycled by a button; one speed offers none. */
  speeds: opt.values([1]),
  /** The longest recording, in seconds; recording stops there, to be sent or deleted. */
  max: opt.int(600),
  /** The sent file's name, before its extension. */
  name: opt.text("voice-message"),
});

export type VoiceOptions = ReturnType<typeof voiceOptions.decode>;

/** A recording under way, as the browser's recorder gives it. */
export interface Recording {
  /** How loud it is now, from 0 to 1. */
  level: () => number;
  stop: () => Promise<Blob>;
  cancel: () => void;
}

export interface VoiceNeeds {
  /** Starts recording from the microphone, or says why it can't. */
  record: () => Promise<Recording | string>;
  icon: (meaning: string, label?: string) => JSX.Element;
}

/** A sound, as `attachments` hands it its players. */
export interface VoiceFile {
  id: Key;
  name: string;
  type: string;
  duration: number | null;
  waveform: readonly number[] | null;
}

/** How many steps of loudness a recording is sent with. */
export const WAVE_STEPS = 64;
/** How often loudness is sampled while recording, in ms. */
const SAMPLE_EVERY = 100;

/** `m:ss`, from seconds. */
const clock = (seconds: number): string => {
  const s = Math.max(0, Math.round(seconds));
  return `${String(Math.floor(s / 60))}:${String(s % 60).padStart(2, "0")}`;
};

/** `values` as `n` steps, each the loudest of the values it covers. */
export function resample(values: readonly number[], n: number): number[] {
  if (values.length === 0 || n <= 0) return [];
  return Array.from({ length: n }, (_, i) => {
    const from = Math.floor((i * values.length) / n);
    const to = Math.max(from + 1, Math.floor(((i + 1) * values.length) / n));
    return Math.max(...values.slice(from, to));
  });
}

/** Loudness as it's sent: `WAVE_STEPS` numbers from 0 to 1, the loudest at 1. */
export function waveformOf(levels: readonly number[]): number[] {
  const steps = resample(levels.length === 0 ? [0] : levels, WAVE_STEPS);
  const top = Math.max(...steps, 1e-6);
  return steps.map((v) => Math.round((v / top) * 1000) / 1000);
}

const extensionOf = (type: string): string => ({ "audio/ogg": "ogg", "audio/webm": "webm", "audio/mp4": "m4a", "audio/mpeg": "mp3", "audio/wav": "wav" })[type] ?? "audio";

type State = { at: "off" } | { at: "starting" } | { at: "recording"; rec: Recording; started: number } | { at: "recorded"; blob: Blob; seconds: number } | { at: "sending" } | { at: "failed"; why: string };

/**
 * The composer's part: a button starting a recording, and while it's under way the time, the live
 * waveform, Delete and Send. Sending chooses the recording as the composer's file and sends.
 */
export function voicePart(o: VoiceOptions, n: VoiceNeeds): ComposerPart {
  const [state, setState] = createSignal<State>({ at: "off" });
  const [levels, setLevels] = createSignal<number[]>([]);
  const [now, setNow] = createSignal(Date.now());
  let ticking: ReturnType<typeof setInterval> | undefined;
  const halt = () => {
    if (ticking !== undefined) clearInterval(ticking);
    ticking = undefined;
  };
  const stop = () => {
    halt();
    const s = state();
    if (s.at === "recording") s.rec.cancel();
    setState({ at: "off" });
    setLevels([]);
  };
  onCleanup(stop);
  const seconds = () => {
    const s = state();
    return s.at === "recording" ? (now() - s.started) / 1000 : s.at === "recorded" ? s.seconds : 0;
  };
  /** One recording stops once, whether its length ran out or it was sent. */
  const finished = new WeakMap<Recording, Promise<Extract<State, { at: "recorded" }>>>();
  const finish = (s: Extract<State, { at: "recording" }>): Promise<Extract<State, { at: "recorded" }>> => {
    let f = finished.get(s.rec);
    if (f === undefined) {
      halt();
      const secs = (Date.now() - s.started) / 1000;
      f = s.rec.stop().then((blob) => ({ at: "recorded" as const, blob, seconds: secs }));
      finished.set(s.rec, f);
    }
    return f;
  };
  const start = () => {
    setState({ at: "starting" });
    void n.record().then((r) => {
      if (state().at !== "starting") {
        if (typeof r !== "string") r.cancel();
        return;
      }
      if (typeof r === "string") {
        setState({ at: "failed", why: r });
        return;
      }
      const recording = { at: "recording" as const, rec: r, started: Date.now() };
      setState(recording);
      ticking = setInterval(() => {
        setNow(Date.now());
        setLevels([...levels(), r.level()]);
        if (seconds() >= o.max) void finish(recording).then((done) => { if (state() === recording) setState(done); });
      }, SAMPLE_EVERY);
    });
  };
  const send = async (...[post, attach]: Parameters<ComposerPart["View"]>) => {
    const s = state();
    const done = s.at === "recording" ? await finish(s) : s.at === "recorded" ? s : null;
    if (done === null) return;
    setState({ at: "sending" });
    const type = done.blob.type === "" ? "audio/webm" : done.blob.type;
    attach(new File([done.blob], `${o.name}.${extensionOf(type)}`, { type }), { duration: Math.round(done.seconds * 100) / 100, waveform: waveformOf(levels()) });
    if (!(await post(""))) setState(done);
  };
  return {
    name: "voice",
    label: o.label,
    icon: "mic",
    active: () => state().at !== "off",
    start,
    stop,
    say: null,
    problem: () => (state().at === "off" ? null : "Send or delete the voice message first."),
    sent: stop,
    View: (post, attach) => (
      <div class="voice-recorder" role="group" aria-label={o.label} data-state={state().at}>
        <button type="button" class="voice-delete" onClick={stop}>
          {n.icon("trash", "Delete")}
        </button>
        <Show when={state().at === "failed" ? (state() as Extract<State, { at: "failed" }>).why : null}>
          {(why) => (
            <span class="problem" role="alert" data-failed="">
              {why()}
            </span>
          )}
        </Show>
        <Show when={state().at === "starting"}>
          <span class="voice-status">Waiting for the microphone…</span>
        </Show>
        <Show when={state().at === "recording" || state().at === "recorded" || state().at === "sending"}>
          <span class="voice-live" data-recording={state().at === "recording" ? "" : undefined} aria-hidden="true" />
          <span class="voice-time" role="timer" aria-label="Recorded">
            {clock(seconds())}
          </span>
          <span class="voice-wave" aria-hidden="true">
            <For each={resample(levels().slice(-o.bars), Math.min(o.bars, levels().length))}>{(v) => <span class="voice-bar" style={{ "--level": String(v) }} />}</For>
          </span>
        </Show>
        <button type="button" class="voice-send" disabled={state().at !== "recording" && state().at !== "recorded"} onClick={() => void send(post, attach)}>
          {n.icon("send", "Send voice message")}
        </button>
      </div>
    ),
  };
}

/** Draws a sound that has a waveform as a voice message; any other file, not. */
export function voicePlayer(o: VoiceOptions, n: Pick<VoiceNeeds, "icon">) {
  return (a: () => VoiceFile, src: (file: Key) => string): JSX.Element | null => (a().type.startsWith("audio/") && a().waveform !== null ? <Player o={o} n={n} a={a} src={src} /> : null);
}

const SEEK_STEP = 5;

function Player(props: { o: VoiceOptions; n: Pick<VoiceNeeds, "icon">; a: () => VoiceFile; src: (file: Key) => string }) {
  const { o, n } = props;
  const [playing, setPlaying] = createSignal(false);
  const [at, setAt] = createSignal(0);
  const [known, setKnown] = createSignal<number | null>(null);
  const [rate, setRate] = createSignal(0);
  const speeds = o.speeds.filter((s): s is number => typeof s === "number" && s > 0);
  let audio!: HTMLAudioElement;
  const length = () => props.a().duration ?? known() ?? 0;
  const bars = () => resample(props.a().waveform ?? [], o.bars);
  const toggle = () => {
    if (audio.paused) audio.play().catch(() => undefined);
    else audio.pause();
  };
  const seek = (t: number) => {
    const to = Math.min(Math.max(0, t), length());
    audio.currentTime = to;
    setAt(to);
  };
  const time = () => (playing() || at() > 0 ? at() : length());
  return (
    <div class="voice" role="group" aria-label={`Voice message, ${clock(length())}`} data-state={playing() ? "playing" : "paused"}>
      <button type="button" class="voice-play" aria-label={playing() ? "Pause" : "Play"} onClick={toggle}>
        {playing() ? n.icon("pause") : n.icon("play")}
      </button>
      <span
        class="voice-wave"
        role="slider"
        tabindex="0"
        aria-label="Position"
        aria-valuemin={0}
        aria-valuemax={Math.round(length())}
        aria-valuenow={Math.round(at())}
        aria-valuetext={`${clock(at())} of ${clock(length())}`}
        onPointerDown={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          if (r.width > 0) seek(((e.clientX - r.left) / r.width) * length());
        }}
        onKeyDown={(e) => {
          const to = e.key === "ArrowRight" ? at() + SEEK_STEP : e.key === "ArrowLeft" ? at() - SEEK_STEP : e.key === "Home" ? 0 : e.key === "End" ? length() : null;
          if (to === null) return;
          e.preventDefault();
          seek(to);
        }}
      >
        <For each={bars()}>{(v, i) => <span class="voice-bar" data-played={length() > 0 && (i() + 0.5) / bars().length <= at() / length() ? "" : undefined} style={{ "--level": String(v) }} />}</For>
      </span>
      <span class="voice-time">{clock(time())}</span>
      <Show when={speeds.length > 1}>
        <button
          type="button"
          class="voice-speed"
          aria-label={`Playback speed ${String(speeds[rate()] ?? 1)}×`}
          onClick={() => {
            const next = (rate() + 1) % speeds.length;
            setRate(next);
            audio.playbackRate = speeds[next] ?? 1;
          }}
        >
          {speeds[rate()] ?? 1}×
        </button>
      </Show>
      <audio
        ref={audio}
        class="voice-audio"
        src={props.src(props.a().id)}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => { setPlaying(false); setAt(0); }}
        onTimeUpdate={() => setAt(audio.currentTime)}
        onDurationChange={() => { if (Number.isFinite(audio.duration)) setKnown(audio.duration); }}
      />
    </div>
  );
}
