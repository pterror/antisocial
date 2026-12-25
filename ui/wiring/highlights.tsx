import { module } from "../compose.tsx";
import type { Live } from "../live.ts";
import type { Row } from "../../client/index.ts";
import { highlights, highlightsOptions } from "../modules/highlights.tsx";
import { isPerson } from "../parts/chain.ts";
import { whoIn } from "../parts/names.ts";
import { createArchive, createHighlights, highlighted, makeHighlight, pictureOfStory, replyToStory } from "../parts/stories.ts";
import { storyViewerCommands } from "../story-viewer.tsx";

const rowsOf = (live: Live<Row>) => () => (live.ready() ? live.rows() : null);

export default module({
  decode: highlightsOptions.decode,
  about: { label: "Highlights", description: "Stories the person whose page is shown keeps showing, in sets.", places: "layout", fields: highlightsOptions.fields },
  commands: storyViewerCommands,
  make: (o, app, of) => {
    const person = () => (isPerson(app.space.item) ? app.space.thing : null);
    const list = createHighlights(app, person);
    return highlights(o, {
      person: () => { const p = person(); return p === null ? null : { who: whoIn(app)(p), mine: p === app.me }; },
      list: () => list().map((l) => ({ id: l.list, name: l.name })),
      storiesIn: (id) => rowsOf(highlighted(app, id)),
      own: () => rowsOf(createArchive(app, of)),
      make: makeHighlight(app),
      reply: replyToStory(app),
      picture: pictureOfStory,
      provide: app.provide,
      icon: app.icon,
    });
  },
});
