/**
 * What a chosen file is, measured in this browser before it's sent: an image's or a video's size in
 * pixels, a video's or a sound's length, and a frame of a video to stand for it until it plays. Made
 * here, not at the node's edge: the node never decodes media.
 */

export interface Probed {
  width?: number;
  height?: number;
  /** In seconds. */
  duration?: number;
  /** A frame of a video, as a JPEG. */
  poster?: Blob;
}

/** How long a file may take to say what it is before it goes without. */
const PATIENCE = 5000;

/** Where in a video its frame is taken from, in seconds, at most. */
const FRAME_AT = 0.5;

/** The longest side of a video's frame, in pixels. */
const POSTER_SIDE = 1080;

export async function probe(file: Blob): Promise<Probed> {
  const url = URL.createObjectURL(file);
  try {
    if (file.type.startsWith("image/")) return await within(image(url));
    if (file.type.startsWith("video/")) return await within(video(url));
    if (file.type.startsWith("audio/")) return await within(sound(url));
    return {};
  } catch {
    return {};
  } finally {
    URL.revokeObjectURL(url);
  }
}

const within = <T,>(p: Promise<T>): Promise<T> => Promise.race([p, new Promise<never>((_, no) => setTimeout(() => { no(new Error("took too long")); }, PATIENCE))]);

async function image(url: string): Promise<Probed> {
  const img = new Image();
  img.src = url;
  await img.decode();
  return img.naturalWidth > 0 ? { width: img.naturalWidth, height: img.naturalHeight } : {};
}

const once = (el: HTMLMediaElement, event: string) =>
  new Promise<void>((yes, no) => {
    el.addEventListener(event, () => { yes(); }, { once: true });
    el.addEventListener("error", () => { no(new Error("can't be read")); }, { once: true });
  });

/**
 * A media element's length. A file a browser recorded (MediaRecorder's WebM) says it's infinitely
 * long until it's read to its end, which seeking far past it does.
 */
async function lengthOf(el: HTMLMediaElement): Promise<number | undefined> {
  if (Number.isFinite(el.duration)) return el.duration;
  const known = once(el, "durationchange");
  el.currentTime = Number.MAX_SAFE_INTEGER;
  await known;
  const d = el.duration;
  el.currentTime = 0;
  return Number.isFinite(d) ? d : undefined;
}

async function video(url: string): Promise<Probed> {
  const v = document.createElement("video");
  v.muted = true;
  v.preload = "auto";
  v.playsInline = true;
  const meta = once(v, "loadedmetadata");
  v.src = url;
  await meta;
  const duration = await lengthOf(v);
  const out: Probed = { width: v.videoWidth, height: v.videoHeight, ...(duration === undefined ? {} : { duration }) };
  const seeked = once(v, "seeked");
  v.currentTime = Math.min(FRAME_AT, (duration ?? 0) / 2);
  await seeked;
  const scale = Math.min(1, POSTER_SIDE / Math.max(v.videoWidth, v.videoHeight, 1));
  const c = document.createElement("canvas");
  c.width = Math.round(v.videoWidth * scale);
  c.height = Math.round(v.videoHeight * scale);
  c.getContext("2d")?.drawImage(v, 0, 0, c.width, c.height);
  const poster = await new Promise<Blob | null>((yes) => { c.toBlob(yes, "image/jpeg", 0.82); });
  return poster === null ? out : { ...out, poster };
}

async function sound(url: string): Promise<Probed> {
  const a = document.createElement("audio");
  a.preload = "auto";
  const meta = once(a, "loadedmetadata");
  a.src = url;
  await meta;
  const duration = await lengthOf(a);
  return duration === undefined ? {} : { duration };
}
