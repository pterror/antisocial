import { mediaPath } from "../../client/files.ts";
import { module } from "../compose.tsx";
import { attachments, attachmentsOptions, type Player, type Slides } from "../modules/attachments.tsx";

declare module "../compose.tsx" {
  interface Loans {
    /** Draws the files of a kind its own way: a video's player, a voice message's. */
    player: Player;
    /** Places an item's pictures and videos: a carousel. */
    slides: Slides;
  }
}

export default module({
  decode: attachmentsOptions.decode,
  about: { label: "Attachments", description: "The files sent with an item: images, video and sounds in place, others to download.", places: "item", fields: attachmentsOptions.fields },
  make: (o, app, of) => attachments(o, { src: mediaPath, players: of.lent("player", app), slides: of.lent("slides", app)[0] ?? null, icon: app.icon }),
});
