/** Sending a picture, and making it somebody's or something's. */
import type { Key } from "../../client/index.ts";
import type { Answered } from "../../public/failure.tsx";
import { probe } from "../../public/space/probe.ts";
import type { App } from "../compose.tsx";
import { makeMedia } from "./files.ts";
import { together, type Together } from "./sending.ts";

/** Told how many bytes have gone, of how many. */
export type Progress = (sent: number, total: number) => void;

/**
 * Sends a picture and does with it what `use` does, whose act is to wait for the `whole` of it, so
 * nobody else is shown one that isn't there yet. `what`: what it is, to start a sentence with.
 */
export async function sendPicture(app: App, what: string, picture: Blob, use: (by: Together, thing: Key) => Promise<Answered>, progress: Progress = () => undefined): Promise<Answered> {
  const by = together(app, what);
  const file = picture instanceof File ? picture : new File([picture], "", { type: picture.type });
  let thing: Key | undefined;
  try {
    const { width, height } = await probe(file);
    [thing] = await makeMedia(app, by, [{ file, about: { ...(width === undefined ? {} : { width }), ...(height === undefined ? {} : { height }) }, alt: "" }]);
  } catch {
    return { ok: false, reason: "The picture couldn't be read." };
  }
  if (thing === undefined) return { ok: false, reason: "The picture couldn't be read." };
  const made = thing;
  const stop = app.client.onWaiting(() => {
    const f = app.client.file(made);
    if (f !== undefined) progress(f.sent, f.size);
  });
  try {
    return await by.outcome(use(by, made));
  } finally {
    stop();
  }
}

const CALLED: Readonly<Record<string, string>> = { avatar: "The picture you chose", banner: "The banner you chose", icon: "The icon you chose" };

/** Changing what a person or a place is pictured with, for a use: `avatar`, `banner`, `icon`. */
export const pictureFor = (app: App, thing: () => Key, use: string): { save: (picture: Blob, progress: Progress) => Promise<Answered>; remove: () => Promise<Answered> } => ({
  save: (picture, progress) => sendPicture(app, CALLED[use] ?? "The picture you chose", picture, (by, sent) => by.act("set_picture", { thing: thing(), use, picture: sent }, { whole: [sent] }), progress),
  remove: () => app.act("set_picture", { thing: thing(), use, picture: null }),
});
