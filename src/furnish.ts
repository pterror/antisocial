/**
 * Everyday life in the test world: timelines, a chat server, DMs, a forum, galleries, stories and
 * a notes vault. All of it is made with the generic actions, by the people it belongs to, on their
 * own devices.
 *
 * Ops always claim the time they're made at; the core can't make one claim an earlier time. Seeded
 * things carry `published`, the time their author says they wrote them, which is what an imported
 * post carries too. Views show it where it's present.
 */
import { perform, type Action, type Json, type Relation } from "./actions.ts";
import { DeviceError, type Device } from "./device.ts";
import { encodeComposition, INNER, mapEntries, PRESETS } from "./composition.ts";
import { make, mark, presentProfile, profile, say, thread as startThread } from "./inputs.ts";
import { ART, base64Of } from "./artwork.ts";
import { voice } from "./sounds.ts";
import { labelsJson, stylePropOf, type Label } from "./kinds.ts";

export async function must(device: Device, as: string, action: Action): Promise<string | undefined> {
  const out = await perform(device, as, action);
  if (!out.ok) throw new DeviceError(`setting up the world: ${action.do} by ${device.name} failed: ${out.reason}`);
  await device.settle();
  return out.made;
}

export async function made(device: Device, as: string, action: Action): Promise<string> {
  const id = await must(device, as, action);
  if (id === undefined) throw new DeviceError(`setting up the world: ${action.do} made nothing`);
  return id;
}

/** A time `minutes` before now, in ms since the epoch. */
export function ago(minutes: number): number {
  return Date.now() - Math.round(minutes * 60_000);
}

export interface Devices {
  phone: Device;
  laptop: Device;
  tablet: Device;
  desktop: Device;
}

export interface Beings {
  priya: string;
  wren: string;
  tomek: string;
  dae: string;
  gloria: string;
}

export interface Known {
  key: string;
  id: string;
  name: string;
  knownTo: Device[];
}

