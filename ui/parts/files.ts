/** Making things of files, to go with something said. */
import { declare, mediaArgs } from "../../client/files.ts";
import { newKey, type Key } from "../../client/index.ts";
import type { Declared, UploadNeeds } from "../attach.tsx";
import type { App } from "../compose.tsx";

export const makeMedia = (app: App): UploadNeeds["make"] => async (d) => {
  try {
    const poster = d.poster === undefined ? null : await make(app, { file: new File([d.poster], "", { type: d.poster.type }), about: {}, alt: "" });
    // A video goes without its frame rather than not at all.
    const made = await make(app, d, poster?.ok === true ? poster.thing : undefined);
    if (!made.ok || poster?.ok !== true) return made;
    return { ...made, send: async (progress) => { await Promise.all([poster.send(() => undefined).catch(() => undefined), made.send(progress)]); } };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : "The file couldn't be sent." };
  }
};

async function make(app: App, { file, about, alt }: Declared, poster?: Key): ReturnType<UploadNeeds["make"]> {
  const { hash, send } = await declare(file, (path, init) => fetch(path, init));
  const thing = newKey();
  const { duration, ...rest } = about;
  const made = await app.act("add_media", mediaArgs(hash, thing, {
    ...rest,
    ...(duration === undefined ? {} : { seconds: duration }),
    ...(file.name === "" ? {} : { name: file.name }),
    ...(alt.trim() === "" ? {} : { alt: alt.trim() }),
    ...(poster === undefined ? {} : { poster }),
  }));
  return made.ok ? { ok: true, thing, send } : made;
}
