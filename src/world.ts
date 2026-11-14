/**
 * The test world, after the spike's: Priya and her OC Wren on one phone with separate keys, Tomek
 * and Dae on their own devices, and Gloria, who only knows Wren's page. Everything is made with the
 * same generic actions anyone can use from the UI, none set up specially.
 */
import { make, say } from "./inputs.ts";
import { beingOf, Device, DeviceError } from "./device.ts";
import { startRelay, type Relay, type RelayOptions } from "./relay.ts";
import { ago, furnish, made, must } from "./furnish.ts";

export interface DirectoryEntry {
  /** A stable name for code and tests to find the entry by; never shown. */
  key: string;
  id: string;
  /** What a person would call it, for display. */
  name: string;
  knownTo: string[];
}

export interface Directory {
  /** Ids people would have been given out of band (a link, a QR code). Nothing here is shared state. */
  entries: DirectoryEntry[];
}

export interface Scenario {
  relay: Relay;
  devices: Map<string, Device>;
  directory: Directory;
}

export async function buildWorld(port = 0, relayOptions: Omit<RelayOptions, "port"> = {}): Promise<Scenario> {
  const relay = startRelay({ ...relayOptions, port });
  const phone = new Device("priya's phone");
  const laptop = new Device("tomek's laptop");
  const tablet = new Device("dae's tablet");
  const desktop = new Device("Gloria's computer");
  const devices = [phone, laptop, tablet, desktop];
  await Promise.all(devices.map((d) => d.connect(relay.url)));

  const priya = beingOf(phone.makeBeing("priya ✿"));
  const wren = beingOf(phone.makeBeing("wren 🕯️"));
  const tomek = beingOf(laptop.makeBeing("tomek"));
  const dae = beingOf(tablet.makeBeing("dae ✏️"));
  const gloria = beingOf(desktop.makeBeing("Gloria Mendes"));
  await Promise.all(devices.map((d) => d.settle()));

  // The friend group knows each other's ids; nobody but Priya knows Wren is Priya.
  for (const [d, me, others] of [
    [phone, priya, [tomek, dae]],
    [laptop, tomek, [priya, dae, wren]],
    [tablet, dae, [priya, tomek, wren]],
    [desktop, gloria, [wren]],
  ] as const) {
    for (const o of others) await must(d, me, { do: "fetch", scope: o });
  }

  const chat = await made(phone, priya, make("place.chat", { name: "group chat (do not leave)", readers: [tomek, dae], writers: [priya, tomek, dae] }));
  await must(phone, priya, say(chat, "ok hear me out. a social network but it's just us three", { props: { published: ago(60 * 26) } }));
  for (const [d, me] of [[laptop, tomek], [tablet, dae]] as const) await must(d, me, { do: "fetch", scope: chat });
  await must(laptop, tomek, say(chat, "so... this group chat", { props: { published: ago(60 * 26 - 2) } }));

  const game = await made(phone, priya, make("game.tictactoe", { name: "rematch!!" }));
  await must(phone, priya, say(chat, "no listen. it has GAMES", { relations: [{ rel: "contains", to: game }], props: { published: ago(60 * 26 - 3) } }));
  await must(phone, priya, { do: "verb", scope: game, verb: "join", args: { side: "o" } });
  await must(laptop, tomek, { do: "fetch", scope: chat });
  // A live reference isn't fetched with what refers to it; Tomek holds the game only once he opens it.
  await must(laptop, tomek, { do: "fetch", scope: game });
  await must(laptop, tomek, { do: "verb", scope: game, verb: "join", args: { side: "x" } });
  await must(laptop, tomek, { do: "verb", scope: game, verb: "move", args: { cell: 4 } });

  const playlist = await made(tablet, dae, make("list", { name: "roadtrip 2026 🚗", readers: [`read@${chat}`], writers: [`write@${chat}`] }));
  await must(tablet, dae, { do: "change", scope: playlist, prop: "doc", changes: [{ list: "items", push: { title: "that song from the ferry", where: "" } }] });
  await must(tablet, dae, { do: "relate", scope: chat, rel: "contains", to: playlist });

  const page = await made(phone, wren, make("page", { name: "wren's lighthouse", readers: ["*"] }));
  await must(phone, wren, { do: "edit", scope: page, prop: "body", index: 0, deleteCount: 0, insert: "the lamp turns every nine seconds. leave a note by the door if you visit." });
  await must(phone, wren, { do: "relate", scope: page, rel: "contains", to: game });

  const links = phone.linkPersonas(phone.identity(priya), phone.identity(wren), []);
  await must(phone, priya, { do: "invite", target: links, recipient: tomek, roles: ["read"] });
  const inbox = laptop.world.inboxOf(tomek);
  if (inbox === undefined) throw new DeviceError("Tomek's device doesn't know his own inbox");
  await must(laptop, tomek, { do: "fetch", scope: inbox });
  for (const invited of laptop.world.invitations(tomek)) await must(laptop, tomek, { do: "fetch", scope: invited });

  const everyday = await furnish({ phone, laptop, tablet, desktop }, { priya, wren, tomek, dae, gloria }, game, playlist);
  await must(desktop, gloria, { do: "fetch", scope: page });
  for (const [d, me] of [[phone, priya], [laptop, tomek], [tablet, dae]] as const) await d.refresh(d.identity(me));

  const known = (key: string, id: string, name: string, ...knownTo: Device[]): DirectoryEntry => ({ key, id, name, knownTo: knownTo.map((d) => d.name) });
  return {
    relay,
    devices: new Map(devices.map((d) => [d.name, d])),
    directory: {
      entries: [
        known("priya", priya, "priya ✿", phone, laptop, tablet),
        known("wren", wren, "wren 🕯️", phone, laptop, tablet, desktop),
        known("tomek", tomek, "tomek", phone, laptop, tablet),
        known("dae", dae, "dae ✏️", phone, laptop, tablet),
        known("gloria", gloria, "Gloria Mendes", desktop),
        known("groupchat", chat, "group chat (do not leave)", phone, laptop, tablet),
        known("page", page, "wren's lighthouse", phone, laptop, tablet, desktop),
        known("game", game, "rematch!!", phone, laptop),
        known("playlist", playlist, "roadtrip 2026 🚗", tablet),
        known("links", links, "priya = wren", phone, laptop),
        ...everyday.map((e) => known(e.key, e.id, e.name, ...e.knownTo)),
      ],
    },
  };
}
