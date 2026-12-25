/** Threadhouse's part of the demo world: a community with flair of its own, its posts, and what's said under them. */
import { newKey, type Key } from "../../../client/index.ts";
import { ART } from "../../../src/artwork.ts";
import { mapEntries } from "../../../src/composition.ts";
import { DAY, HOUR, type Demoing, type Person } from "../../demoing.ts";
import { named, partsOf } from "../../layout.ts";
import { FORUM } from "./presets.ts";

export default async function threadhouse({ people: { priya, tomek, dae }, act, make, say, pictured }: Demoing): Promise<Record<string, Key>> {
  const frogposting = await make(priya, "create_community", { name: "frogposting", about: "for people who like frogs a normal amount. no frog slander", channels: [] });
  for (const ranking of ["hot", "top"]) await act(priya, "rank_by", { place: frogposting, ranking });
  for (const p of [tomek, dae]) {
    const code = await act(priya, "make_invite", { place: frogposting, code: newKey(), uses: 1 });
    await act(p, "use_invite", { code: code.answer });
  }
  // Upvotes only.
  const upOnly = mapEntries(named(FORUM), (e) => (e.module === "reactions" ? { ...e, options: { ...e.options, values: ["1"] } } : e));
  await act(priya, "set_layout", { place: frogposting, layout: FORUM.preset, parts: partsOf(upOnly) });
  await pictured(priya, frogposting, "icon", ART.frogpostingIcon, 256, 256);
  await pictured(priya, frogposting, "banner", ART.frogpostingBanner, 1500, 500);
  // Post flair the community offers, some in colors, and a member's own flair there.
  const flair = (name: string, background: string | null = null, color: string | null = null) => make(priya, "add_label", { place: frogposting, name, ...(background === null ? {} : { background, color }) });
  const discussion = await flair("discussion", "#1971c2", "#ffffff");
  const art = await flair("art", "#ffe066", "#1a1a1a");
  const psa = await flair("PSA");
  await act(priya, "set_detail_here", { place: frogposting, label: "flair", value: "tree frog enthusiast" });

  const post = async (p: Person, minutesAgo: number, name: string, text: string, label: Key) => {
    const thing = await say(p, frogposting, minutesAgo, text, { name });
    await act(p, "label_it", { thing, labels: [label] });
    return thing;
  };
  // Oldest first, since they're in the order they came.
  const etiquette = await post(priya, 3 * DAY, "PSA: pond etiquette", "don't move the frogs. they live there. thank you", psa);
  const best = await post(tomek, 2 * DAY, "best frog. go.", "genuinely asking. i have opinions but i want yours first", discussion);
  const drawings = await post(dae, 9 * HOUR, "frog drawing thread 🖍️", "post your frog drawings. any skill level. mine are bad", art);
  const comment = (p: Person, to: Key, minutesAgo: number, text: string) => say(p, best, minutesAgo, text, { reply_to: to });
  const tree = await comment(priya, best, 2 * DAY - 40, "tree frogs. it isn't close");
  const feet = await comment(dae, tree, 2 * DAY - 35, "the little suction feet!!");
  await comment(tomek, feet, 2 * DAY - 30, "ok fine. tree frogs");
  await comment(dae, best, 2 * DAY - 20, "the ones that look exactly like leaves. camouflage kings");
  for (const [p, thing, value] of [[priya, best, 1], [dae, best, 1], [priya, drawings, 1], [tomek, drawings, 1], [dae, etiquette, -1], [tomek, tree, 1], [dae, tree, 1]] as const) await act(p, "vote", { thing, value });
  return { frogposting, best, drawings, etiquette };
}
