/**
 * Drives the prototype at platform sizes and prints what each step costs: making the load, the relay
 * taking it, a device fetching it, and the reads the UI makes. Sizes come from SIZES (comma list) or
 * the defaults per scenario; SCENARIOS picks scenarios (chat, likes, vault, fanout).
 *
 *   nix develop -c bun run scripts/bench.ts
 *   SCENARIOS=chat SIZES=1000,100000 nix develop -c bun run scripts/bench.ts
 *
 * A step that runs past BUDGET_MS (default 20000) stops between items and is reported as at least
 * that long with how far it got; nothing is extrapolated.
 */
import { Device, beingOf } from "../src/device.ts";
import type { Identity } from "../src/core.ts";
import { startRelay } from "../src/relay.ts";
import { api } from "../src/http.ts";
import { encode, decode as decodeMessage, Kind } from "../src/protocol.ts";
import { cast, channel, likedPost, Loader, vault } from "./load.ts";

const BUDGET = Number(process.env.BUDGET_MS ?? 20000);
const only = (process.env.SCENARIOS ?? "chat,likes,vault,fanout").split(",");
const sizesFor = (fallback: number[]): number[] => (process.env.SIZES ? process.env.SIZES.split(",").map(Number) : fallback);

interface Row {
  scenario: string;
  size: number;
  step: string;
  ms: number;
  note?: string;
}
const rows: Row[] = [];
const report = (r: Row) => {
  rows.push(r);
  console.log(`${r.scenario.padEnd(7)} ${String(r.size).padStart(9)}  ${r.step.padEnd(34)} ${r.ms.toFixed(2).padStart(11)} ms  ${r.note ?? ""}`);
};

const time = async <T>(fn: () => T | Promise<T>): Promise<{ ms: number; value: T }> => {
  const t = performance.now();
  const value = await fn();
  return { ms: performance.now() - t, value };
};

const mb = () => `${(process.memoryUsage().rss / 2 ** 20).toFixed(0)} MB rss`;

/** One relay, a loader pushing to it, and one reading device with one being. */
async function setup() {
  const relay = startRelay();
  const loader = new Loader();
  await loader.connect(relay.url);
  const reader = new Device("reader");
  await reader.connect(relay.url);
  const me = reader.makeBeing("reader");
  await reader.settle();
  const devices = new Map([["reader", reader]]);
  const http = api({ devices, directory: { entries: [] } });
  const get = async (path: string, params: Record<string, string | number>) => {
    const q = new URLSearchParams({ device: "reader", as: beingOf(me) });
    for (const [k, v] of Object.entries(params)) q.set(k, String(v));
    const res = await http(new Request(`http://bench${path}?${q.toString()}`));
    const body = await res.text();
    if (!res.ok) throw new Error(`${path}: ${body}`);
    return body;
  };
  return {
    relay,
    loader,
    reader,
    me,
    get,
    stop: async () => {
      loader.close();
      reader.close();
      await relay.stop();
    },
  };
}

type Env = Awaited<ReturnType<typeof setup>>;

async function load(env: Env, scenario: string, size: number, make: () => string): Promise<string> {
  const made = await time(make);
  report({ scenario, size, step: "make (loader, signing)", ms: made.ms });
  const pushed = await time(() => env.loader.push());
  report({ scenario, size, step: "relay ingest", ms: pushed.ms, note: `${String(pushed.value)} ops, ${((pushed.ms * 1000) / pushed.value).toFixed(1)} µs/op, ${mb()}` });
  return made.value;
}

async function fetchAndRead(env: Env, scenario: string, size: number, scope: string, reads: { step: string; path: string; params: Record<string, string | number> }[]) {
  const fetched = await time(() => env.reader.fetch(scope, env.me));
  report({ scenario, size, step: "device fetch", ms: fetched.ms, note: `${String(env.reader.world.heldScopes().length)} scopes held` });
  for (const r of reads) {
    try {
      const got = await time(() => env.get(r.path, r.params));
      report({ scenario, size, step: r.step, ms: got.ms, note: `${(got.value.length / 1024).toFixed(1)} KB` });
    } catch (e) {
      report({ scenario, size, step: r.step, ms: BUDGET, note: `stopped: ${e instanceof Error ? e.message.slice(0, 80) : String(e)}` });
    }
  }
}

