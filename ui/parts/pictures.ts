/** Sending a picture, and making it somebody's or something's. */
import type { Key } from "../../client/index.ts";
import type { Answered } from "../../public/failure.tsx";
import { probe } from "../../public/space/probe.ts";
import type { App } from "../compose.tsx";
import { makeMedia } from "./files.ts";

/** Told how many bytes have gone, of how many. */
export type Progress = (sent: number, total: number) => void;

/** Sends a picture whole, so it's never shown before it's there; the thing made of it. */
export const sendPicture = (app: App) => async (picture: Blob, progress: Progress): Promise<{ ok: true; thing: Key } | { ok: false; reason: string }> => {
  const file = picture instanceof File ? picture : new File([picture], "", { type: picture.type });
  const { width, height } = await probe(file);
  const made = await makeMedia(app)({ file, about: { ...(width === undefined ? {} : { width }), ...(height === undefined ? {} : { height }) }, alt: "" });
  if (!made.ok) return made;
  try {
    await made.send(progress);
    return { ok: true, thing: made.thing };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : "The picture couldn't be sent." };
  }
};

/** Changing what a person or a place is pictured with, for a use: `avatar`, `banner`, `icon`. */
export const pictureFor = (app: App, thing: () => Key, use: string): { save: (picture: Blob, progress: Progress) => Promise<Answered>; remove: () => Promise<Answered> } => ({
  save: async (picture, progress) => {
    const sent = await sendPicture(app)(picture, progress);
    return sent.ok ? app.act("set_picture", { thing: thing(), use, picture: sent.thing }) : sent;
  },
  remove: () => app.act("set_picture", { thing: thing(), use, picture: null }),
});
