/**
 * The test world, after the spike's: alice and her OC mira on one phone with separate keys, bob and
 * carol on their own devices, and dave, who knows only mira's page. A chat, a page, a game and a
 * playlist are made with the same generic actions anyone can use from the UI, none set up specially.
 */
import { perform, type Action } from "./actions.ts";
import { make, say } from "./inputs.ts";
import { beingOf, Device, DeviceError } from "./device.ts";
import { startRelay, type Relay } from "./relay.ts";

export interface Directory {
  /** Ids people would have been given out of band (a link, a QR code). Nothing here is shared state. */
  entries: { id: string; name: string; knownTo: string[] }[];
}

export interface Scenario {
  relay: Relay;
  devices: Map<string, Device>;
  directory: Directory;
}

async function must(device: Device, as: string, action: Action): Promise<string | undefined> {
  const out = await perform(device, as, action);
  if (!out.ok) throw new DeviceError(`setting up the world: ${action.do} by ${device.name} failed: ${out.reason}`);
  await device.settle();
  return out.made;
}

async function made(device: Device, as: string, action: Action): Promise<string> {
  const id = await must(device, as, action);
  if (id === undefined) throw new DeviceError(`setting up the world: ${action.do} made nothing`);
  return id;
}

export async function buildWorld(port = 0): Promise<Scenario> {
  const relay = startRelay(port);
  const phone = new Device("alice's phone");
  const laptop = new Device("bob's laptop");
  const tablet = new Device("carol's tablet");
  const desktop = new Device("dave's desktop");
  const devices = [phone, laptop, tablet, desktop];
  await Promise.all(devices.map((d) => d.connect(relay.url)));

  const alice = beingOf(phone.makeBeing("alice"));
  const mira = beingOf(phone.makeBeing("mira"));
  const bob = beingOf(laptop.makeBeing("bob"));
  const carol = beingOf(tablet.makeBeing("carol"));
  const dave = beingOf(desktop.makeBeing("dave"));
  await Promise.all(devices.map((d) => d.settle()));

  // The friend group knows each other's ids; nobody but alice knows mira is alice.
  for (const [d, me, others] of [
    [phone, alice, [bob, carol]],
    [laptop, bob, [alice, carol, mira]],
    [tablet, carol, [alice, bob, mira]],
    [desktop, dave, [mira]],
  ] as const) {
    for (const o of others) await must(d, me, { do: "fetch", scope: o });
  }

  const chat = await made(phone, alice, make("place.chat", { name: "the group", readers: [bob, carol], writers: [alice, bob, carol] }));
  await must(phone, alice, say(chat, "ok so what if twitter but only us"));
  for (const [d, me] of [[laptop, bob], [tablet, carol]] as const) await must(d, me, { do: "fetch", scope: chat });
  await must(laptop, bob, say(chat, "an antisocial network"));

  const game = await made(phone, alice, make("game.tictactoe", { name: "noughts" }));
  await must(phone, alice, say(chat, "anyone?", { relations: [{ rel: "contains", to: game }] }));
  await must(phone, alice, { do: "verb", scope: game, verb: "join", args: { side: "o" } });
  await must(laptop, bob, { do: "fetch", scope: chat });
  // A live reference isn't fetched with what refers to it; bob holds the game only once he opens it.
  await must(laptop, bob, { do: "fetch", scope: game });
  await must(laptop, bob, { do: "verb", scope: game, verb: "join", args: { side: "x" } });
  await must(laptop, bob, { do: "verb", scope: game, verb: "move", args: { cell: 4 } });

  const playlist = await made(tablet, carol, make("list", { name: "songs for the drive", readers: [`read@${chat}`], writers: [`write@${chat}`] }));
  await must(tablet, carol, { do: "change", scope: playlist, prop: "doc", changes: [{ list: "items", push: { title: "a song", where: "https://example.invalid/song" } }] });
  await must(tablet, carol, { do: "relate", scope: chat, rel: "contains", to: playlist });

  const page = await made(phone, mira, make("page", { name: "mira's corner", readers: ["*"] }));
  await must(phone, mira, { do: "edit", scope: page, prop: "body", index: 0, deleteCount: 0, insert: "welcome to my corner of the web. under construction forever." });
  await must(phone, mira, { do: "relate", scope: page, rel: "contains", to: game });

  const links = phone.linkPersonas(phone.identity(alice), phone.identity(mira), []);
  await must(phone, alice, { do: "invite", target: links, recipient: bob, roles: ["read"] });
  const bobsInbox = laptop.world.inboxOf(bob);
  if (bobsInbox === undefined) throw new DeviceError("bob's device doesn't know his own inbox");
  await must(laptop, bob, { do: "fetch", scope: bobsInbox });
  for (const invited of laptop.world.invitations(bob)) await must(laptop, bob, { do: "fetch", scope: invited });

  await must(desktop, dave, { do: "fetch", scope: page });
  for (const [d, me] of [[phone, alice], [laptop, bob], [tablet, carol]] as const) await d.refresh(d.identity(me));

  const known = (id: string, name: string, ...knownTo: Device[]) => ({ id, name, knownTo: knownTo.map((d) => d.name) });
  return {
    relay,
    devices: new Map(devices.map((d) => [d.name, d])),
    directory: {
      entries: [
        known(alice, "alice", phone, laptop, tablet),
        known(mira, "mira", phone, laptop, tablet, desktop),
        known(bob, "bob", phone, laptop, tablet),
        known(carol, "carol", phone, laptop, tablet),
        known(dave, "dave", desktop),
        known(chat, "the group (chat)", phone, laptop, tablet),
        known(page, "mira's corner (page)", phone, laptop, tablet, desktop),
        known(game, "noughts (game)", phone, laptop),
        known(playlist, "songs for the drive (list)", tablet),
        known(links, "alice = mira (links)", phone, laptop),
      ],
    },
  };
}
