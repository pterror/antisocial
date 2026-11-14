/**
 * Recording sound from this browser's microphone: MediaRecorder for the bytes, an analyser for how
 * loud it is as it goes. The browser asks the person first; a refusal is said in words.
 */

export interface Recording {
  /** How loud it is now, from 0 to 1. */
  level: () => number;
  /** Ends it, giving what was recorded. */
  stop: () => Promise<Blob>;
  /** Ends it, keeping nothing. */
  cancel: () => void;
}

/** Opus first, as voice messages are sent: in Ogg where the browser records it, else in WebM. */
const TYPES = ["audio/ogg;codecs=opus", "audio/webm;codecs=opus", "audio/webm", "audio/mp4"];

export async function record(): Promise<Recording | string> {
  if (typeof navigator.mediaDevices === "undefined" || typeof MediaRecorder === "undefined") return "This browser can't record sound.";
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (e) {
    return e instanceof DOMException && e.name === "NotAllowedError" ? "The microphone wasn't allowed. Allow it in the browser's site settings to record." : e instanceof DOMException && e.name === "NotFoundError" ? "There's no microphone to record from." : "The microphone couldn't be used.";
  }
  const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
  const recorder = new MediaRecorder(stream, mimeType === undefined ? {} : { mimeType });
  const chunks: Blob[] = [];
  recorder.addEventListener("dataavailable", (e) => { if (e.data.size > 0) chunks.push(e.data); });
  const context = new AudioContext();
  void context.resume();
  const analyser = context.createAnalyser();
  analyser.fftSize = 512;
  context.createMediaStreamSource(stream).connect(analyser);
  const samples = new Uint8Array(analyser.fftSize);
  const end = () => {
    for (const t of stream.getTracks()) t.stop();
    void context.close();
  };
  recorder.start(250);
  return {
    level: () => {
      analyser.getByteTimeDomainData(samples);
      let peak = 0;
      for (const s of samples) peak = Math.max(peak, Math.abs(s - 128) / 128);
      return peak;
    },
    stop: () =>
      new Promise((yes) => {
        recorder.addEventListener("stop", () => {
          end();
          const type = recorder.mimeType === "" ? (mimeType ?? "audio/webm") : recorder.mimeType;
          yes(new Blob(chunks, { type: type.split(";")[0] }));
        }, { once: true });
        recorder.stop();
      }),
    cancel: () => {
      if (recorder.state !== "inactive") recorder.stop();
      end();
    },
  };
}
