import { record } from "../../public/space/record.ts";
import { module } from "../compose.tsx";
import { voiceOptions, voicePart, voicePlayer } from "../modules/voice.tsx";

export default module({
  decode: voiceOptions.decode,
  about: { label: "Voice messages", description: "Recording a voice message in the composer, and how one plays.", places: "item", fields: voiceOptions.fields },
  lends: {
    composerPart: (o, app) => () => voicePart(o, { record, icon: app.icon }),
    player: (o, app) => voicePlayer(o, { icon: app.icon }),
  },
  make: () => ({}),
});
