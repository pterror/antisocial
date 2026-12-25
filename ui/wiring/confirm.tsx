import { createAsker } from "../../public/confirm.tsx";
import { module, none, shared } from "../compose.tsx";
import { confirm } from "../modules/confirm.tsx";
import "../parts/ask.ts";

const asker = shared(() => createAsker());

export default module({
  decode: none,
  about: { label: "Confirmation", description: "Asks before an action goes ahead, for the actions here that ask.", places: "layout", fields: {} },
  lends: { ask: (_o, app, of) => asker(app, of).ask },
  make: (_o, app, of) => confirm({ dialog: asker(app, of).Dialog }),
});
