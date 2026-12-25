/**
 * How an attached video plays where it's drawn: at its own shape from the first frame (its declared
 * size, with the frame its uploader's browser took standing for it), and, where a feed plays them,
 * muted on its own while at least half of it is in view, with a button for the sound and the time
 * left over it. Nothing plays on its own for a person who asked for less motion.
 */
import { createSignal, onMount, Show, type JSX } from "solid-js";
import type { Key } from "../../client/index.ts";
import { whenPlaced } from "../../public/placed.ts";
import { opt, options } from "../../public/space/options.ts";

export const videoOptions = options({
  /** Plays muted while at least half of it is in view, as feeds play video. */
  autoplay: opt.bool(false),
  loop: opt.bool(false),
  /** The browser's own controls; without them a press plays or pauses it. */
  controls: opt.bool(true),
  /** A button over it turning the sound on and off. */
  sound: opt.bool(false),
  /** The time left, over it. */
  time: opt.bool(false),
});

export type VideoOptions = ReturnType<typeof videoOptions.decode>;

/** A video, as `attachments` hands it its players. */
export interface VideoFile {
  id: Key;
  name: string;
  type: string;
  alt: string;
  width: number | null;
  height: number | null;
  duration: number | null;
  poster: Key | null;
}

export interface VideoNeeds {
  /** Whether motion should be left out now (the person's setting, else the system's). */
  still: () => boolean;
  icon: (meaning: string, label?: string) => JSX.Element;
}

/** `m:ss`, from seconds. */
export const clock = (seconds: number): string => {
  const s = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(s / 60))}:${String(s % 60).padStart(2, "0")}`;
};

/** How much of it must be in view for it to play on its own. */
const IN_VIEW = 0.5;

export function video(o: VideoOptions, n: VideoNeeds) {
  return {
    player: (a: () => VideoFile, src: (file: Key) => string): JSX.Element | null => (a().type.startsWith("video/") ? <Player o={o} n={n} a={a} src={src} /> : null),
  };
}

function Player(props: { o: VideoOptions; n: VideoNeeds; a: () => VideoFile; src: (file: Key) => string }) {
  const { o, n } = props;
  const a = () => props.a();
  const [muted, setMuted] = createSignal(o.autoplay);
  const [playing, setPlaying] = createSignal(false);
  const [left, setLeft] = createSignal<number | null>(a().duration);
  let el!: HTMLVideoElement;
  const auto = () => o.autoplay && !n.still();
  onMount(() => {
    el.muted = o.autoplay;
    if (!auto() || typeof IntersectionObserver === "undefined") return;
    const seen = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting && e.intersectionRatio >= IN_VIEW) el.play().catch(() => undefined);
          else el.pause();
        }
      },
      { threshold: [0, IN_VIEW] },
    );
    whenPlaced(el, () => {
      seen.observe(el);
      return () => { seen.disconnect(); };
    });
  });
  const toggle = () => {
    if (el.paused) el.play().catch(() => undefined);
    else el.pause();
  };
  return (
    <div class="video" data-state={playing() ? "playing" : "paused"} data-muted={muted() ? "" : undefined}>
      <video
        ref={el}
        class="attachment-video"
        src={props.src(a().id)}
        poster={a().poster === null ? undefined : props.src(a().poster ?? "")}
        width={a().width ?? undefined}
        height={a().height ?? undefined}
        controls={o.controls}
        loop={o.loop}
        playsinline
        preload="metadata"
        aria-label={a().alt === "" ? a().name : a().alt}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onVolumeChange={() => setMuted(el.muted)}
        onTimeUpdate={() => {
          const d = Number.isFinite(el.duration) ? el.duration : a().duration;
          setLeft(d === null ? null : d - el.currentTime);
        }}
        onClick={o.controls ? undefined : toggle}
      />
      <Show when={!o.controls}>
        <button type="button" class="video-play" aria-label={playing() ? "Pause" : "Play"} onClick={toggle}>
          {playing() ? n.icon("pause") : n.icon("play")}
        </button>
      </Show>
      <Show when={o.sound}>
        <button type="button" class="video-sound" aria-pressed={!muted()} aria-label={muted() ? "Turn sound on" : "Mute"} onClick={() => { el.muted = !el.muted; setMuted(el.muted); }}>
          {muted() ? n.icon("muted") : n.icon("volume")}
        </button>
      </Show>
      <Show when={o.time ? left() : null}>{(t) => <span class="video-time">{clock(t())}</span>}</Show>
    </div>
  );
}
