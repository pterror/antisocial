/** What the viewer follows, as one timeline: for a feed of it, and for whoever reads what's lately in it. */
import { NOBODY, type Row } from "../../client/index.ts";
import { shared } from "../compose.tsx";
import { createView, type Live } from "../live.ts";

/** How many a feed asks for at first: a screen or two. Whoever asks for as many shares the view. */
export const FIRST = 50;

/** The newest of it, only as far as a feed's first screens: what it costs to look at beside a feed is nothing. */
export const latelyFollowed = shared((app): Live<Row> => createView(app.client, () => (app.me === NOBODY ? null : { view: "feed", args: { count: FIRST } })));
