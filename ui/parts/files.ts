/** Making things of files, to go with something said. */
import { mediaArgs } from "../../client/files.ts";
import { newKey, type Key } from "../../client/index.ts";
import type { Declared } from "../attach.tsx";
import type { App } from "../compose.tsx";
import type { Together } from "./sending.ts";

/** Takes files in and has things made of them, in their order; the things' keys. What they go with may be done at once. */
export async function makeMedia(app: App, by: Together, files: readonly Declared[]): Promise<Key[]> {
  const held = await Promise.all(files.map(async (d) => ({ d, hash: await app.client.holdFile(d.file), poster: d.poster === undefined ? null : await app.client.holdFile(d.poster) })));
  return held.map(({ d: { file, about, alt }, hash, poster }) => {
    const thing = newKey();
    const frame = poster === null ? null : newKey();
    if (poster !== null && frame !== null) void by.act("add_media", mediaArgs(poster, frame, {}));
    const { duration, ...rest } = about;
    void by.act("add_media", mediaArgs(hash, thing, {
      ...rest,
      ...(duration === undefined ? {} : { seconds: duration }),
      ...(file.name === "" ? {} : { name: file.name }),
      ...(alt.trim() === "" ? {} : { alt: alt.trim() }),
      ...(frame === null ? {} : { poster: frame }),
    }));
    return thing;
  });
}
