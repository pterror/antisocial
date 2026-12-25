import { module, none } from "../compose.tsx";
import { heading } from "../modules/heading.tsx";

export default module({
  decode: none,
  about: { label: "Heading", description: "An item's own title, leading to it.", places: "item", fields: {} },
  make: (_o, app) => heading({ focus: () => app.focus, linkTo: (id) => app.links.focus(id) }),
});
