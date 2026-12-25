/** Cropping a picture to the shape it's shown in, before it's sent. */
import { createSignal, onCleanup, onMount, type JSX } from "solid-js";
import { slider } from "../style/controls/slider.ts";
import { Modal } from "./surface.tsx";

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
export function Crop(props: { file: File; aspect: number; round: boolean; icon: (meaning: string, label?: string) => JSX.Element; done: (blob: Blob | null) => void; failed: (reason: string) => void }) {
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
