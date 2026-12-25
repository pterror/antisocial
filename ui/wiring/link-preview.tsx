import { module } from "../compose.tsx";
import { linkPreview, linkPreviewOptions } from "../modules/link-preview.tsx";
import { previewOf } from "../parts/previews.ts";

export default module({
  decode: linkPreviewOptions.decode,
  about: { label: "Link previews", description: "Cards for the pages an item links to: title, description and picture.", places: "item", fields: linkPreviewOptions.fields },
  make: (o, app) => linkPreview(o, { preview: previewOf(app) }),
});
