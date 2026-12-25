import { choice, choiceOptions } from "../../public/space/modules/choice.tsx";
import { module } from "../compose.tsx";

export default module({
  decode: choiceOptions.decode,
  about: { label: "Choice", description: "One of a few values of a setting the viewer keeps, which stylesheets follow.", places: "layout", fields: choiceOptions.fields },
  make: (o, app) => choice(o, { setting: app.setting(o.setting), icon: app.icon }),
});
