/**
 * Makes the demo world in an empty one, as the people in it: Priya and her OC Wren, who are one
 * account, Tomek, Dae, and Gloria, who only knows Wren's page. Everything is done by acts that anyone
 * can do from the pages, none set up specially.
 *
 *   bun run ui/demo.ts [--world http://127.0.0.1:8790] [--out <file>]
 *
 * `--out` writes who can sign in and the keys of what was made, for the sign-in page (`serve.ts
 * --demo`) and for scripts.
 */
import { parseArgs } from "node:util";
import { Client, memoryStore, newKey, type Args, type Json, type Key, type Socket } from "../client/index.ts";
import { declare, mediaArgs } from "../client/files.ts";
import { devSignIn, makePerson, type Ask } from "../client/session.ts";
import { ART } from "../src/artwork.ts";
import { voice } from "../src/sounds.ts";

export interface Demo {
  accounts: { name: string; account: string }[];
  people: Record<"priya" | "wren" | "tomek" | "dae" | "gloria", Key>;
  places: Record<string, Key>;
}

interface Person {
  key: Key;
  ask: Ask;
  client: Client;
}

const HOUR = 60;
const DAY = 24 * HOUR;
const ago = (minutes: number): string => new Date(Date.now() - Math.round(minutes * 60_000)).toISOString();

/** A simple picture made here: a shape on a color, as SVG. */
function picture(hue: number, shape: "circle" | "drop" | "leaf"): string {
  const fg = `hsl(${String((hue + 180) % 360)} 70% 60%)`;
  const body = shape === "circle" ? `<circle cx="200" cy="200" r="110" fill="${fg}"/>` : shape === "drop" ? `<path d="M200 60 C260 160 300 210 300 260 A100 100 0 0 1 100 260 C100 210 140 160 200 60Z" fill="${fg}"/>` : `<path d="M90 310 C90 150 210 80 320 80 C320 230 250 320 90 310Z" fill="${fg}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="hsl(${String(hue)} 55% 35%)"/>${body}</svg>`;
}

const svgFile = (text: string, name: string): File => new File([text], name, { type: "image/svg+xml" });

