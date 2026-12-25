import { module } from "../compose.tsx";
import { provenance, provenanceOptions } from "../modules/provenance.tsx";
import { linkInPlace } from "../parts/where.ts";

export default module({
  decode: provenanceOptions.decode,
  about: { label: "Forwarded from", description: "Where a forwarded copy came from, as far as the reader may know.", places: "item", fields: provenanceOptions.fields },
  make: (o, app, of) => {
    const linkTo = linkInPlace(app, of);
    return provenance(o, {
      goTo: (item) => {
        if (app.reveal(item)) return;
        void linkTo(item).then((url) => { if (url !== null) app.go(url); });
      },
      icon: app.icon,
    });
  },
});
