import type { Row } from "../../client/index.ts";
import { module } from "../compose.tsx";
import { parts } from "../item.ts";
import { createOne } from "../live.ts";
import { threadSummary, threadSummaryOptions } from "../modules/thread-summary.tsx";
import { whoIn } from "../parts/names.ts";
import { createInside, threadOf } from "../parts/threads.ts";
import { pictureOf } from "../people.ts";

const isPicture = (r: Row): boolean => { const type = r.item?.is?.media?.type; return typeof type === "string" && type.startsWith("image/"); };

export default module({
  decode: threadSummaryOptions.decode,
  about: { label: "Thread", description: "A thread under the message it was started from, or itself where it's listed: its name, how many messages, the latest or the first.", places: "item", fields: threadSummaryOptions.fields },
  make: (o, app, of) => threadSummary(o, {
    thread: threadOf(app, of),
    open: app.panel.set,
    inside: (thread) => createInside(app.client, thread),
    first: (thread) => createOne<Row>(app.client, () => ({ view: "from", args: { place: thread(), from: 0, count: 1 } })),
    nameOf: (person) => whoIn(app)(person).name,
    picture: (message) => pictureOf(parts(message.item).find(isPicture)?.thing),
    icon: app.icon,
  }),
});
