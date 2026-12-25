/**
 * Makes the demo world in an empty one, as the people in it: Priya and her OC Wren, who are one
 * account, Tomek, Dae, and Gloria, who only knows Wren's page. Everything is done by acts that anyone
 * can do from the pages, none set up specially. What they do on a site is that site's `demo.ts`, in its
 * directory in `sites/`; here is who they are, and whom they know.
 *
 *   bun run ui/demo.ts [--world http://127.0.0.1:8790] [--out <file>]
 *
 * `--out` writes who can sign in and the keys of what was made, for the sign-in page (`serve.ts
 * --demo`) and for scripts.
 */
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { Client, memoryStore, newKey, type Args, type Json, type Key, type Socket } from "../client/index.ts";
import { declare, mediaArgs } from "../client/files.ts";
import { devSignIn, makePerson, type Ask } from "../client/session.ts";
import { ART } from "../src/artwork.ts";
import type { voice } from "../src/sounds.ts";
import { ago, svgFile, type Demoing, type Name, type Person, type SiteDemo } from "./demoing.ts";

export interface Demo {
  accounts: { name: string; account: string }[];
  people: Record<Name, Key>;
  places: Record<string, Key>;
}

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

  const aloud = async (p: Person, place: Key, minutesAgo: number, sound: ReturnType<typeof voice>) => {
    const file = new File([Uint8Array.from(atob(sound.base64), (c) => c.charCodeAt(0))], "voice-message.wav", { type: "audio/wav" });
    await say(p, place, minutesAgo, null, { with: [await media(p, file, { seconds: sound.duration, waveform: Array.from(atob(sound.waveform), (c) => c.charCodeAt(0) / 255) })] });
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
  for (const [p, whom] of [[priya, [tomek, dae]], [tomek, [priya, dae, wren]], [dae, [priya, tomek, wren]]] as const) for (const x of whom) await act(p, "follow", { place: x.key });
  // Priya and Tomek are friends, each having let the other in; Dae asked Priya, who hasn't answered.
  await act(priya, "approve", { person: tomek.key });
  await act(tomek, "approve", { person: priya.key });
  await act(dae, "approve", { person: priya.key });

  const d: Demoing = { people: { priya, wren, tomek, dae, gloria }, act, make, say, media, pictured, aloud };
  const places: Record<string, Key> = {};
  const sites = join(import.meta.dir, "sites");
  for (const site of readdirSync(sites).sort()) {
    const file = join(sites, site, "demo.ts");
    if (await Bun.file(file).exists()) Object.assign(places, await ((await import(file)) as { default: SiteDemo }).default(d));
  }

  for (const p of [priya, wren, tomek, dae, gloria]) await p.client.close();
  return {
    accounts: [["priya ✿ & wren 🕯️", accounts.priya], ["tomek", accounts.tomek], ["dae ✏️", accounts.dae], ["Gloria Mendes", accounts.gloria]].map(([name, a]) => ({ name: name as string, account: (a as Account).account })),
    people: { priya: priya.key, wren: wren.key, tomek: tomek.key, dae: dae.key, gloria: gloria.key },
    places,
  };
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { world: { type: "string", default: "http://127.0.0.1:8790" }, out: { type: "string" } } });
  const demo = await makeDemo(values.world);
  const text = `${JSON.stringify(demo, null, 2)}\n`;
  if (values.out === undefined) console.log(text);
  else await Bun.write(values.out, text);
}
