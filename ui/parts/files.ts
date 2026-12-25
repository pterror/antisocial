/** Making things of files, to go with something said. */
import { declare, mediaArgs } from "../../client/files.ts";
import { newKey } from "../../client/index.ts";
import type { UploadNeeds } from "../attach.tsx";
import type { App } from "../compose.tsx";

export const makeMedia = (app: App): UploadNeeds["make"] => async ({ file, about, alt }) => {
  try {
    const { hash, send } = await declare(file, (path, init) => fetch(path, init));
    const thing = newKey();
    const { duration, ...rest } = about;
    const made = await app.act("add_media", mediaArgs(hash, thing, {
      ...rest,
      ...(duration === undefined ? {} : { seconds: duration }),
      ...(file.name === "" ? {} : { name: file.name }),
      ...(alt.trim() === "" ? {} : { alt: alt.trim() }),
    }));
    if (!made.ok) return made;
    return { ok: true, thing, send };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : "The file couldn't be sent." };
  }
};
