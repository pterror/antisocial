import { createResource } from "solid-js";
import { placeLine, type Key } from "../../client/index.ts";
import { module } from "../compose.tsx";
import { refers } from "../item.ts";
import { createThing, createTimeline, createView } from "../live.ts";
import { embeds, embedsOptions, type Side } from "../modules/embeds.tsx";
import { chainOf } from "../parts/chain.ts";
import { FIRST } from "../parts/feeds.ts";
import { createMay } from "../parts/may.ts";
import { addressOf } from "../parts/sites.ts";

/**
 * How an item points at what's shown inside it. Things with rules of their own can go `with` what's
 * said, but nobody who reads it is told of them then.
 */
const EMBED = "embed";
/** Noughts and crosses, as its maker has it (`db/examples/board.sql`), on a server where somebody made that. */
const [GAME, MOVE] = ["board.game", "board.move"];

export default module({
  decode: embedsOptions.decode,
  about: { label: "Embeds", description: "Things shown inside an item, by their own rules: a game, a list, another space.", places: "item", fields: embedsOptions.fields },
  make: (o, app) => embeds(o, {
    inside: (row) => refers(row.item, EMBED),
    thing: (id) => {
      const { thing, live } = createThing(app.client, () => id);
      return () => thing() ?? (live.refused() !== null || live.current() ? undefined : null);
    },
    mayPlay: (id) => { const may = createMay(app, () => id, ["react"]); return () => may("react"); },
    mayAdd: (id) => { const may = createMay(app, () => id, ["add"]); return () => may("add"); },
    game: (row) => {
      const is = () => row.item?.is?.[GAME];
      const moves = createView<{ n: number; cell: number }>(app.client, () => (is() === undefined ? null : { view: "facts", args: { thing: row.thing, fact: MOVE } }));
      const who = (side: Side): Key | null => { const p = is()?.[side]; return typeof p === "string" ? p : null; };
      return () => {
        const g = is();
        if (g === undefined) return null;
        return { x: who("x"), o: who("o"), winner: g.winner === "x" || g.winner === "o" || g.winner === "nobody" ? g.winner : null, moves: moves.rows().toSorted((a, b) => a.n - b.n).map((m) => m.cell) };
      };
    },
    sit: (game, side) => app.act("board.sit", { game, side }),
    play: (game, cell) => app.act("board.play", { game, cell }),
    entries: (list) => { const all = createTimeline(app.client, () => placeLine(list), FIRST); return () => all.rows().toReversed(); },
    add: (place, name) => app.act("say", { place, name }),
    address: (id) => { const [at] = createResource(() => chainOf(app.client, id).then(addressOf)); return () => at() ?? null; },
    me: app.me,
  }),
});
