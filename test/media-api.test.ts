/**
 * Attachments, edits and link previews through the HTTP API, over a real relay: bytes uploaded as
 * they are and served back as their own type to another reader, an item's versions from the core's
 * op history, and previews asked of the node.
 */
import { afterAll, expect, test } from "bun:test";
import { api } from "../src/http.ts";
import type { Device } from "../src/device.ts";
import { makePreviews } from "../src/preview.ts";
import { say } from "../src/inputs.ts";
import { net, ok, type Net, type Person } from "./helpers.ts";

const person = (n: Net, name: string): Person => {
  const p = n.people[name];
  if (p === undefined) throw new Error(`no ${name}`);
  return p;
};

const page = Bun.serve({ port: 0, fetch: () => new Response(`<meta property="og:title" content="Pond Weekly">`, { headers: { "content-type": "text/html" } }) });
afterAll(() => void page.stop(true));

test("an upload attaches bytes as they are, served to other readers as their own type and name", async () => {
  const n = await net("ana", "ben");
  try {
    const ana = person(n, "ana");
    const ben = person(n, "ben");
    const answer = api({ devices: new Map<string, Device>([[ana.device.name, ana.device], [ben.device.name, ben.device]]), directory: { entries: [] }, previews: makePreviews({ allowPrivate: true }) });
    const as = (p: Person) => `device=${encodeURIComponent(p.device.name)}&as=${p.id}`;
    const room = await ok(ana, { do: "make", kind: "place.chat", in: null, props: {}, relations: [], readers: [ben.id], writers: [ana.id, ben.id], admins: [], until: null });
    const declared = [{ prop: "file:0", name: "notes from the pond.txt", type: "text/plain", size: 5, alt: "" }, { prop: "file:1", name: "clip.mp4", type: "video/mp4", size: 4, alt: "a frog" }];
    const msg = await ok(ana, say(room, "look", { props: { attachments: declared } }));

    const upload = (who: Person, prop: string, type: string, body: Uint8Array) => answer(new Request(`http://x/api/attach?${as(who)}&scope=${msg}&prop=${encodeURIComponent(prop)}&type=${encodeURIComponent(type)}`, { method: "POST", body: new Blob([new Uint8Array(body)]) }));
    expect(await (await upload(ana, "file:0", "text/plain", new TextEncoder().encode("ribbit"))).json()).toEqual({ ok: true });
    expect(await (await upload(ana, "file:1", "video/mp4", new Uint8Array([0, 0, 0, 24]))).json()).toEqual({ ok: true });
    const bad = await upload(ana, "file:2", "not a type", new Uint8Array([1]));
    expect(bad.status).toBe(400);
    await n.settle();
    expect(await ok(ben, { do: "fetch", scope: room })).toBe("");
    const refused = await upload(ben, "file:0", "text/plain", new Uint8Array([1]));
    expect(await refused.json()).toEqual({ ok: false, reason: "needs write" });

    const view = (await (await answer(new Request(`http://x/api/view?${as(ben)}&scope=${msg}&depth=1`))).json()) as { typed: { attachments: { name: string; ready: boolean }[] } };
    expect(view.typed.attachments.map((a) => [a.name, a.ready])).toEqual([["notes from the pond.txt", true], ["clip.mp4", true]]);
    const text = await answer(new Request(`http://x/api/blob?${as(ben)}&scope=${msg}&prop=file:0&name=${encodeURIComponent("notes from the pond.txt")}&download=1`));
    expect(await text.text()).toBe("ribbit");
    expect(text.headers.get("content-type")).toBe("text/plain");
    expect(text.headers.get("content-disposition")).toBe("attachment; filename*=UTF-8''notes%20from%20the%20pond.txt");
    expect(text.headers.get("x-content-type-options")).toBe("nosniff");
    const video = await answer(new Request(`http://x/api/blob?${as(ben)}&scope=${msg}&prop=file:1`));
    expect(video.headers.get("content-type")).toBe("video/mp4");
    expect([...new Uint8Array(await video.arrayBuffer())]).toEqual([0, 0, 0, 24]);
  } finally {
    await n.stop();
  }
});

test("an item's versions come from the core's history, with who set each; the view says it was edited", async () => {
  const n = await net("ana", "ben");
  try {
    const ana = person(n, "ana");
    const ben = person(n, "ben");
    const answer = api({ devices: new Map<string, Device>([[ana.device.name, ana.device], [ben.device.name, ben.device]]), directory: { entries: [] } });
    const as = (p: Person) => `device=${encodeURIComponent(p.device.name)}&as=${p.id}`;
    const posts = await ok(ana, { do: "make", kind: "posts", in: null, props: {}, relations: [], readers: ["*"], writers: [], admins: [], until: null });
    const post = await ok(ana, say(posts, "frgo facts"));
    const unedited = (await (await answer(new Request(`http://x/api/view?${as(ana)}&scope=${post}&depth=1`))).json()) as { edited?: unknown };
    expect(unedited.edited).toBeUndefined();
    await ok(ana, { do: "set", scope: post, prop: "text", value: "frog facts" });
    await ok(ana, { do: "set", scope: post, prop: "text", value: "frog facts, corrected" });
    await n.settle();
    expect(await ok(ben, { do: "fetch", scope: post })).toBe("");
    const p = (await (await answer(new Request(`http://x/api/project?${as(ben)}&fn=edits&scope=${post}&prop=text`))).json()) as { versions: { value: string; by: { id: string }; at: number }[] };
    expect(p.versions.map((v) => [v.value, v.by.id])).toEqual([["frgo facts", ana.id], ["frog facts", ana.id], ["frog facts, corrected", ana.id]]);
    const v = (await (await answer(new Request(`http://x/api/view?${as(ben)}&scope=${post}&depth=1`))).json()) as { edited: Record<string, { at: number; times: number }> };
    expect(v.edited.text?.times).toBe(2);
    expect(v.edited.text?.at).toBe(p.versions[2]?.at ?? 0);
  } finally {
    await n.stop();
  }
});

test("previews are asked of the node by a reader; a node without them says so", async () => {
  const n = await net("ana");
  try {
    const ana = person(n, "ana");
    const as = `device=${encodeURIComponent(ana.device.name)}&as=${ana.id}`;
    const devices = new Map<string, Device>([[ana.device.name, ana.device]]);
    const url = encodeURIComponent(`http://127.0.0.1:${String(page.port)}/`);
    const withPreviews = api({ devices, directory: { entries: [] }, previews: makePreviews({ allowPrivate: true }) });
    const got = (await (await withPreviews(new Request(`http://x/api/preview?${as}&url=${url}`))).json()) as { ok: boolean; preview?: { title: string } };
    expect(got.preview?.title).toBe("Pond Weekly");
    expect((await withPreviews(new Request(`http://x/api/preview?device=nobody&as=${ana.id}&url=${url}`))).status).toBe(400);
    const without = api({ devices, directory: { entries: [] } });
    expect(await (await without(new Request(`http://x/api/preview?${as}&url=${url}`))).json()).toEqual({ ok: false, reason: "this node doesn't make link previews" });
  } finally {
    await n.stop();
  }
});