/** A simple picture made here: a shape on a colour, as SVG. */
function picture(hue: number, shape: "circle" | "drop" | "leaf"): string {
  const fg = `hsl(${String((hue + 180) % 360)} 70% 60%)`;
  const body =
    shape === "circle"
      ? `<circle cx="200" cy="200" r="110" fill="${fg}"/>`
      : shape === "drop"
        ? `<path d="M200 60 C260 160 300 210 300 260 A100 100 0 0 1 100 260 C100 210 140 160 200 60Z" fill="${fg}"/>`
        : `<path d="M90 310 C90 150 210 80 320 80 C320 230 250 320 90 310Z" fill="${fg}"/>`;
  return btoa(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="hsl(${String(hue)} 55% 35%)"/>${body}</svg>`);
}

class Ids {
  private readonly map = new Map<string, string>();
  set(k: string, v: string): void {
    this.map.set(k, v);
  }
  get(k: string): string {
    const v = this.map.get(k);
    if (v === undefined) throw new DeviceError(`setting up the world: nothing made for ${k}`);
    return v;
  }
}

const H = 60;
const D = 24 * H;

export async function furnish(d: Devices, b: Beings, game: string, playlist: string): Promise<Known[]> {
  const deviceOf = new Map([
    [b.priya, d.phone],
    [b.wren, d.phone],
    [b.tomek, d.laptop],
    [b.dae, d.tablet],
    [b.gloria, d.desktop],
  ]);
  const dev = (being: string): Device => {
    const device = deviceOf.get(being);
    if (!device) throw new DeviceError("no device for that being");
    return device;
  };
  // The core lists a container's items by (op time in ms, id): ops made in the same millisecond list by id, in no order the seed chose. Each op gets its own millisecond, so lists follow the order things are written here.
  const by = async (being: string, action: Action) => {
    const out = await made(dev(being), being, action);
    await new Promise((resolve) => setTimeout(resolve, 2));
    return out;
  };
  const run = (being: string, action: Action) => must(dev(being), being, action);
  const fetch = (being: string, scope: string) => run(being, { do: "fetch", scope });
  const friends = [b.priya, b.tomek, b.dae];
  const at = (minutesAgo: number) => ({ published: ago(minutesAgo) });

  // --- Profiles, timelines and follows ---
  const profiles = new Map([
    [b.priya, { handle: "pri.ya", bio: "makes small things on purpose. tea person. she/her" }],
    [b.tomek, { handle: "tomek_ponds", bio: "amateur pond surveyor (self-appointed). łódź → leeds" }],
    [b.dae, { handle: "daedraws365", bio: "drawing every day this year. day 317. send help" }],
    [b.wren, { handle: "lighthousegirl", bio: "keeper of the north light. the gulls know me by name" }],
    [b.gloria, { handle: "gloria.mendes58", bio: "retired. learning the internet one click at a time" }],
  ]);
  const posts = new Ids();
  const follows = new Ids();
  const stories = new Ids();
  for (const being of [b.priya, b.tomek, b.dae, b.wren]) {
    const readers = being === b.wren ? ["*"] : friends.filter((f) => f !== being);
    posts.set(being, await by(being, make("posts", { readers })));
    follows.set(being, await by(being, make("follows", { readers })));
    stories.set(being, await by(being, make("stories", { readers })));
    for (const [prop, value] of [["posts", posts.get(being)], ["follows", follows.get(being)], ["stories", stories.get(being)]] as const) {
      await run(being, { do: "set", scope: being, prop, value });
    }
  }
  const names = new Map([[b.priya, "priya ✿"], [b.wren, "wren 🕯️"], [b.tomek, "tomek"], [b.dae, "dae ✏️"], [b.gloria, "Gloria Mendes"]]);
  // Each one's avatar, and a banner for all but Gloria, who hasn't found where that goes yet.
  const pictures = new Map<string, [string, string | null]>([[b.priya, [ART.priyaAvatar, ART.priyaBanner]], [b.wren, [ART.wrenAvatar, ART.wrenBanner]], [b.tomek, [ART.tomekAvatar, ART.tomekBanner]], [b.dae, [ART.daeAvatar, ART.daeBanner]], [b.gloria, [ART.gloriaAvatar, null]]]);
  const attachArt = (being: string, scope: string, prop: string, art: string) => run(being, { do: "attach", scope, prop, base64: base64Of(art), type: "image/svg+xml" });
  for (const [being, p] of profiles) {
    const shown = await by(being, profile(being, being, { name: names.get(being) ?? "", handle: p.handle, bio: p.bio }));
    await run(being, presentProfile(being, shown));
    const [avatar, banner] = pictures.get(being) ?? [null, null];
    if (avatar !== null) await attachArt(being, shown, "avatar", avatar);
    if (banner !== null) await attachArt(being, shown, "bannerImage", banner);
  }
  // Wren styles her own profile on the microblog, as a page of her own; everyone who visits it sees it that way.
  await run(b.wren, { do: "set", scope: b.wren, prop: stylePropOf({ to: "page", preset: "profile" }), value: WREN_STYLE });
  const followGraph: [string, string[]][] = [
    [b.priya, [b.tomek, b.dae]],
    [b.tomek, [b.priya, b.dae, b.wren]],
    [b.dae, [b.priya, b.tomek, b.wren]],
  ];
  // A follow is of the person, as the follow button makes it: the relation, and the invite telling them of it, which their device takes up.
  for (const [me, them] of followGraph) {
    for (const t of them) {
      await fetch(me, t);
      await fetch(me, posts.get(t));
      await run(me, { do: "relate", scope: follows.get(me), rel: "follows", to: t });
      await run(me, { do: "invite", target: follows.get(me), recipient: t, roles: ["read"] });
      await fetch(t, follows.get(me));
    }
  }

  // On Roomful, priya and tomek are friends, each relating to the other; dae asked priya, who hasn't answered.
  for (const [me, them] of [[b.priya, b.tomek], [b.tomek, b.priya], [b.dae, b.priya]] as const) {
    await run(me, { do: "relate", scope: follows.get(me), rel: "friends", to: them });
    await run(me, { do: "invite", target: follows.get(me), recipient: them, roles: ["read"] });
    await fetch(them, follows.get(me));
  }

  // Priya keeps a public list of two of them, whose posts make a timeline of its own.
  const lists = await by(b.priya, make("lists", { readers: ["*"] }));
  await run(b.priya, { do: "set", scope: b.priya, prop: "lists", value: lists });
  const pondList = await by(b.priya, make("people-list", { in: lists, props: { name: "pond people", description: "frogs, herons and the people who count them" }, readers: ["*"] }));
  for (const t of [b.tomek, b.dae]) await run(b.priya, { do: "relate", scope: pondList, rel: "member", to: t });

  // Followers may reply to a post: readers of the posts container may put things in it.
  const post = (being: string, minutesAgo: number, text: string, relations: Relation[] = []) =>
    by(being, say(posts.get(being), text, { openTo: posts.get(being), writers: [`read@${posts.get(being)}`], relations, props: at(minutesAgo) }));
  const reply = (being: string, to: string, minutesAgo: number, text: string) => by(being, say(to, text, { props: at(minutesAgo) }));

  const p1 = await post(b.priya, 3 * D, "deleted my last social media app today. it's very quiet in here. anyway i'm building us our own");
  const t1 = await post(b.tomek, 2 * D + 5 * H, "new pond found behind the retail park. ELEVEN frogs. personal best. photos tmrw");
  const d1 = await post(b.dae, 2 * D, "day 317. tried to draw a heron. it's a leaf now. we move");
  const p2 = await post(b.priya, D + 3 * H, "the whole trick is that chat, posts, pages, games are all the same thing underneath. things in places. that's it");
  const w1 = await post(b.wren, 20 * H, "lamp went out at 3am again. fixed it with a hairpin and a strongly worded prayer");
  for (const being of [b.tomek, b.dae]) await fetch(being, posts.get(b.priya));
  await fetch(b.priya, posts.get(b.tomek));
  await reply(b.tomek, p1, 3 * D - 20, "i'd join that. if it has a frog emoji");
  await reply(b.dae, p1, 3 * D - 45, "can it have a forum. for frogs. asking for tomek");
  await reply(b.priya, t1, 2 * D + 4 * H, "ELEVEN??");
  await post(b.tomek, D + 2 * H, "", [{ rel: "includes", to: p2 }]);
  await post(b.dae, D + 1 * H, "this is genuinely the whole idea and it's so good", [{ rel: "reposts", to: p2 }]);
  for (const [being, target] of [[b.tomek, p1], [b.dae, p1], [b.priya, t1], [b.dae, t1], [b.priya, d1], [b.tomek, d1], [b.tomek, w1], [b.dae, w1]] as const) {
    await fetch(being, target);
    await by(being, mark(target, "like", 1));
  }

  // --- A chat server with channels, a thread, reactions and roles ---
  const server = await by(b.priya, make("place.server", { name: "pond people 🐸", readers: friends, writers: friends }));
  await run(b.priya, { do: "grant", scope: server, principal: b.dae, role: "mod", until: null });
  // How the server shows its roles: its moderators listed apart, and a role for frog spotters, each a thing its admins write over the core's role.
  const role = (name: string, key: string, colour: string, position: number, hoist: boolean) =>
    by(b.priya, make("role", { in: server, props: { name, role: key, colour, position, hoist, mentionable: true }, readers: [`read@${server}`], writers: [`admin@${server}`] }));
  await role("Moderators", "mod", "#2fb38f", 2, true);
  await role("frog spotters", "rspot0f1a9c", "#e6b422", 1, false);
  await run(b.priya, { do: "grant", scope: server, principal: b.tomek, role: "rspot0f1a9c", until: null });
  const channel = (name: string, topic: string) =>
    by(b.priya, make("place.channel", { in: server, name, props: { topic }, readers: [`read@${server}`], writers: [`write@${server}`], admins: [`mod@${server}`] }));
  const general = await channel("general", "be nice or be a frog");
  const games = await channel("games-n-stuff", "rematches go here");
  const music = await channel("🎶-music", "what's on");
  await channel("pets", "only pictures of pets. tomek this includes frogs");
  for (const being of [b.tomek, b.dae]) await fetch(being, server);
  await attachArt(b.priya, server, "icon", ART.pondServerIcon);
  // Tomek's profile for this server: his avatar here is the frog in a hard hat.
  const tomekHere = await by(b.tomek, profile(b.tomek, server, {}, server));
  await run(b.tomek, presentProfile(b.tomek, tomekHere));
  await attachArt(b.tomek, tomekHere, "avatar", ART.tomekServerAvatar);
  const chat = (being: string, ch: string, minutesAgo: number, text: string, relations: Relation[] = []) =>
    by(being, say(ch, text, { openTo: server, relations, props: at(minutesAgo) }));
  const cleanupDay = await chat(b.priya, general, 5 * D, "pond cleanup day this weekend. who's coming");
  await chat(b.priya, general, 2 * D, "welcome to the pond 🐸");
  await chat(b.tomek, general, 2 * D - 3, "it's beautiful. i'm crying");
  const plans = await chat(b.tomek, general, 5 * H, "who's free saturday? thinking the reservoir walk");
  await chat(b.dae, general, 5 * H - 12, "me if it doesn't rain");
  await chat(b.priya, general, 4 * H, "it's going to rain");
  await chat(b.priya, general, 4 * H - 1, "we can stay in and draw herons badly");
  for (const [being, value] of [[b.priya, "👍"], [b.dae, "👍"], [b.tomek, "🐸"]] as const) await by(being, mark(plans, "react", value));
  await chat(b.priya, games, 6 * H, "rematch. now. i've been practising", [{ rel: "contains", to: game }]);
  await chat(b.dae, music, 3 * D, "made us a roadtrip playlist, add stuff", [{ rel: "contains", to: playlist }]);
  await run(b.priya, { do: "relate", scope: general, rel: "pins", to: plans });
  // The server's own emoji, and people mentioning one another.
  const frogwave = await by(b.priya, make("emoji", { in: server, props: { name: "frogwave" }, readers: [`read@${server}`] }));
  await run(b.priya, { do: "attach", scope: frogwave, prop: "image", base64: picture(120, "circle"), type: "image/svg+xml" });
  await chat(b.dae, general, 3 * H, "@pri.ya bring the good thermos :frogwave:");
  await chat(b.tomek, games, 2 * H, "@everyone rematch tonight? loser draws a heron");
  // A picture sent with a message, declared and then attached, as the composer sends files.
  const drawing = picture(30, "drop");
  const heron = await by(b.dae, say(general, "drew a heron. be nice", { openTo: server, props: { ...at(2 * H), attachments: [{ prop: "file:0", name: "heron.svg", type: "image/svg+xml", size: Math.floor((drawing.length * 3) / 4), alt: "a heron, drawn badly" }] } }));
  await run(b.dae, { do: "attach", scope: heron, prop: "file:0", base64: drawing, type: "image/svg+xml" });
  // A voice message, declared with its length and waveform as the composer's recorder sends one, then attached.
  const sayAloud = async (being: string, place: string, minutesAgo: number, sound: ReturnType<typeof voice>, openTo?: string) => {
    const m = await by(being, say(place, "", { ...(openTo === undefined ? {} : { openTo }), props: { ...at(minutesAgo), attachments: [{ prop: "file:0", name: "voice-message.wav", type: "audio/wav", size: sound.size, alt: "", duration: sound.duration, waveform: sound.waveform }] } }));
    await run(being, { do: "attach", scope: m, prop: "file:0", base64: sound.base64, type: "audio/wav" });
    return m;
  };
  await sayAloud(b.tomek, general, 2 * H - 20, voice([[0.3, 150], [0.45, 180], [0.25, 140], [0.6, 200], [0.35, 160], [0.5, 130], [0.3, 170]]), server);

  // --- Threads and a forum channel in the server (Round 20) ---
  // Discord's threads: one started from a message, one from nothing, and one quiet past the inactivity it was made with, which its readers see as archived.
  const threadIn = (being: string, ch: string, starter: string | null, name: string, archiveAfter: number, props: Record<string, Json> = {}) => by(being, startThread(ch, starter, name, server, { archiveAfter, ...props }));
  const inThread = (being: string, th: string, minutesAgo: number, text: string) => by(being, say(th, text, { openTo: server, props: at(minutesAgo) }));
  const walk = await threadIn(b.tomek, general, plans, "saturday walk", 3 * D);
  await fetch(b.dae, walk);
  await inThread(b.dae, walk, 5 * H - 10, "saturday works!!");
  await fetch(b.priya, walk);
  await inThread(b.priya, walk, 4 * H - 30, "sat yes. i'll bring the thermos");
  const herons = await threadIn(b.dae, general, null, "heron drawing club", 7 * D);
  for (const being of [b.priya, b.tomek]) await fetch(being, herons);
  await inThread(b.dae, herons, 3 * H - 20, "one heron a day until they look like herons. who's in");
  await inThread(b.tomek, herons, 3 * H - 15, "in. mine will be frogs though");
  const cleanup = await threadIn(b.priya, general, cleanupDay, "pond cleanup day", D);
  for (const being of [b.tomek, b.dae]) await fetch(being, cleanup);
  await inThread(b.priya, cleanup, 5 * D - 10, "bring gloves. the reeds bite");
  await inThread(b.tomek, cleanup, 5 * D - 30, "found a shopping trolley. and a newt!");

  // A forum channel: a channel carrying its own composition, posts as threads with tags from the channel's list.
  const pondLog = await by(b.priya, make("place.channel", {
    in: server,
    name: "pond-log",
    props: {
      topic: "one post per pond visit. tag what you saw. photos welcome",
      composition: encodeComposition(INNER["forum-channel"]),
      tagsOffered: labelsJson(POND_TAGS),
    },
    readers: [`read@${server}`],
    writers: [`write@${server}`],
    admins: [`mod@${server}`],
  }));
  for (const being of [b.tomek, b.dae]) await fetch(being, pondLog);
  const forumPost = async (being: string, minutesAgo: number, title: string, text: string, tags: string[], pic: [number, "circle" | "drop" | "leaf"] | null) => {
    // A post keeps its tags as the channel offered them when it was made.
    const p = await threadIn(being, pondLog, null, title, 3 * D, { tags: labelsJson(POND_TAGS.filter((t) => tags.includes(t.text))) });
    const first = await inThread(being, p, minutesAgo, text);
    if (pic !== null) await run(being, { do: "attach", scope: first, prop: "image", base64: picture(pic[0], pic[1]), type: "image/svg+xml" });
    for (const other of friends) if (other !== being) await fetch(other, p);
    return p;
  };
  const eleven = await forumPost(b.tomek, 2 * D, "eleven frogs behind the retail park", "counted at dusk. two of them were sitting on a crisp packet like it was a lily pad", ["sighting"], [140, "drop"]);
  await inThread(b.priya, eleven, 2 * D - 40, "ELEVEN. framing this");
  await inThread(b.dae, eleven, 2 * D - 30, "the crisp packet ones are my favourite already");
  const heronOrLeaf = await forumPost(b.dae, 9 * H, "heron or leaf? be honest", "i've stared at it so long i can't tell anymore", ["art", "question"], [200, "leaf"]);
  await inThread(b.tomek, heronOrLeaf, 8 * H, "leaf. a very confident leaf");
  await forumPost(b.priya, 30 * H, "best waterproof notebook?", "mine turned to porridge at the reservoir. recommendations please", ["gear", "question"], null);

  // --- DMs ---
  const dm = await by(b.priya, make("place.chat", { readers: [b.tomek], writers: [b.priya, b.tomek] }));
  await by(b.priya, say(dm, "did you see dae's heron", { props: at(2 * D - 30) }));
  await fetch(b.tomek, dm);
  await by(b.tomek, say(dm, "the leaf one? it's honestly good", { props: at(2 * D - 26) }));
  await by(b.priya, say(dm, "don't tell her i said it's my favourite one", { props: at(2 * D - 25) }));
  await by(b.tomek, say(dm, "🤐", { props: at(2 * D - 25) }));
  await sayAloud(b.tomek, dm, 2 * D - 24, voice([[0.4, 170], [0.3, 150], [0.55, 190], [0.3, 140], [0.45, 175]]));

  // --- A forum ---
  const forum = await by(b.priya, make("community", { name: "frogposting", props: { topic: "for people who like frogs a normal amount. no frog slander" }, readers: friends, writers: friends }));
  // The group decided: no downvotes here. A variant of the forum, as data on the community.
  const upOnly = mapEntries(PRESETS.forum, (m) => (m.module === "reactions" ? { ...m, options: { ...m.options, values: [1] } } : m));
  await run(b.priya, { do: "set", scope: forum, prop: "composition", value: encodeComposition(upOnly) });
  for (const being of [b.tomek, b.dae]) await fetch(being, forum);
  await attachArt(b.priya, forum, "icon", ART.frogpostingIcon);
  await attachArt(b.priya, forum, "bannerImage", ART.frogpostingBanner);
  const thread = (being: string, minutesAgo: number, title: string, text: string) => by(being, say(forum, text, { openTo: forum, props: { title, ...at(minutesAgo) } }));
  const comment = (being: string, on: string, minutesAgo: number, text: string) => by(being, say(on, text, { openTo: forum, props: at(minutesAgo) }));
  const f1 = await thread(b.tomek, 2 * D, "best frog. go.", "genuinely asking. i have opinions but i want yours first");
  const f2 = await thread(b.dae, 9 * H, "frog drawing thread 🖍️", "post your frog drawings. any skill level. mine are bad");
  const f3 = await thread(b.priya, 3 * D, "PSA: pond etiquette", "don't move the frogs. they live there. thank you");
  for (const being of [b.priya, b.dae]) await fetch(being, forum);
  // Post flair the community offers, some in colours, chosen by each post's author (who keeps the colours it had), and a member's own flair there.
  const discussion = { text: "discussion", background: "#1971c2", color: "#ffffff" };
  const art = { text: "art", background: "#ffe066", color: "#1a1a1a" };
  await run(b.priya, { do: "set", scope: forum, prop: "flairs", value: [discussion, art, "PSA"] });
  for (const [being, p, flair] of [[b.tomek, f1, discussion], [b.dae, f2, art], [b.priya, f3, "PSA"]] as const) await run(being, { do: "set", scope: p, prop: "flair", value: flair });
  const flaired = await by(b.priya, profile(b.priya, forum, { flair: "tree frog enthusiast" }, forum));
  await run(b.priya, presentProfile(b.priya, flaired));
  const c11 = await comment(b.priya, f1, 2 * D - 40, "tree frogs. it isn't close");
  await fetch(b.dae, f1);
  const c12 = await comment(b.dae, c11, 2 * D - 35, "the little suction feet!!");
  await fetch(b.tomek, f1);
  await comment(b.tomek, c12, 2 * D - 30, "ok fine. tree frogs");
  await comment(b.dae, f1, 2 * D - 20, "the ones that look exactly like leaves. camouflage kings");
  for (const [being, target, v] of [[b.priya, f1, 1], [b.dae, f1, 1], [b.priya, f2, 1], [b.tomek, f2, 1], [b.dae, f3, -1], [b.tomek, c11, 1], [b.dae, c11, 1]] as const) {
    await fetch(being, target);
    await by(being, mark(target, "vote", v));
  }

  // --- Galleries and stories ---
  const shots: [string, [number, number, "circle" | "drop" | "leaf", string][]][] = [
    [b.dae, [[2 * D, 200, "leaf", "heron study (it's a leaf. it was meant to be a heron) #day317"], [D, 30, "circle", "sunset over the reservoir, from the bus"]]],
    [b.tomek, [[2 * D - 60, 140, "drop", "pond, 6am. the frogs were asleep"]]],
  ];
  const galleries = new Map<string, string>();
  for (const [being, pics] of shots) {
    // Dae's account is public, as an artist's is; Tomek's is private, so only those he approved see it.
    const gallery = await by(being, make("gallery", { name: "photos", readers: being === b.dae ? ["*"] : friends.filter((f) => f !== being) }));
    galleries.set(being, gallery);
    await run(being, { do: "set", scope: being, prop: "gallery", value: gallery });
    for (const [minutesAgo, hue, shape, caption] of pics) {
      const p = await by(being, say(gallery, caption, { openTo: gallery, writers: [`read@${gallery}`], props: at(minutesAgo) }));
      await run(being, { do: "attach", scope: p, prop: "image", base64: picture(hue, shape), type: "image/svg+xml" });
    }
  }
  // An album: several pictures in one post, each declared with its size and attached, as the Create dialog sends them.
  {
    const gallery = galleries.get(b.dae);
    if (gallery !== undefined) {
      const pages: [number, "circle" | "drop" | "leaf", string][] = [[95, "leaf", "page one: a leaf"], [190, "drop", "page two: a pond, from above"], [330, "circle", "page three: the sun, or a frog's eye"]];
      const drawings = pages.map(([hue, shape]) => picture(hue, shape));
      const album = await by(b.dae, say(gallery, "sketchbook dump, three pages from the bus 🖍️", { openTo: gallery, writers: [`read@${gallery}`], props: { ...at(6 * 60), attachments: pages.map(([, , alt], i) => ({ prop: `file:${String(i)}`, name: `page-${String(i + 1)}.svg`, type: "image/svg+xml", size: Math.floor(((drawings[i] ?? "").length * 3) / 4), alt, width: 400, height: 400 })) } }));
      for (const [i, d] of drawings.entries()) await run(b.dae, { do: "attach", scope: album, prop: `file:${String(i)}`, base64: d, type: "image/svg+xml" });
    }
  }
  const day = 24 * 60 * 60 * 1000;
  // Stories are pictures with words over them; each asks the core to end its readers' grants after a day (CF12: not yet enforced).
  const story = async (being: string, minutesAgo: number, text: string, hue: number, shape: "circle" | "drop" | "leaf") => {
    const s = await by(being, say(stories.get(being), text, { until: Date.now() + day, props: at(minutesAgo) }));
    await run(being, { do: "attach", scope: s, prop: "image", base64: picture(hue, shape), type: "image/svg+xml" });
    return s;
  };
  await story(b.dae, 2 * H, "drawing outside today ☀️ my hands are cold", 45, "leaf");
  const loud = await story(b.tomek, 9 * H, "the pond is SO loud at night", 220, "drop");
  await story(b.tomek, 3 * H, "frog count: 7 and rising", 150, "circle");
  // Tomek keeps a story on his profile: a highlight in his stories, including it by reference.
  const ponds = await by(b.tomek, make("highlight", { in: stories.get(b.tomek), props: { name: "ponds 🐸" }, readers: [`read@${stories.get(b.tomek)}`] }));
  await by(b.tomek, make("message", { in: ponds, relations: [{ rel: "includes", to: loud }], readers: [`read@${ponds}`] }));
  for (const [me, them] of followGraph) {
    for (const t of them) {
      const g = galleries.get(t);
      if (g !== undefined) await fetch(me, g);
      await fetch(me, stories.get(t));
    }
  }

  // --- Polls and an event (Round 20) ---
  // A Discord poll in #games-n-stuff: its own question, answers with emoji, votes as marks of the answers' keys.
  const saturday = await by(b.tomek, say(games, "", { openTo: server, props: { poll: { question: "saturday: what are we doing", answers: [{ key: "0", text: "reservoir walk anyway", emoji: "🥾" }, { key: "1", text: "stay in and draw herons", emoji: "🖍️" }, { key: "2", text: "pond survey", emoji: "🐸" }], ends: Date.now() + 20 * 60 * 60_000, max: 1 }, ...at(100) } }));
  for (const [being, value] of [[b.priya, "1"], [b.dae, "0"]] as const) {
    await fetch(being, saturday);
    await by(being, mark(saturday, "poll", value));
  }
  // An X poll on Quipline: the post's words ask it; one choice each.
  const tomorrow = await by(b.dae, say(posts.get(b.dae), "what do i draw tomorrow. results are binding", { openTo: posts.get(b.dae), writers: [`read@${posts.get(b.dae)}`], props: { poll: { answers: [{ key: "0", text: "a heron (for real)" }, { key: "1", text: "a frog" }, { key: "2", text: "tomek" }], ends: Date.now() + 18 * 60 * 60_000, max: 1 }, ...at(3 * H) } }));
  for (const [being, value] of [[b.tomek, "1"], [b.priya, "0"]] as const) {
    await fetch(being, tomorrow);
    await by(being, mark(tomorrow, "poll", value));
  }
  // A scheduled event in pond people, somewhere in words, with two people interested.
  const startsAt = Math.ceil((Date.now() + 2 * day) / (60 * 60_000)) * 60 * 60_000;
  const reservoirWalk = await by(b.priya, make("event", { in: server, props: { name: "reservoir reservoirWalk 🥾", description: "meet at the car park. bring a thermos. if it rains we go anyway", start: startsAt, end: startsAt + 3 * 60 * 60_000, where: { place: "reservoir car park" } }, readers: [`read@${server}`], writers: [`write@${server}`] }));
  for (const being of [b.tomek, b.dae]) {
    await fetch(being, reservoirWalk);
    await by(being, mark(reservoirWalk, "interested", 1));
  }

  // --- A notes vault for Priya: a group of one ---
  const vault = await by(b.priya, make("vault", { name: "notes" }));
  await run(b.priya, { do: "set", scope: b.priya, prop: "notes", value: vault });
  const page = (title: string, into: string, props: Record<string, string> = {}) => by(b.priya, make("page", { in: into, props: { title, ...props }, readers: [`read@${into}`] }));
  /** A block of a type (a prop, not markdown in its text), and whether it's done. */
  const block = (into: string, text: string, type = "text", checked = false) => by(b.priya, make("block", { in: into, props: { type, text, ...(checked ? { checked } : {}) }, readers: [`read@${into}`] }));
  const projects = await page("projects", vault);
  const network = await page("the antisocial network", projects);
  for (const t of ["every app is a view over the same things", "a post is one op, born in its place", "find out where it doesn't fit"]) await block(network, t);
  const ideas = await page("ideas pile", network);
  await block(ideas, "stories that fade instead of vanishing?");
  const reading = await page("to read", vault);
  await block(reading, "papers", "heading-2");
  await block(reading, "that local-first paper tomek sent", "to-do", true);
  await block(reading, "the CRDT survey dae keeps quoting", "to-do");
  await block(reading, "books", "heading-2");
  await block(reading, "The Frog Book", "numbered");
  await block(reading, "Small Networks", "numbered");
  await block(reading, "read slower than you think", "quote");
  const frogs = await page("frogs (research)", vault);
  await block(frogs, "tree frogs: suction feet. dae was right");
  for (const [from, to] of [[network, ideas], [ideas, frogs], [reading, network], [frogs, network]] as const) await run(b.priya, { do: "relate", scope: from, rel: "links", to });
  const todo = await by(b.priya, make("tag", { in: vault, props: { name: "todo" }, readers: [`read@${vault}`] }));
  for (const p of [ideas, reading]) await run(b.priya, { do: "relate", scope: p, rel: "tagged", to: todo });
  const journal = await by(b.priya, make("journal", { in: vault, name: "journal", readers: [`read@${vault}`] }));
  const today = new Date().toISOString().slice(0, 10);
  const daily = await page(today, journal, { day: today });
  await block(daily, "forum view done. it's the same as the comments view, which is the point");
  await block(daily, "ask tomek about the relay", "to-do");
  const books = await by(b.priya, make("database", { in: vault, props: { name: "books 📚", columns: ["title", "author", "status"] }, readers: [`read@${vault}`] }));
  for (const [title, author, status] of [["The Frog Book", "M. Okonkwo", "reading"], ["Ponds of Northern Europe", "H. Lindqvist", "done"], ["Small Networks", "R. Abara", "want to read"]] as const) {
    await page(title, books, { author, status });
  }
  const template = await page("template: weekly review", vault);
  for (const t of ["what went well", "what didn't", "next week"]) await block(template, t, "heading-3");

  return [
    { key: "server", id: server, name: "pond people 🐸", knownTo: [d.phone, d.laptop, d.tablet] },
    { key: "forum", id: forum, name: "frogposting", knownTo: [d.phone, d.laptop, d.tablet] },
    { key: "vault", id: vault, name: "priya's notes", knownTo: [d.phone] },
  ];
}

/** The tags the seed's forum channel offers. */
const POND_TAGS: Label[] = [{ text: "sighting", emoji: "🐸", colours: null }, { text: "question", emoji: "❓", colours: null }, { text: "art", emoji: "🎨", colours: null }, { text: "gear", emoji: "🎒", colours: null }];

/** Wren's profile stylesheet: a lighthouse at night. Tokens first, then a few hooks. */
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
