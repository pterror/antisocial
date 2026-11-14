/**
 * Pictures over a real relay, through the HTTP API: an avatar uploaded to a profile and a server's
 * icon, each read by another device as the view names them and served by their bytes' hash; a
 * profile for one space whose avatar shows there in place of the being's own.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { api } from "../src/http.ts";
import type { Device } from "../src/device.ts";
import { make, presentProfile, profile } from "../src/inputs.ts";
import { profileOf, profilesIn } from "../src/views.ts";
import type { Picture } from "../src/kinds.ts";
import { fetch, net, ok, type Net, type Person } from "./helpers.ts";

let n: Net;
let alice: Person, bob: Person;
let answer: (req: Request) => Promise<Response>;
let server = "";
let aliceProfile = "";
const as = (p: Person) => `device=${encodeURIComponent(p.device.name)}&as=${p.id}`;
const upload = (who: Person, scope: string, prop: string, type: string, body: string) => answer(new Request(`http://x/api/attach?${as(who)}&scope=${scope}&prop=${prop}&type=${encodeURIComponent(type)}`, { method: "POST", body }));
const view = async <T,>(who: Person, scope: string): Promise<T> => (await (await answer(new Request(`http://x/api/view?${as(who)}&scope=${scope}&depth=0`))).json()) as T;
const blob = (who: Person, p: Picture) => answer(new Request(`http://x/api/blob?${as(who)}&scope=${p.scope}&prop=${p.prop}&blob=${p.blob}`));

const FLOWER = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><circle cx="4" cy="4" r="3" fill="#e98a6b"/></svg>`;

beforeAll(async () => {
  n = await net("alice", "bob");
  ({ alice, bob } = n.people as Record<"alice" | "bob", Person>);
  answer = api({ devices: new Map<string, Device>([[alice.device.name, alice.device], [bob.device.name, bob.device]]), directory: { entries: [] } });
  for (const p of [alice, bob]) {
    const mine = await ok(p, profile(p.id, p.id, { name: p.device.name.split("'")[0] ?? "" }));
    await ok(p, presentProfile(p.id, mine));
    if (p === alice) aliceProfile = mine;
  }
  server = await ok(alice, make("place.server", { name: "pond", readers: [bob.id], writers: [alice.id, bob.id] }));
  await n.settle();
  await fetch(bob, server);
  await fetch(bob, alice.id);
  await fetch(alice, bob.id);
});
afterAll(() => n.stop());

test("an avatar uploaded to a profile is read by another device as the view names it", async () => {
  expect(await (await upload(alice, aliceProfile, "avatar", "image/svg+xml", FLOWER)).json()).toEqual({ ok: true });
  await n.settle();
  await fetch(bob, alice.id);
  const seen = await view<{ profile: { avatar?: Picture } }>(bob, alice.id);
  expect(seen.profile.avatar).toMatchObject({ scope: aliceProfile, prop: "avatar", type: "image/svg+xml" });
  const avatar = seen.profile.avatar;
  if (avatar === undefined) throw new Error("the view names no avatar");
  const got = await blob(bob, avatar);
  expect(got.status).toBe(200);
  expect(await got.text()).toBe(FLOWER);
  // An SVG is served as its own type, sandboxed with no script or fetch, and an <img> runs none of it anyway.
  expect(got.headers.get("content-type")).toBe("image/svg+xml");
  expect(got.headers.get("content-security-policy")).toContain("sandbox");
  expect(got.headers.get("content-security-policy")).toContain("default-src 'none'");
  expect(got.headers.get("x-content-type-options")).toBe("nosniff");

  // Replaced, the old hash is no longer served from the prop, so a kept answer for it is never other bytes.
  await upload(alice, aliceProfile, "avatar", "image/svg+xml", FLOWER.replace("#e98a6b", "#5e8c4a"));
  await n.settle();
  await fetch(bob, alice.id);
  expect((await blob(bob, avatar)).status).toBe(404);
  const now = (await view<{ profile: { avatar: Picture } }>(bob, alice.id)).profile.avatar;
  expect(now.blob).not.toBe(avatar.blob);
  expect(await (await blob(bob, now)).text()).toContain("#5e8c4a");
});

test("a server's icon uploaded by its admin is read by a member's device", async () => {
  expect(await (await upload(alice, server, "icon", "image/png", "\x89PNG")).json()).toEqual({ ok: true });
  await n.settle();
  await fetch(bob, server);
  const seen = await view<{ typed: { icon?: Picture } }>(bob, server);
  expect(seen.typed.icon).toMatchObject({ scope: server, prop: "icon", type: "image/png" });
  const icon = seen.typed.icon;
  if (icon === undefined) throw new Error("the view names no icon");
  const got = await blob(bob, icon);
  expect(got.status).toBe(200);
  expect(got.headers.get("content-type")).toBe("image/png");
});

test("a file that isn't an image isn't a picture, whatever prop it's attached as", async () => {
  await upload(alice, server, "bannerImage", "text/html", "<script>alert(1)</script>");
  await n.settle();
  await fetch(bob, server);
  expect((await view<{ typed: { bannerImage?: Picture } }>(bob, server)).typed.bannerImage).toBeUndefined();
});

test("a profile for one space shows its avatar there, in place of the being's own", async () => {
  const general = await upload(bob, (await view<{ profile: { id: string } }>(bob, bob.id)).profile.id, "avatar", "image/svg+xml", FLOWER);
  expect(await general.json()).toEqual({ ok: true });
  const here = await ok(bob, profile(bob.id, server, { name: "frogking" }, server));
  await ok(bob, presentProfile(bob.id, here));
  expect(await (await upload(bob, here, "avatar", "image/svg+xml", FLOWER.replace("circle", "rect"))).json()).toEqual({ ok: true });
  await n.settle();
  await fetch(alice, server);
  await fetch(alice, bob.id);
  expect(profilesIn(alice.device, alice.who, server)[bob.id]?.avatar?.scope).toBe(here);
  expect(profileOf(alice.device, alice.who, bob.id, server).avatar?.scope).toBe(here);
  expect(profileOf(alice.device, alice.who, bob.id, null).avatar?.scope).not.toBe(here);
  expect(profileOf(alice.device, alice.who, bob.id, null).avatar).toBeDefined();
  // Without an avatar of its own, a space's profile shows the being's own there.
  await ok(bob, { do: "set", scope: here, prop: "avatar", value: null });
  await n.settle();
  await fetch(alice, server);
  expect(profileOf(alice.device, alice.who, bob.id, server).avatar?.scope).toBe(profileOf(alice.device, alice.who, bob.id, null).avatar?.scope);
  expect(profileOf(alice.device, alice.who, bob.id, server).name).toBe("frogking");
});
