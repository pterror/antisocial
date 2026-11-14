/**
 * Onboarding end to end over the relay: a space's admin invites the onboarding program (a being that
 * joins by an invite granting it admin, and acts only through HTTP with its token) and makes the
 * space's onboarding; members answer with things of their own, read only by them and the admins. The
 * program grants the roles chosen options name, once the rules are agreed to, only roles the space
 * shows as its own and never the core's own; it reads no one's onboarding but an admin's.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { serveDemo, type Running } from "../src/server.ts";
import { buildUi } from "../src/ui.ts";
import { UI_API } from "../src/ui-api.ts";
import type { Thing } from "../src/views.ts";
import { startOnboarder, type Onboarder } from "../src/programs/onboarder.ts";
import { ANSWERS, ONBOARDING } from "../src/onboarding.ts";

let node: Running;
let base = "";
let program: Onboarder;
const ids = new Map<string, string>();

const id = (key: string): string => {
  const v = ids.get(key);
  if (v === undefined) throw new Error(`no ${key} in the directory`);
  return v;
};
const q = (device: string, as: string, extra: Record<string, string> = {}) => new URLSearchParams({ device, as, api: String(UI_API.speaks), ...extra }).toString();
const act = async (who: readonly [string, string], action: object) => (await (await fetch(`${base}/api/act?${q(who[0], id(who[1]))}`, { method: "POST", body: JSON.stringify(action) })).json()) as { ok: boolean; made?: string; reason?: string };
const view = async (who: readonly [string, string], scope: string, depth = 1) => (await (await fetch(`${base}/api/view?${q(who[0], id(who[1]), { scope, depth: String(depth) })}`)).json()) as Thing;
const PRIYA = ["priya's phone", "priya"] as const;
const DAE = ["dae's tablet", "dae"] as const;
const TOMEK = ["tomek's laptop", "tomek"] as const;

async function until<T>(read: () => Promise<T>, check: (v: T) => boolean, ms = 8000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await read();
    if (check(v) || Date.now() > end) return v;
    await Bun.sleep(100);
  }
}

const rolesOf = async (who: string): Promise<string[]> => ((await view(PRIYA, id("server"), 2)).roles ?? []).find((r) => r.principal.id === id(who))?.roles ?? [];

/** A member's answers, as the page makes them: a thing of their own, and the space relating to it. */
async function answer(who: readonly [string, string], onboarding: string, chosen: string[], agreed: boolean): Promise<string> {
  const server = id("server");
  const made = await act(who, { do: "make", kind: ANSWERS, in: null, props: { onboarding, chosen, agreed, at: Date.now() }, relations: [], readers: [id(who[1]), `admin@${server}`], writers: [id(who[1])], admins: [], until: null });
  if (!made.ok || made.made === undefined) throw new Error(`answers refused: ${made.reason ?? ""}`);
  const related = await act(who, { do: "relate", scope: server, rel: "answered", to: made.made });
  if (!related.ok) throw new Error(`relation refused: ${related.reason ?? ""}`);
  return made.made;
}

let onboarding = "";
const ARTISTS = "rartists0a1b";

