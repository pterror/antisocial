/**
 * Changing a picture where it's drawn: a profile's avatar or banner, a space's icon or banner. A file
 * chosen is cropped to the picture's shape first where that's asked for, then uploaded as a blob prop
 * of the thing it belongs to, through the same upload any program uses; its progress, and its failure
 * with a way to try again, are said over the picture. A helper library for the modules that edit
 * pictures; it holds no state beyond one choice.
 */
import { createSignal, onCleanup, onMount, Show, type JSX } from "solid-js";
import type { Action, Outcome } from "../../src/actions.ts";
import { slider } from "../style/controls/slider.ts";
import { Modal } from "./surface.tsx";

export interface PictureNeeds {
  upload: (scope: string, prop: string, file: Blob, progress: (sent: number, total: number) => void) => Promise<Outcome>;
  act: (action: Action) => Promise<Outcome>;
  icon: (meaning: string, label?: string) => JSX.Element;
}

/** Where a picture goes: the thing to upload into, made first if it has to be (a profile not yet made). */
export type Into = () => Promise<{ ok: true; scope: string } | { ok: false; reason: string }>;

type State = { at: "idle" } | { at: "cropping"; file: File } | { at: "uploading"; sent: number; total: number } | { at: "failed"; reason: string; retry: (() => void) | null };

/**
 * A picture with the control that changes it over it. `aspect` (width over height) is the shape the
 * picture is cropped to before it's sent; null sends the file as chosen. `own`: whether the thing
 * holds a picture of its own here, which can be removed.
 */
export function PictureChooser(props: { label: string; prop: string; aspect: number | null; round?: boolean; own: boolean; into: Into; n: PictureNeeds; children: JSX.Element }) {
  const [state, setState] = createSignal<State>({ at: "idle" });
  let input: HTMLInputElement | undefined;
  const send = async (file: Blob) => {
    const retry = () => void send(file);
    setState({ at: "uploading", sent: 0, total: file.size });
    const into = await props.into();
    if (!into.ok) {
      setState({ at: "failed", reason: into.reason, retry });
      return;
    }
    const out = await props.n.upload(into.scope, props.prop, file, (sent, total) => {
      setState({ at: "uploading", sent, total });
    });
    setState(out.ok ? { at: "idle" } : { at: "failed", reason: out.reason, retry });
  };
  const chosen = (file: File | undefined) => {
    if (input) input.value = "";
    if (file === undefined) return;
    if (!file.type.startsWith("image/")) {
      setState({ at: "failed", reason: "That isn't a picture. Choose a PNG, JPEG, GIF, WebP or SVG.", retry: null });
      return;
    }
    if (props.aspect === null) void send(file);
    else setState({ at: "cropping", file });
  };
  const remove = async () => {
    const into = await props.into();
    if (!into.ok) {
      setState({ at: "failed", reason: into.reason, retry: null });
      return;
    }
    const out = await props.n.act({ do: "set", scope: into.scope, prop: props.prop, value: null });
    setState(out.ok ? { at: "idle" } : { at: "failed", reason: out.reason, retry: () => void remove() });
  };
  return (
    <div class="picture-chooser" data-prop={props.prop} data-state={state().at}>
      {props.children}
      <span class="picture-tools">
        <label class="picture-choose" title={props.label}>
          {props.n.icon("camera", props.label)}
          <input ref={input} type="file" class="picture-input" accept="image/*" disabled={state().at === "uploading"} onChange={(e) => { chosen(e.currentTarget.files?.[0]); }} />
        </label>
        <Show when={props.own && state().at !== "uploading"}>
          <button type="button" class="picture-remove" title="Remove" onClick={() => void remove()}>
            {props.n.icon("close", `Remove ${props.label.replace(/^(Change|Add) /i, "")}`)}
          </button>
        </Show>
      </span>
      <Show when={(() => { const s = state(); return s.at === "uploading" ? s : null; })()}>
        {(s) => <progress class="picture-progress" max={s().total || 1} value={s().sent} aria-label={`Uploading ${props.label.replace(/^(Change|Add) /i, "")}`} />}
      </Show>
      <Show when={(() => { const s = state(); return s.at === "failed" ? s : null; })()}>
        {(s) => (
          <p class="picture-failed problem" role="alert" data-failed="">
            {s().reason}{" "}
            <Show when={s().retry}>
              {(retry) => (
                <button type="button" class="picture-retry" onClick={() => { retry()(); }}>
                  Try again
                </button>
              )}
            </Show>
          </p>
        )}
      </Show>
      <Show when={(() => { const s = state(); return s.at === "cropping" && props.aspect !== null ? { file: s.file, aspect: props.aspect } : null; })()} keyed>
        {(c) => (
          <Crop
            file={c.file}
            aspect={c.aspect}
            round={props.round === true}
            icon={props.n.icon}
            done={(blob) => {
              if (blob === null) setState({ at: "idle" });
              else void send(blob);
            }}
            failed={(reason) => { setState({ at: "failed", reason, retry: null }); }}
          />
        )}
      </Show>
    </div>
  );
}

/** The largest side a cropped picture is sent at, in px: an avatar at 400 square, a banner at 1500 wide. */
const OUT = { square: 400, wide: 1500 } as const;
/** The crop frame's width in the dialog, in CSS px. */
const FRAME = { square: 360, wide: 600 } as const;
const MAX_ZOOM = 4;

