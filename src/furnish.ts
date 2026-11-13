/**
 * Everyday life in the test world: timelines, a chat server, DMs, a forum, galleries, stories and
 * a notes vault. All of it is made with the generic actions, by the people it belongs to, on their
 * own devices.
 */
import { perform, type Action, type Relation } from "./actions.ts";
import { DeviceError, type Device } from "./device.ts";
import { make, mark, say } from "./inputs.ts";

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

export interface Devices {
  phone: Device;
  laptop: Device;
  tablet: Device;
  desktop: Device;
}

export interface Beings {
  alice: string;
  mira: string;
  bob: string;
  carol: string;
  dave: string;
}

export interface Known {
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

export async function furnish(d: Devices, b: Beings, game: string, playlist: string): Promise<Known[]> {
  const deviceOf = new Map([
    [b.alice, d.phone],
    [b.mira, d.phone],
    [b.bob, d.laptop],
    [b.carol, d.tablet],
    [b.dave, d.desktop],
  ]);
  const dev = (being: string): Device => {
    const device = deviceOf.get(being);
    if (!device) throw new DeviceError("no device for that being");
    return device;
  };
  const by = (being: string, action: Action) => made(dev(being), being, action);
  const run = (being: string, action: Action) => must(dev(being), being, action);
  const fetch = (being: string, scope: string) => run(being, { do: "fetch", scope });
  const friends = [b.alice, b.bob, b.carol];

  // --- Profiles, timelines and follows ---
  const bios = new Map([
    [b.alice, "makes things. tea, frogs, small networks."],
    [b.bob, "professional pond enthusiast"],
    [b.carol, "drawing every day this year"],
    [b.mira, "a girl who lives in a lighthouse. she/her"],
    [b.dave, "just looking around"],
  ]);
  const posts = new Ids();
  const follows = new Ids();
  const stories = new Ids();
  for (const being of [b.alice, b.bob, b.carol, b.mira]) {
    const readers = being === b.mira ? ["*"] : friends.filter((f) => f !== being);
    posts.set(being, await by(being, make("posts", { readers })));
    follows.set(being, await by(being, make("follows", { readers })));
    stories.set(being, await by(being, make("stories", { readers })));
    for (const [prop, value] of [["bio", bios.get(being) ?? ""], ["posts", posts.get(being)], ["follows", follows.get(being)], ["stories", stories.get(being)]] as const) {
      await run(being, { do: "set", scope: being, prop, value });
    }
  }
  await run(b.dave, { do: "set", scope: b.dave, prop: "bio", value: bios.get(b.dave) ?? "" });
  const followGraph: [string, string[]][] = [
    [b.alice, [b.bob, b.carol]],
    [b.bob, [b.alice, b.carol, b.mira]],
    [b.carol, [b.alice, b.bob, b.mira]],
  ];
  for (const [me, them] of followGraph) {
    for (const t of them) {
      await fetch(me, t);
      await fetch(me, posts.get(t));
      await run(me, { do: "relate", scope: follows.get(me), rel: "follows", to: posts.get(t) });
    }
  }

  // Followers may reply to a post: readers of the posts container may put things in it.
  const post = (being: string, text: string, relations: Relation[] = []) =>
    by(being, say(posts.get(being), text, { openTo: posts.get(being), writers: [`read@${posts.get(being)}`], relations }));
  const reply = (being: string, to: string, text: string) => by(being, say(to, text));

  const a1 = await post(b.alice, "what if a social network, but it's just us. no strangers, no ads, no numbers going up.");
  const b1 = await post(b.bob, "found a new pond today. eleven frogs. a personal best.");
  const c1 = await post(b.carol, "day 317 of drawing every day. today: a heron, badly.");
  const a2 = await post(b.alice, "the trick is that every app is the same stuff underneath. posts, chats, pages, games: all just things in places.");
  const m1 = await post(b.mira, "the lamp went out again tonight. i fixed it with a hairpin and a prayer.");
  for (const being of [b.bob, b.carol]) await fetch(being, posts.get(b.alice));
  await fetch(b.alice, posts.get(b.bob));
  await reply(b.bob, a1, "this is the only network i'd join");
  await reply(b.carol, a1, "can there be a forum for frogs");
  await reply(b.alice, b1, "eleven!!");
  await post(b.bob, "", [{ rel: "reposts", to: a2 }]);
  await post(b.carol, "this is the whole idea, honestly", [{ rel: "reposts", to: a2 }]);
  for (const [being, target] of [[b.bob, a1], [b.carol, a1], [b.alice, b1], [b.carol, b1], [b.alice, c1], [b.bob, c1], [b.bob, m1], [b.carol, m1]] as const) {
    await fetch(being, target);
    await by(being, mark(target, "like", 1));
  }

  // --- A chat server with channels, a thread, reactions and roles ---
  const server = await by(b.alice, make("place.server", { name: "the hangout", readers: friends, writers: friends }));
  await run(b.alice, { do: "grant", scope: server, principal: b.carol, role: "mod", until: null });
  const channel = (name: string, topic: string) =>
    by(b.alice, make("place.channel", { in: server, name, props: { topic }, readers: [`read@${server}`], writers: [`write@${server}`], admins: [`mod@${server}`] }));
  const general = await channel("general", "anything goes");
  const games = await channel("games", "noughts and other small wars");
  const music = await channel("music", "what are you listening to");
  for (const being of [b.bob, b.carol]) await fetch(being, server);
  const chat = (being: string, ch: string, text: string, relations: Relation[] = []) => by(being, say(ch, text, { openTo: server, relations }));
  await chat(b.alice, general, "welcome to the hangout!");
  const plans = await chat(b.bob, general, "who's around this weekend?");
  await chat(b.carol, general, "me, if it doesn't rain");
  await chat(b.alice, general, "rain is fine, we can stay in and draw");
  await by(b.carol, say(plans, "saturday works", { openTo: server }));
  await by(b.alice, say(plans, "saturday!", { openTo: server }));
  for (const [being, value] of [[b.alice, "👍"], [b.carol, "👍"], [b.bob, "🐸"]] as const) await by(being, mark(plans, "react", value));
  await chat(b.alice, games, "rematch?", [{ rel: "contains", to: game }]);
  await chat(b.carol, music, "for the drive", [{ rel: "contains", to: playlist }]);
  await run(b.alice, { do: "relate", scope: general, rel: "pins", to: plans });

  // --- DMs ---
  const dm = await by(b.alice, make("place.chat", { readers: [b.bob], writers: [b.alice, b.bob] }));
  await by(b.alice, say(dm, "did you see carol's heron"));
  await fetch(b.bob, dm);
  await by(b.bob, say(dm, "it was not bad at all"));
  await by(b.alice, say(dm, "don't tell her i said it was the best one"));

  // --- A forum ---
  const forum = await by(b.alice, make("community", { name: "frogs", props: { topic: "for people who like frogs a normal amount" }, readers: friends, writers: friends }));
  for (const being of [b.bob, b.carol]) await fetch(being, forum);
  const thread = (being: string, title: string, text: string) => by(being, say(forum, text, { openTo: forum, props: { title } }));
  const comment = (being: string, on: string, text: string) => by(being, say(on, text, { openTo: forum }));
  const f1 = await thread(b.bob, "what's the best frog", "genuinely asking. i have opinions but i want yours first.");
  const f2 = await thread(b.carol, "frog drawing thread", "post your frog drawings. any skill level.");
  const f3 = await thread(b.alice, "pond etiquette", "don't move the frogs. they live there.");
  for (const being of [b.alice, b.carol]) await fetch(being, forum);
  const c11 = await comment(b.alice, f1, "tree frogs. it isn't close.");
  await fetch(b.carol, f1);
  const c12 = await comment(b.carol, c11, "the little suction feet!!");
  await fetch(b.bob, f1);
  await comment(b.bob, c12, "ok fine, tree frogs");
  await comment(b.carol, f1, "the ones that look like leaves");
  for (const [being, target, v] of [[b.alice, f1, 1], [b.carol, f1, 1], [b.alice, f2, 1], [b.bob, f2, 1], [b.carol, f3, -1], [b.bob, c11, 1], [b.carol, c11, 1]] as const) {
    await fetch(being, target);
    await by(being, mark(target, "vote", v));
  }

  // --- Galleries and stories ---
  const shots: [string, [number, "circle" | "drop" | "leaf", string][]][] = [
    [b.carol, [[200, "leaf", "heron study (it's a leaf. it was meant to be a heron)"], [30, "circle", "sunset over the reservoir"]]],
    [b.bob, [[140, "drop", "pond, morning"]]],
  ];
  const galleries = new Map<string, string>();
  for (const [being, pics] of shots) {
    const gallery = await by(being, make("gallery", { name: "photos", readers: friends.filter((f) => f !== being) }));
    galleries.set(being, gallery);
    await run(being, { do: "set", scope: being, prop: "gallery", value: gallery });
    for (const [hue, shape, caption] of pics) {
      const p = await by(being, say(gallery, caption, { openTo: gallery, writers: [`read@${gallery}`] }));
      await run(being, { do: "attach", scope: p, prop: "image", base64: picture(hue, shape), type: "image/svg+xml" });
    }
  }
  const day = 24 * 60 * 60 * 1000;
  await by(b.carol, say(stories.get(b.carol), "drawing outside today", { until: Date.now() + day }));
  await by(b.bob, say(stories.get(b.bob), "the pond is very loud at night", { until: Date.now() + day }));
  for (const [me, them] of followGraph) {
    for (const t of them) {
      const g = galleries.get(t);
      if (g !== undefined) await fetch(me, g);
      await fetch(me, stories.get(t));
    }
  }

  // --- A notes vault for alice: a group of one ---
  const vault = await by(b.alice, make("vault", { name: "alice's notes" }));
  await run(b.alice, { do: "set", scope: b.alice, prop: "notes", value: vault });
  const page = (title: string, into: string, props: Record<string, string> = {}) => by(b.alice, make("page", { in: into, props: { title, ...props }, readers: [`read@${into}`] }));
  const block = (into: string, text: string) => by(b.alice, make("block", { in: into, props: { text }, readers: [`read@${into}`] }));
  const projects = await page("Projects", vault);
  const network = await page("Antisocial network", projects);
  for (const t of ["every app is a view over the same things", "a post is one op, born in its place", "find out where it doesn't fit"]) await block(network, t);
  const ideas = await page("Ideas", network);
  await block(ideas, "stories that fade instead of vanishing");
  const reading = await page("Reading", vault);
  await block(reading, "things to read about local-first sync");
  const frogs = await page("Frogs", vault);
  await block(frogs, "tree frogs: suction feet, excellent");
  for (const [from, to] of [[network, ideas], [ideas, frogs], [reading, network], [frogs, network]] as const) await run(b.alice, { do: "relate", scope: from, rel: "links", to });
  const todo = await by(b.alice, make("tag", { in: vault, props: { name: "todo" }, readers: [`read@${vault}`] }));
  for (const p of [ideas, reading]) await run(b.alice, { do: "relate", scope: p, rel: "tagged", to: todo });
  const journal = await by(b.alice, make("journal", { in: vault, name: "Journal", readers: [`read@${vault}`] }));
  const today = new Date().toISOString().slice(0, 10);
  const daily = await page(today, journal, { day: today });
  await block(daily, "built the forum view. it's the same as the comments view, which is the point.");
  const books = await by(b.alice, make("database", { in: vault, props: { name: "Books", columns: ["title", "author", "status"] }, readers: [`read@${vault}`] }));
  for (const [title, author, status] of [["The frog book", "someone", "reading"], ["Ponds of the world", "someone else", "done"], ["Small networks", "a friend", "to read"]] as const) {
    await page(title, books, { author, status });
  }
  const template = await page("Template: weekly review", vault);
  for (const t of ["what went well", "what didn't", "next week"]) await block(template, t);

  return [
    { id: server, name: "the hangout (server)", knownTo: [d.phone, d.laptop, d.tablet] },
    { id: forum, name: "frogs (forum)", knownTo: [d.phone, d.laptop, d.tablet] },
    { id: vault, name: "alice's notes (vault)", knownTo: [d.phone] },
  ];
}