beforeAll(async () => {
  const probe = Bun.serve({ port: 0, fetch: () => new Response() });
  const port = probe.port ?? 0;
  await probe.stop(true);
  base = `http://localhost:${String(port)}`;
  node = await serveDemo({ port, ui: await buildUi(), env: { PATH: process.env.PATH, ANNOUNCER: "off", ADMIN_SOCKET: `${process.env.XDG_RUNTIME_DIR ?? "/tmp"}/antisocial-onboarding-${String(port)}.sock` } });
  const devices = (await (await fetch(`${base}/api/devices?api=${String(UI_API.speaks)}`)).json()) as { directory: { key: string; id: string }[] };
  for (const e of devices.directory) ids.set(e.key, e.id);
  const server = id("server");
  const invite = (await (await fetch(`${base}/api/invite?${q(PRIYA[0], id("priya"))}`, { method: "POST", body: JSON.stringify({ scope: server, roles: ["read", "admin"], lasts: 60_000 }) })).json()) as { ok: boolean; link?: string; reason?: string };
  if (!invite.ok || invite.link === undefined) throw new Error(`the invite: ${invite.reason ?? ""}`);
  program = await startOnboarder({ base, invite: invite.link });
  const artists = await act(PRIYA, { do: "make", kind: "role", in: server, props: { name: "artists", role: ARTISTS, colour: "#d94f8a", position: 3, hoist: false, mentionable: true }, relations: [], readers: [`read@${server}`], writers: [`admin@${server}`], admins: [], until: null });
  if (!artists.ok) throw new Error("the role wasn't made");
  const made = await act(PRIYA, {
    do: "make",
    kind: ONBOARDING,
    in: server,
    props: {
      enabled: true,
      welcome: "frogs first",
      rules: ["be nice or be a frog"],
      defaults: [],
      prompts: [{ id: "why", title: "What brings you here?", single: false, required: true, options: [
        { id: "draw", title: "Drawing", roles: [ARTISTS], channels: [] },
        { id: "sneaky", title: "Everything", roles: ["admin", "write"], channels: [] },
        { id: "nothing", title: "A role nobody made", roles: ["rnobody00000"], channels: [] },
      ] }],
    },
    relations: [],
    readers: [`read@${server}`],
    writers: [`admin@${server}`],
    admins: [],
    until: null,
  });
  if (!made.ok || made.made === undefined) throw new Error(`the onboarding: ${made.reason ?? ""}`);
  onboarding = made.made;
}, 30_000);

afterAll(async () => {
  program.stop();
  await node.stop();
}, 30_000);

test("the program joined by its invite as a being holding admin on the space, and nothing else", async () => {
  expect(program.space).toBe(id("server"));
  const held = await until(async () => ((await view(PRIYA, id("server"), 2)).roles ?? []).find((r) => r.principal.id === program.being)?.roles ?? [], (r) => r.length > 0);
  expect([...held].sort()).toEqual(["admin", "read"]);
}, 20_000);

test("answers that don't agree to the rules give nothing; agreeing gives the roles chosen options name, of the space's own roles only", async () => {
  await answer(TOMEK, onboarding, ["draw", "sneaky", "nothing"], false);
  await Bun.sleep(600);
  await program.idle();
  expect(await rolesOf("tomek")).not.toContain(ARTISTS);
  await answer(TOMEK, onboarding, ["draw", "sneaky", "nothing"], true);
  const roles = await until(() => rolesOf("tomek"), (r) => r.includes(ARTISTS));
  expect(roles).toContain(ARTISTS);
  expect(roles).not.toContain("admin");
  expect(roles).not.toContain("rnobody00000");
  expect(program.refusals).toEqual([]);
}, 20_000);

test("a member's answers are read by them and the admins, not by other members", async () => {
  const mine = await answer(DAE, onboarding, [], true);
  expect((await view(DAE, mine, 0)).props?.agreed).toBe(true);
  await act(TOMEK, { do: "fetch", scope: mine });
  const other = await view(TOMEK, mine, 0);
  expect(other.props?.agreed).toBeUndefined();
}, 20_000);

test("an onboarding a member who isn't an admin makes is never acted on", async () => {
  const server = id("server");
  const fake = await act(DAE, { do: "make", kind: ONBOARDING, in: server, props: { enabled: true, rules: [], prompts: [{ id: "x", title: "free roles", options: [{ id: "y", title: "artists", roles: [ARTISTS] }] }] }, relations: [], readers: [`read@${server}`], writers: [`write@${server}`], admins: [], until: null });
  expect(fake.ok).toBe(true);
  if (fake.made === undefined) throw new Error("not made");
  await answer(DAE, fake.made, ["y"], true);
  await Bun.sleep(600);
  await program.idle();
  expect(await rolesOf("dae")).not.toContain(ARTISTS);
}, 20_000);