async function chat(size: number) {
  const env = await setup();
  const people = cast(env.loader, 50);
  const chan = await load(env, "chat", size, () => channel(env.loader, people, size));
  await fetchAndRead(env, "chat", size, chan, [
    { step: "open channel (items, depth 2)", path: "/api/project", params: { fn: "items", scope: chan, depth: 2 } },
    { step: "open channel (page of 50)", path: "/api/project", params: { fn: "page", scope: chan, n: 50, depth: 2 } },
    { step: "view channel (depth 1)", path: "/api/view", params: { scope: chan, depth: 1 } },
  ]);
  const listed = env.relay.world.newestIn(chan, size);
  const deep = listed[Math.max(0, size - 51)];
  if (deep !== undefined) {
    const got = await time(() => env.get("/api/project", { fn: "page", scope: chan, after: deep, n: 50, depth: 2 }));
    const ids = (JSON.parse(got.value) as { ids: string[] }).ids.length;
    report({ scenario: "chat", size, step: "oldest page (cursor at the end)", ms: got.ms, note: `${String(ids)} items, ${(got.value.length / 1024).toFixed(1)} KB` });
  }
  const listing = await time(() => env.relay.world.newestIn(chan, size).length);
  report({ scenario: "chat", size, step: "core newestIn(all) on the relay", ms: listing.ms });
  await env.stop();
}

async function likes(size: number) {
  const env = await setup();
  const people = cast(env.loader, Math.min(size, 5000));
  const post = await load(env, "likes", size, () => likedPost(env.loader, people, size));
  await fetchAndRead(env, "likes", size, post, [{ step: "view post (tally likes)", path: "/api/view", params: { scope: post, depth: 1 } }]);
  await env.stop();
}

async function notes(size: number) {
  const env = await setup();
  const [owner] = cast(env.loader, 1);
  if (!owner) throw new Error("no owner");
  const root = await load(env, "vault", size, () => vault(env.loader, owner, size, 3));
  const first = env.loader.world.newestIn(root, size).at(-1) ?? root;
  await fetchAndRead(env, "vault", size, root, [
    { step: "page tree (held pages, depth 0)", path: "/api/project", params: { fn: "held", kind: "page", depth: 0 } },
    { step: "backlinks of one page", path: "/api/project", params: { fn: "backlinks", scope: first, depth: 0 } },
    { step: "link graph", path: "/api/project", params: { fn: "graph", scope: root, kind: "page", rel: "links", depth: 0 } },
  ]);
  await env.stop();
}

/** One post forwarded to `size` subscribers of a public container, each its own WebSocket. */
async function fanout(size: number) {
  const env = await setup();
  const [author] = cast(env.loader, 1);
  if (!author) throw new Error("no author");
  const outbox = env.loader.make(author, "place.chat", { props: { name: "posts" }, readers: ["*"], writers: ["*"] });
  await env.loader.push();
  const followers: WebSocket[] = [];
  let received = 0;
  let allIn: () => void = () => undefined;
  const subscribeAll = await time(async () => {
    const keys = new Device("keys");
    for (let i = 0; i < size; i++) {
      const ws = new WebSocket(env.relay.url);
      ws.binaryType = "arraybuffer";
      await new Promise<void>((resolve) => {
        ws.onopen = () => {
          resolve();
        };
      });
      const proof = keys.world.proveSession(keys.world.newKey());
      await new Promise<void>((resolve) => {
        ws.onmessage = (ev: MessageEvent<ArrayBuffer>) => {
          const m = decodeMessage(new Uint8Array(ev.data));
          if (m.kind === Kind.forward) {
            if (++received === size) allIn();
            return;
          }
          resolve();
        };
        ws.send(encode({ kind: Kind.subscribe, id: 1, header: { scope: outbox, proof, heads: [] }, body: new Uint8Array() }));
      });
      followers.push(ws);
    }
  });
  report({ scenario: "fanout", size, step: "subscribe followers", ms: subscribeAll.ms, note: mb() });
  const done = new Promise<void>((resolve) => {
    allIn = resolve;
  });
  const post = env.loader.make(author, "message", { in: outbox, props: { text: "hello" }, readers: [`read@${outbox}`] });
  const delivered = await time(async () => {
    env.loader.pushItem(post, outbox);
    await done;
  });
  report({ scenario: "fanout", size, step: "one post to every follower", ms: delivered.ms, note: `${((delivered.ms * 1000) / size).toFixed(1)} µs/follower` });
  for (const ws of followers) ws.close();
  await env.stop();
}

const scenarios: Record<string, { run: (n: number) => Promise<void>; sizes: number[] }> = {
  chat: { run: chat, sizes: [1000, 10000, 100000] },
  likes: { run: likes, sizes: [1000, 10000, 100000] },
  vault: { run: notes, sizes: [1000, 10000, 50000] },
  fanout: { run: fanout, sizes: [100, 1000, 5000] },
};

for (const name of only) {
  const s = scenarios[name];
  if (!s) throw new Error(`no scenario ${name}`);
  for (const size of sizesFor(s.sizes)) await s.run(size);
}

if (process.env.OUT) await Bun.write(process.env.OUT, JSON.stringify(rows, null, 2));
export type { Identity };
