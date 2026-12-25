import { module } from "../compose.tsx";
import { labelFilter, labelFilterOptions } from "../modules/label-filter.tsx";
import { labelsOn, labelsShown, narrowed } from "../parts/labels.tsx";

export default module({
  decode: labelFilterOptions.decode,
  about: { label: "Label filter", description: "The labels the shown place offers, as pills that narrow what's listed.", places: "layout", fields: labelFilterOptions.fields },
  lends: {
    arrange: (_o, app, of) => () => {
      const to = narrowed(app, of).get();
      return to.length === 0 ? null : (rows) => rows.filter((r) => labelsOn(r).some((l) => to.includes(l)));
    },
  },
  make: (o, app, of) => labelFilter(o, { offered: labelsShown(app, of).rows, chosen: narrowed(app, of) }),
});
