import type { Key } from "../../client/index.ts";
import { mediaPath } from "../../client/files.ts";
import type { CustomEmoji } from "../../public/emoji/emoji.ts";
import { module, shared } from "../compose.tsx";
import { createView } from "../live.ts";
import { emoji, emojiOptions, emojiSettings, emojiSuggest } from "../modules/emoji.tsx";
import { mayHere } from "../parts/may.ts";
import { whoIn } from "../parts/names.ts";
import { sendPicture } from "../parts/pictures.ts";
import "../parts/sections.ts";

/** The space's own emoji. */
const emojiHere = shared((app) => {
  const view = createView<{ emoji: Key; name: string; actor: Key; actor_name: string }>(app.client, () => (app.space.item?.is?.community === undefined ? null : { view: "emojis", args: { places: [app.space.thing] } }));
  return (): readonly CustomEmoji[] => view.rows().map((e) => ({ id: e.emoji, name: e.name, src: mediaPath(e.emoji), by: { id: e.actor, name: e.actor_name } }));
});

export default module({
  decode: emojiOptions.decode,
  about: { label: "Emoji", description: "The space's own emoji: drawn in the words, offered while writing, and managed from the space's settings.", places: "layout", fields: emojiOptions.fields },
  lends: {
    customEmoji: (_o, app, of) => emojiHere(app, of),
    suggest: (_o, app, of) => [emojiSuggest(emojiHere(app, of))],
    spaceSection: (o, app, of) => {
      const may = mayHere(app, of);
      const draw = emojiSettings(o, {
        custom: emojiHere(app, of),
        add: async (name, picture) => {
          const sent = await sendPicture(app)(picture, () => undefined);
          return sent.ok ? app.act("add_emoji", { place: app.space.thing, name, picture: sent.thing }) : sent;
        },
        rename: (id, name) => app.act("rename_emoji", { emoji: id, name }),
        remove: (id) => app.act("remove", { thing: id }),
        who: whoIn(app),
        icon: app.icon,
      });
      return () => (may("edit") ? { label: o.title, draw } : null);
    },
  },
  make: (_o, app, of) => emoji({ custom: emojiHere(app, of) }),
});
