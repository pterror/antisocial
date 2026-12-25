/** Roomful's part of the demo world: two servers, a group chat and a conversation. */
import { newKey, type Key } from "../../../client/index.ts";
import { ART } from "../../../src/artwork.ts";
import { voice } from "../../../src/sounds.ts";
import { DAY, HOUR, picture, svgFile, type Demoing, type Person } from "../../demoing.ts";

export default async function roomful({ people: { priya, tomek, dae }, act, make, say, media, pictured, aloud }: Demoing): Promise<Record<string, Key>> {
  // A server with channels, roles, threads, reactions.
  const pond = await make(priya, "create_community", { name: "pond people 🐸", channels: [] });
  for (const p of [tomek, dae]) {
    const code = await act(priya, "make_invite", { place: pond, code: newKey(), uses: 1 });
    await act(p, "use_invite", { code: code.answer });
  }
  await pictured(priya, pond, "icon", ART.pondServerIcon, 256, 256);
  const tomekHere = await media(tomek, svgFile(ART.tomekServerAvatar, "avatar.svg"), { width: 256, height: 256 });
  await act(tomek, "be_known_as", { place: pond, picture: tomekHere });
  // Anyone there may call everyone.
  await act(priya, "allow", { thing: pond, act: "call", stand: "member", who: pond });
  const channel = (name: string, topic: string, rank: string, style = "chat") => make(priya, "create_channel", { place: pond, name, topic, rank, style });
  const general = await channel("general", "be nice or be a frog", "a");
  const games = await channel("games-n-stuff", "rematches go here", "b");
  const music = await channel("🎶-music", "what's on", "c");
  const pets = await channel("pets", "only pictures of pets. tomek this includes frogs", "d");
  const log = await channel("pond-log", "one post per pond visit. tag what you saw. photos welcome", "e", "forum");
  const news = await channel("announcements", "news from the pond. only priya posts here", "f", "announce");
  await act(priya, "allow", { thing: news, act: "add", stand: "member", who: pond, yes: false });
  await act(priya, "allow", { thing: news, act: "add", stand: "self", who: priya.key });
  const moderators = await make(priya, "create_role", { place: pond, name: "Moderators", rank: 1, acts: ["moderate"], color: "#2fb38f" });
  const spotters = await make(priya, "create_role", { place: pond, name: "frog spotters", rank: 2, color: "#e6b422" });
  await act(priya, "give_role", { role: moderators, person: dae.key });
  await act(priya, "give_role", { role: spotters, person: tomek.key });

  const cleanupDay = await say(priya, general, 5 * DAY, "pond cleanup day this weekend. who's coming");
  await say(priya, general, 2 * DAY, "welcome to the pond 🐸");
  await say(tomek, general, 2 * DAY - 3, "it's beautiful. i'm crying");
  const plans = await say(tomek, general, 5 * HOUR, "who's free saturday? thinking the reservoir walk");
  await say(dae, general, 5 * HOUR - 12, "me if it doesn't rain");
  await say(priya, general, 4 * HOUR, "it's going to rain");
  await say(priya, general, 4 * HOUR - 1, "we can stay in and draw herons badly");
  for (const [p, emoji] of [[priya, "👍"], [dae, "👍"], [tomek, "🐸"]] as const) await act(p, "emoji", { thing: plans, emoji });
  await say(priya, games, 6 * HOUR, "rematch. now. i've been practising");
  const playlist = await make(dae, "create_list", { name: "road trip" });
  await act(dae, "allow", { thing: playlist, act: "enter", stand: "member", who: pond });
  for (const [p, name, text] of [[dae, "frog went a-courting", "the slow version"], [tomek, "running up that hill", null]] as const) await act(p, "say", { place: playlist, name, ...(text === null ? {} : { text }) });
  const shared = await say(dae, music, 3 * DAY, "made us a roadtrip playlist, add stuff");
  await act(dae, "refer_to", { thing: shared, target: playlist, how: "embed" });
  await act(priya, "pin", { place: general, thing: plans });
  await act(priya, "add_emoji", { place: pond, name: "frogwave", picture: await media(priya, svgFile(picture(120, "circle"), "frogwave.svg"), { width: 400, height: 400 }) });
  await say(dae, general, 3 * HOUR, "@pri.ya bring the good thermos :frogwave:", { mentions: [priya.key] });
  await say(tomek, games, 2 * HOUR, "@everyone rematch tonight? loser draws a heron", { mentions: [pond] });
  const heron = await media(dae, svgFile(picture(30, "drop"), "heron.svg"), { width: 400, height: 400, alt: "a heron, drawn badly" });
  await say(dae, general, 2 * HOUR, "drew a heron. be nice", { with: [heron] });
  await aloud(tomek, general, 2 * HOUR - 20, voice([[0.3, 150], [0.45, 180], [0.25, 140], [0.6, 200], [0.35, 160], [0.5, 130], [0.3, 170]]));
  await say(priya, news, 30 * HOUR, "the pond is officially open for the season 🐸 be kind to the frogs");
  const walkNews = await say(priya, news, 60, "saturday: reservoir walk, 10am from the car park. bring a thermos ☕");
  await say(priya, news, 30, "(drafting next week's notes here, not published yet)");

  // Threads: from a message, and from nothing.
  const thread = (p: Person, on: Key, name: string) => make(p, "start_thread", { on, name });
  const cleanup = await thread(priya, cleanupDay, "pond cleanup day");
  await say(priya, cleanup, 5 * DAY - 10, "bring gloves. the reeds bite");
  await say(tomek, cleanup, 5 * DAY - 30, "found a shopping trolley. and a newt!");
  const walk = await thread(tomek, plans, "saturday walk");
  await say(dae, walk, 5 * HOUR - 10, "saturday works!!");
  await say(priya, walk, 4 * HOUR - 30, "sat yes. i'll bring the thermos");
  const herons = await thread(dae, general, "heron drawing club");
  await say(dae, herons, 3 * HOUR - 14, "one heron a day until they look like herons. who's in");
  await say(tomek, herons, 3 * HOUR - 15, "in. mine will be frogs though");

  // The forum: each post is a thread with its first message inside, and labels from those it offers.
  const labels: Record<string, Key> = {};
  for (const [i, [name, emoji]] of ([["sighting", "🐸"], ["question", "❓"], ["art", "🎨"], ["gear", "🎒"]] as const).entries()) labels[name] = await make(priya, "add_label", { place: log, name, emoji, rank: `a${String(i)}` });
  const post = async (p: Person, minutesAgo: number, name: string, text: string, tags: string[], pic: File | null) => {
    const t = await thread(p, log, name);
    await act(p, "label_it", { thing: t, labels: tags.map((x) => labels[x] ?? "") });
    await say(p, t, minutesAgo, text, pic === null ? {} : { with: [await media(p, pic, { width: 400, height: 400 })] });
    return t;
  };
  const eleven = await post(tomek, 2 * DAY, "eleven frogs behind the retail park", "counted at dusk. two of them were sitting on a crisp packet like it was a lily pad", ["sighting"], svgFile(picture(140, "drop"), "frogs.svg"));
  await say(priya, eleven, 2 * DAY - 40, "ELEVEN. framing this");
  await say(dae, eleven, 2 * DAY - 50, "the crisp packet ones are my favourite already");
  const leaf = await post(dae, 9 * HOUR, "heron or leaf? be honest", "i've stared at it so long i can't tell anymore", ["art", "question"], svgFile(picture(200, "leaf"), "leaf.svg"));
  await say(tomek, leaf, 8 * HOUR, "leaf. a very confident leaf");
  await post(priya, 30 * HOUR, "best waterproof notebook?", "mine turned to porridge at the reservoir. recommendations please", ["gear", "question"], null);

  await act(priya, "close_channel", { channel: cleanup });

  const poll = await make(tomek, "open_poll", { place: games, question: "saturday: what are we doing", options: ["reservoir walk anyway", "stay in and draw herons", "pond survey"], emojis: ["🥾", "🖍️", "🐸"], ends: new Date(Date.now() + 20 * 60 * 60_000).toISOString() });
  for (const [p, at] of [[priya, 1], [dae, 0]] as const) {
    const r = await p.client.once("poll", { poll });
    const answer = r.ok ? r.rows[at]?.answer : undefined;
    if (typeof answer === "string") await act(p, "choose", { poll, answers: [answer] });
  }

  const saturday = new Date();
  saturday.setDate(saturday.getDate() + ((6 - saturday.getDay() + 7) % 7 || 7));
  saturday.setHours(10, 0, 0, 0);
  const walkDay = await make(priya, "create_event", { place: pond, name: "reservoir walk 🥾", text: "meet at the car park. bring a thermos. if it rains we go anyway", starts: saturday.toISOString(), ends: new Date(saturday.getTime() + 3 * 60 * 60_000).toISOString(), place_name: "reservoir car park" });
  for (const p of [tomek, dae]) await act(p, "rsvp", { event: walkDay, answer: "yes" });

  // Dae's own server.
  const club = await make(dae, "create_community", { name: "dae's drawing club ✏️", channels: [] });
  const clubGeneral = await make(dae, "create_channel", { place: club, name: "general", topic: "show your work", rank: "a" });
  const pondNews = await make(dae, "create_channel", { place: club, name: "pond-news", topic: "what the pond people are up to", rank: "b" });
  await act(tomek, "use_invite", { code: (await act(dae, "make_invite", { place: club, code: newKey(), uses: 1 })).answer });
  await say(dae, clubGeneral, 20 * HOUR, "drawing club is open. herons welcome, leaves also welcome");

  // It follows the pond's announcements, and Priya publishes one.
  await act(dae, "when_then", { place: news, what: "published", act: "forward", args: { thing: "$thing", place: pondNews } });
  await act(priya, "publish", { thing: walkNews });

  // Conversations.
  const group = await make(priya, "start_group", { name: "group chat (do not leave)", people: [tomek.key, dae.key] });
  await say(priya, group, 26 * HOUR, "ok hear me out. a social network but it's just us three");
  await say(tomek, group, 26 * HOUR - 2, "so... this group chat");
  await say(priya, group, 26 * HOUR - 3, "no listen. it has GAMES");
  const dm = (await act(priya, "converse", { with: [tomek.key], key: newKey() })).thing;
  await say(priya, dm, 2 * DAY - 20, "did you see dae's heron");
  await say(tomek, dm, 2 * DAY - 24, "the leaf one? it's honestly good");
  await say(priya, dm, 2 * DAY - 25, "don't tell her i said it's my favourite one");
  await say(tomek, dm, 2 * DAY - 25, "🤐");
  await aloud(tomek, dm, 2 * DAY - 26, voice([[0.4, 170], [0.3, 150], [0.55, 190], [0.3, 140], [0.45, 175]]));
  return { pond, general, games, music, pets, log, news, club, clubGeneral, pondNews, group, dm, walk };
}