export async function makeDemo(world: string): Promise<Demo> {
  const signIn = async (account?: string) => {
    const s = await devSignIn((path, init) => fetch(world + path, init), { ...(account === undefined ? {} : { account }), token: true });
    const token = s.token ?? "";
    const ask: Ask = (path, init = {}) => fetch(world + path, { ...init, headers: { ...(init.headers as Record<string, string> | undefined), authorization: `Bearer ${token}` } });
    return { account: s.account, token, ask };
  };
  type Account = Awaited<ReturnType<typeof signIn>>;
  const person = async (a: Account, name: string, handle: string): Promise<Person> => {
    const key = newKey();
    await makePerson(a.ask, { name, handle, key });
    const socket = () => new WebSocket(`${world.replace(/^http/, "ws")}/live?as=${key}`, { headers: { authorization: `Bearer ${a.token}` } } as never) as unknown as Socket;
    return { key, ask: a.ask, client: new Client({ person: key, socket, store: memoryStore() }) };
  };
  const accounts = { priya: await signIn(), tomek: await signIn(), dae: await signIn(), gloria: await signIn() };
  const priya = await person(accounts.priya, "priya ✿", "pri.ya");
  const wren = await person(accounts.priya, "wren 🕯️", "lighthousegirl");
  const tomek = await person(accounts.tomek, "tomek", "tomek_ponds");
  const dae = await person(accounts.dae, "dae ✏️", "daedraws365");
  const gloria = await person(accounts.gloria, "Gloria Mendes", "gloria.mendes58");

  const act = async (p: Person, name: string, args: Args): Promise<{ thing: Key; answer: Json }> => {
    const o = await p.client.act(name, args).done;
    if (!o.ok) throw new Error(`making the demo world: ${name} failed: ${o.why}`);
    return { thing: o.thing ?? "", answer: o.answer };
  };
  const make = async (p: Person, name: string, args: Args): Promise<Key> => {
    const key = newKey();
    await act(p, name, { ...args, key });
    return key;
  };
  const say = (p: Person, place: Key, minutesAgo: number, text: string | null, more: Args = {}): Promise<Key> => make(p, "say", { place, ...(text === null ? {} : { text }), dated: ago(minutesAgo), ...more });
  const media = async (p: Person, file: File, about: Omit<Parameters<typeof mediaArgs>[2], "name">): Promise<Key> => {
    const { hash, send } = await declare(file, p.ask);
    const key = newKey();
    await act(p, "add_media", mediaArgs(hash, key, { ...about, name: file.name }));
    await send(() => undefined);
    return key;
  };

  for (const [p, about] of [
    [priya, "makes small things on purpose. tea person. she/her"],
    [tomek, "amateur pond surveyor (self-appointed). łódź → leeds"],
    [dae, "drawing every day this year. day 317. send help"],
    [wren, "keeper of the north light. the gulls know me by name"],
    [gloria, "retired. learning the internet one click at a time"],
  ] as const) await act(p, "change", { thing: p.key, text: about });
  const pictured = async (p: Person, thing: Key, use: string, svgText: string, width: number, height: number) => {
    await act(p, "set_picture", { thing, use, picture: await media(p, svgFile(svgText, `${use}.svg`), { width, height }) });
  };
  await pictured(priya, priya.key, "avatar", ART.priyaAvatar, 256, 256);
  await pictured(priya, priya.key, "banner", ART.priyaBanner, 1500, 500);
  await pictured(wren, wren.key, "avatar", ART.wrenAvatar, 256, 256);
  await pictured(wren, wren.key, "banner", ART.wrenBanner, 1500, 500);
  await pictured(tomek, tomek.key, "avatar", ART.tomekAvatar, 256, 256);
  await pictured(tomek, tomek.key, "banner", ART.tomekBanner, 1500, 500);
  await pictured(dae, dae.key, "avatar", ART.daeAvatar, 256, 256);
  await pictured(dae, dae.key, "banner", ART.daeBanner, 1500, 500);
  await pictured(gloria, gloria.key, "avatar", ART.gloriaAvatar, 256, 256);
  // Priya and Tomek are friends, each having let the other in; Dae asked Priya, who hasn't answered.
  await act(priya, "approve", { person: tomek.key });
  await act(tomek, "approve", { person: priya.key });
  await act(dae, "approve", { person: priya.key });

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
  await say(dae, music, 3 * DAY, "made us a roadtrip playlist, add stuff");
  await act(priya, "pin", { place: general, thing: plans });
  await act(priya, "add_emoji", { place: pond, name: "frogwave", picture: await media(priya, svgFile(picture(120, "circle"), "frogwave.svg"), { width: 400, height: 400 }) });
  await say(dae, general, 3 * HOUR, "@pri.ya bring the good thermos :frogwave:", { mentions: [priya.key] });
  await say(tomek, games, 2 * HOUR, "@everyone rematch tonight? loser draws a heron", { mentions: [pond] });
  const heron = await media(dae, svgFile(picture(30, "drop"), "heron.svg"), { width: 400, height: 400, alt: "a heron, drawn badly" });
  await say(dae, general, 2 * HOUR, "drew a heron. be nice", { with: [heron] });
  const aloud = async (p: Person, place: Key, minutesAgo: number, sound: ReturnType<typeof voice>) => {
    const file = new File([Uint8Array.from(atob(sound.base64), (c) => c.charCodeAt(0))], "voice-message.wav", { type: "audio/wav" });
    await say(p, place, minutesAgo, null, { with: [await media(p, file, { seconds: sound.duration, waveform: Array.from(atob(sound.waveform), (c) => c.charCodeAt(0) / 255) })] });
  };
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

  for (const p of [priya, wren, tomek, dae, gloria]) await p.client.close();
  return {
    accounts: [["priya ✿ & wren 🕯️", accounts.priya], ["tomek", accounts.tomek], ["dae ✏️", accounts.dae], ["Gloria Mendes", accounts.gloria]].map(([name, a]) => ({ name: name as string, account: (a as Account).account })),
    people: { priya: priya.key, wren: wren.key, tomek: tomek.key, dae: dae.key, gloria: gloria.key },
    places: { pond, general, games, music, pets, log, news, club, clubGeneral, pondNews, group, dm, walk },
  };
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { world: { type: "string", default: "http://127.0.0.1:8790" }, out: { type: "string" } } });
  const demo = await makeDemo(values.world);
  const text = `${JSON.stringify(demo, null, 2)}\n`;
  if (values.out === undefined) console.log(text);
  else await Bun.write(values.out, text);
}
