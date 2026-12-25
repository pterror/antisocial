import { module } from "../compose.tsx";
import { siteMark, siteMarkOptions } from "../modules/site-mark.tsx";

export default module({
  decode: siteMarkOptions.decode,
  about: { label: "Site's mark", description: "The site by its mark and name, leading home.", places: "layout", fields: siteMarkOptions.fields },
  make: (o, app) => siteMark(o, { home: () => app.links.named("home"), logo: (size) => app.logo(size) }),
});
