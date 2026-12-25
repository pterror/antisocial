/** Making things of files, to go with something said. */
import { declare, mediaArgs } from "../../client/files.ts";
import { newKey } from "../../client/index.ts";
import type { UploadNeeds } from "../attach.tsx";
import type { App } from "../compose.tsx";

export const makeMedia = (app: App): UploadNeeds["make"] => async ({ file, about, alt }) => {
  try {
    const { hash, send } = await declare(file, (path, init) => fetch(path, init));
    const thing = newKey();
    const { width, height, duration } = about;
    const made = await app.act("add_media", mediaArgs(hash, thing, { ...(width === undefined ? {} : { width }), ...(height === undefined ? {} : { height }), ...(duration === undefined ? {} : { seconds: duration }) }));
    if (!made.ok) return made;
    if (file.name !== "") void app.act("rename", { thing, name: file.name });
    if (alt.trim() !== "") void app.act("change", { thing, text: alt.trim() });
    return { ok: true, thing, send };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : "The file couldn't be sent." };
  }
};
