import { module } from "../compose.tsx";
import { toggle, toggleOptions } from "../../public/space/modules/toggle.tsx";

export default module({
  decode: toggleOptions.decode,
  about: { label: "Show/hide button", description: "A button that shows or hides a region with the same toggle, remembered per person.", places: "layout", fields: toggleOptions.fields },
  make: (o, app) => toggle(o, { setting: app.setting(o.setting), icon: app.icon }),
});
