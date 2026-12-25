import type { Key } from "../../client/index.ts";
import { module } from "../compose.tsx";
import { createView } from "../live.ts";
import { poll, pollOptions, pollPart } from "../modules/poll.tsx";
import { whoIn } from "../parts/names.ts";

export default module({
  decode: pollOptions.decode,
  about: { label: "Poll", description: "Answers people choose among until a time, and making one in the composer.", places: "item", fields: pollOptions.fields },
  lends: {
    composerPart: (o, app) => () => pollPart(o, { make: (place, made, more) => app.act("open_poll", { place, ...more, ...made }), icon: app.icon }),
  },
  make: (o, app) => poll(o, {
    voters: (answer) => {
      const view = createView<{ person: Key }>(app.client, () => ({ view: "who", args: { thing: answer, fact: "chose" } }));
      return () => view.rows().map((r) => whoIn(app)(r.person));
    },
    choose: (thing, answers) => app.act("choose", { poll: thing, answers: [...answers] }),
    end: (thing) => app.act("end_poll", { poll: thing }),
    me: app.me,
    icon: app.icon,
  }),
});
