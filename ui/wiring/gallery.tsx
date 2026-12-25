import { module } from "../compose.tsx";
import { gallery, galleryOptions, type Tiles } from "../modules/gallery.tsx";
import { createTagged, photosShown, stillOf, visualsOf } from "../parts/photos.ts";

export default module({
  decode: galleryOptions.decode,
  about: { label: "Gallery", description: "The posts with pictures on the page shown, as a grid of them.", places: "layout", fields: galleryOptions.fields },
  lends: {
    counted: (_o, app, of) => { const all = photosShown(app, of); return () => (all.ready() ? { n: all.ids().length, more: !all.whole() } : null); },
  },
  make: (o, app, of) => {
    const all = photosShown(app, of);
    const open = of.lent("openAmong", app)[0];
    return gallery(o, {
      closed: () => all.refused() !== null,
      all,
      tagged: (): Tiles => {
        const found = createTagged(app, () => app.shown?.thing ?? null);
        return { ...found, whole: () => true, through: () => 0, older: () => undefined };
      },
      tiled: (row) => { const files = visualsOf(row); return { src: stillOf(files[0]), type: files[0]?.type ?? null, count: files.length }; },
      tab: app.tab.get,
      open: (id, among) => { if (open === undefined) app.go(app.links.focus(id)); else open(id, among); },
      icon: app.icon,
    });
  },
});