/**
 * Cropping a chosen picture to a shape, as X's Edit media does: the picture under a frame of the
 * shape, dragged to place it and zoomed with a slider, then Apply. Answers the cropped picture, or
 * null when cancelled.
 */
export function Crop(props: { file: File; aspect: number; round: boolean; icon: PictureNeeds["icon"]; done: (blob: Blob | null) => void; failed: (reason: string) => void }) {
  const wide = props.aspect >= 1.5;
  const fw = wide ? FRAME.wide : FRAME.square;
  const fh = Math.round(fw / props.aspect);
  const url = URL.createObjectURL(props.file);
  onCleanup(() => { URL.revokeObjectURL(url); });
  const [size, setSize] = createSignal<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = createSignal(1);
  const [at, setAt] = createSignal({ x: 0, y: 0 });
  let img!: HTMLImageElement;
  let track!: HTMLDivElement;
  let thumb!: HTMLSpanElement;
  /** The picture's scale at zoom 1: just covering the frame. */
  const base = () => {
    const s = size();
    return s === null ? 1 : Math.max(fw / s.w, fh / s.h);
  };
  /** Keeps the picture covering the frame. */
  const clamp = (p: { x: number; y: number }, k: number) => {
    const s = size() ?? { w: fw, h: fh };
    return { x: Math.min(0, Math.max(fw - s.w * k, p.x)), y: Math.min(0, Math.max(fh - s.h * k, p.y)) };
  };
  const heard = new Set<() => void>();
  const zoomTo = (z: number) => {
    const before = base() * zoom();
    const after = base() * z;
    const p = at();
    // The point at the frame's centre stays where it is.
    setAt(clamp({ x: fw / 2 - ((fw / 2 - p.x) * after) / before, y: fh / 2 - ((fh / 2 - p.y) * after) / before }, after));
    setZoom(z);
    for (const l of heard) l();
  };
  const loaded = () => {
    const s = { w: img.naturalWidth || fw, h: img.naturalHeight || fh };
    setSize(s);
    const k = Math.max(fw / s.w, fh / s.h);
    setAt({ x: (fw - s.w * k) / 2, y: (fh - s.h * k) / 2 });
  };
  onMount(() => {
    onCleanup(slider({ track, thumb, min: 1, max: MAX_ZOOM, step: 0.01, text: (n) => `${String(Math.round(n * 100))}%`, value: { get: zoom, set: zoomTo, watch: (l) => { heard.add(l); return () => { heard.delete(l); }; } } }));
  });
  const drag = (e: PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const from = { x: e.clientX, y: e.clientY, at: at() };
    const box = e.currentTarget as HTMLElement;
    box.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent) => { setAt(clamp({ x: from.at.x + m.clientX - from.x, y: from.at.y + m.clientY - from.y }, base() * zoom())); };
    const up = () => {
      box.removeEventListener("pointermove", move);
      box.removeEventListener("pointerup", up);
    };
    box.addEventListener("pointermove", move);
    box.addEventListener("pointerup", up);
  };
  const apply = () => {
    const s = size();
    const k = base() * zoom();
    const ow = wide ? OUT.wide : OUT.square;
    const oh = Math.round(ow / props.aspect);
    const canvas = document.createElement("canvas");
    canvas.width = ow;
    canvas.height = oh;
    const g = canvas.getContext("2d");
    if (s === null || g === null) {
      props.done(props.file);
      return;
    }
    const p = at();
    g.drawImage(img, -p.x / k, -p.y / k, fw / k, fh / k, 0, 0, ow, oh);
    canvas.toBlob((blob) => { props.done(blob ?? props.file); }, "image/webp", 0.9);
  };
  const step = (by: number) => {
    zoomTo(Math.min(MAX_ZOOM, Math.max(1, Number((zoom() + by).toFixed(2)))));
  };
  return (
    <Modal label="Edit media" class="crop-dialog" onClose={() => { props.done(null); }}>
      <div class="crop-bar">
        <button type="button" class="close" aria-label="Back" onClick={() => { props.done(null); }}>
          {props.icon("back")}
        </button>
        <h2>Edit media</h2>
        <button type="button" class="primary crop-apply" disabled={size() === null} onClick={apply}>
          Apply
        </button>
      </div>
      <div class="crop-stage">
        <div class="crop-frame" data-round={props.round ? "" : undefined} style={{ "inline-size": `${String(fw)}px`, "block-size": `${String(fh)}px` }} onPointerDown={drag}>
          <img
            ref={img}
            class="crop-image"
            src={url}
            alt=""
            draggable={false}
            onLoad={loaded}
            onError={() => { props.failed("That picture couldn't be opened. Try another file."); }}
            style={{ transform: `translate(${String(at().x)}px, ${String(at().y)}px) scale(${String(base() * zoom())})` }}
          />
        </div>
      </div>
      <div class="crop-zoom">
        <button type="button" class="crop-zoom-out" aria-label="Zoom out" onClick={() => { step(-0.25); }}>
          −
        </button>
        <div ref={track} class="crop-track">
          <span ref={thumb} class="crop-thumb" aria-label="Zoom" />
        </div>
        <button type="button" class="crop-zoom-in" aria-label="Zoom in" onClick={() => { step(0.25); }}>
          +
        </button>
      </div>
    </Modal>
  );
}
