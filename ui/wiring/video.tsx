import { reduced } from "../../public/motion/motion.ts";
import { module } from "../compose.tsx";
import { video, videoOptions } from "../modules/video.tsx";

export default module({
  decode: videoOptions.decode,
  about: { label: "Video", description: "How a video sent with an item plays where it's drawn.", places: "item", fields: videoOptions.fields },
  lends: { player: (o, app) => video(o, { still: reduced, icon: app.icon }).player },
  make: () => ({}),
});
