import { module } from "../compose.tsx";
import { skipLink, skipLinkOptions } from "../../public/space/modules/skip-link.tsx";

export default module({
  decode: skipLinkOptions.decode,
  about: { label: "Skip link", description: "A button, out of sight until it has focus, that moves focus to a region of the layout, as a site's \"Skip to main content\".", places: "layout", fields: skipLinkOptions.fields },
  make: (o) => skipLink(o),
});
