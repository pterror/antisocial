import { reduced } from "../../public/motion/motion.ts";
import { module } from "../compose.tsx";
import { carousel, carouselOptions } from "../modules/carousel.tsx";

export default module({
  decode: carouselOptions.decode,
  about: { label: "Carousel", description: "An item's pictures and videos one at a time, stepped or swiped through.", places: "item", fields: carouselOptions.fields },
  lends: { slides: (o, app) => carousel(o, { still: reduced, icon: app.icon }).arrange },
  make: () => ({}),
});
