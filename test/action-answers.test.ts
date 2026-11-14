/** Every endpoint a person acts through answers a failure as `{ ok: false, reason }`, whatever the failure. */
import { expect, test } from "bun:test";
import { api } from "../src/http.ts";
import type { Device } from "../src/device.ts";
import { net, ok } from "./helpers.ts";

test("refusals, bad requests and unknown names are answered with a reason", async () => {
  const n = await net("ana", "ben");
  try {
    const ana = n.people.ana;
    const ben = n.people.ben;
    if (ana === undefined || ben === undefined) throw new Error("no people");
    const answer = api({ devices: new Map<string, Device>([[ana.device.name, ana.device], [ben.device.name, ben.device]]), directory: { entries: [] } });
    const ask = async (path: string, init?: RequestInit) => {
      const r = await answer(new Request(`http://x${path}`, init));
      return { status: r.status, body: (await r.json()) as Record<string, unknown> };
    };
    const as = (p: { device: Device; id: string }) => `device=${encodeURIComponent(p.device.name)}&as=${p.id}`;
    const post = (who: { device: Device; id: string }, body: unknown) => ask(`/api/act?${as(who)}`, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) });

    const list = await ok(ana, { do: "make", kind: "list", in: null, props: { name: "Songs" }, relations: [], readers: ["*"], writers: [], admins: [], until: null });
    await n.settle();
    expect((await post(ben, { do: "fetch", scope: list })).body).toEqual({ ok: true });
    const refused = await post(ben, { do: "set", scope: list, prop: "name", value: "Mine" });
    expect(refused.status).toBe(200);
    expect(refused.body.ok).toBe(false);
    expect(refused.body.reason).toBe("needs write");

    const reasoned = (r: { status: number; body: Record<string, unknown> }, status: number) => {
      expect(r.status).toBe(status);
      expect(r.body.ok).toBe(false);
      expect(typeof r.body.reason).toBe("string");
      expect(String(r.body.reason)).not.toBe("");
    };
    reasoned(await post(ben, "{not json"), 400);
    reasoned(await post(ben, { do: "nothing" }), 400);
    reasoned(await post(ben, { do: "attach", scope: list, prop: "image", base64: "not base64!", type: "image/png" }), 400);
    reasoned(await post(ben, { do: "set", scope: "nowhere", prop: "name", value: "x" }), 200);
    reasoned(await ask(`/api/act?device=nobody&as=${ben.id}`, { method: "POST", body: "{}" }), 400);
    reasoned(await ask(`/api/act?${as(ben)}`), 405);
    reasoned(await ask(`/api/invite?${as(ben)}`, { method: "POST", body: JSON.stringify({ scope: list }) }), 404);
    reasoned(await ask(`/api/meet?device=${encodeURIComponent(ben.device.name)}&with=nobody`, { method: "POST" }), 400);
    expect((await ask(`/api/view?device=nobody&as=${ben.id}&scope=${list}`)).body).toEqual({ error: "no device nobody" });
    // Asking for no things is answered with none; leaving the ids out is a bad request.
    const none = await answer(new Request(`http://x/api/things?${as(ben)}&ids=`));
    expect([none.status, await none.json()]).toEqual([200, []]);
    expect((await ask(`/api/things?${as(ben)}`)).status).toBe(400);
  } finally {
    await n.stop();
  }
});
