/** Quipline's part of the demo world: posts, replies, a repost, a quote, a poll, a list, and Wren's own look. */
import type { Key } from "../../../client/index.ts";
import { DAY, HOUR, type Demoing } from "../../demoing.ts";

/** Wren styles her own page; everyone who visits it sees it that way. */
const WREN_STYLE = `:host {
  --bg: #0e1a2b;
  --surface: #13233a;
  --surface-2: #1b2f4d;
  --text: #f3ead2;
  --text-quiet: #a9b4c6;
  --accent: #ffc94a;
  --accent-text: #1a1406;
  --line: #2a4366;
  --font: "Georgia", serif;
  --radius: 2px;
}

.profile-banner {
  block-size: 160px;
  background: radial-gradient(circle at 78% 40%, #ffe9a6 0 6%, #ffc94a33 7% 30%, transparent 31%), linear-gradient(#0b1424, #1b2f4d);
}

.profile-name {
  font-style: italic;
  letter-spacing: 0.04em;
  color: var(--accent);
}

.item {
  border-inline-start: 3px solid var(--accent);
}
`;

export default async function quipline({ people: { priya, wren, tomek, dae }, act, make, say }: Demoing): Promise<Record<string, Key>> {
  await act(wren, "set_sheet", { place: wren.key, css: WREN_STYLE });

  // Oldest first, since a timeline is in the order things came.
  const quiet = await say(priya, priya.key, 3 * DAY, "deleted my last social media app today. it's very quiet in here. anyway i'm building us our own");
  const reply = (p: typeof priya, to: Key, minutesAgo: number, text: string) => say(p, to, minutesAgo, text, { reply_to: to });
  await reply(tomek, quiet, 3 * DAY - 20, "i'd join that. if it has a frog emoji");
  await reply(dae, quiet, 3 * DAY - 45, "can it have a forum. for frogs. asking for tomek");
  const frogs = await say(tomek, tomek.key, 2 * DAY + 5 * HOUR, "new pond found behind the retail park. ELEVEN frogs. personal best. photos tmrw");
  await reply(priya, frogs, 2 * DAY + 4 * HOUR, "ELEVEN??");
  const heron = await say(dae, dae.key, 2 * DAY, "day 317. tried to draw a heron. it's a leaf now. we move");
  const trick = await say(priya, priya.key, DAY + 3 * HOUR, "the whole trick is that chat, posts, pages, games are all the same thing underneath. things in places. that's it");
  await act(tomek, "put", { thing: trick, place: tomek.key, shares: false });
  await say(dae, dae.key, DAY + HOUR, "this is genuinely the whole idea and it's so good", { quotes: trick });
  const lamp = await say(wren, wren.key, 20 * HOUR, "lamp went out at 3am again. fixed it with a hairpin and a strongly worded prayer");
  for (const [p, thing] of [[tomek, quiet], [dae, quiet], [priya, frogs], [dae, frogs], [priya, heron], [tomek, heron], [tomek, lamp], [dae, lamp]] as const) await act(p, "like", { thing });

  const tomorrow = await make(dae, "open_poll", { place: dae.key, question: "what do i draw tomorrow. results are binding", options: ["a heron (for real)", "a frog", "tomek"], ends: new Date(Date.now() + 18 * 60 * 60_000).toISOString() });
  for (const [p, at] of [[tomek, 1], [priya, 0]] as const) {
    const r = await p.client.once("poll", { poll: tomorrow });
    const answer = r.ok ? r.rows[at]?.answer : undefined;
    if (typeof answer === "string") await act(p, "choose", { poll: tomorrow, answers: [answer] });
  }

  const pondList = await make(priya, "create_list", { name: "pond people", about: "frogs, herons and the people who count them", open: true, style: "people" });
  for (const p of [tomek, dae]) await act(priya, "put", { thing: p.key, place: pondList, shares: false });
  return { quiet, frogs, heron, trick, lamp, tomorrow, pondList };
}
