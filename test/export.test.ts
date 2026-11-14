/**
 * Download your data, as a program with a token and as the page alike: the same `gather` over the
 * same endpoints. The archive holds what the being made, with its attached bytes, and nothing it may
 * not read or that someone else made.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { signedText } from "../src/accounts/device-key.ts";
import { EXPORT_PLACES, gather, httpExportApi, unzip, zip } from "../src/export.ts";
import { serveDemo, type Running } from "../src/server.ts";
import { buildUi } from "../src/ui.ts";
import { UI_API } from "../src/ui-api.ts";

let node: Running;
let base = "";

beforeAll(async () => {
  const probe = Bun.serve({ port: 0, fetch: () => new Response() });
  const port = probe.port ?? 0;
  await probe.stop(true);
  base = `http://localhost:${String(port)}`;
  node = await serveDemo({ port, ui: await buildUi(), env: { PATH: process.env.PATH, ANNOUNCER: "off", ADMIN_SOCKET: `${process.env.XDG_RUNTIME_DIR ?? "/tmp"}/antisocial-export-${String(port)}.sock` } });
});

afterAll(async () => {
  await node.stop();
});

type Body = Record<string, unknown>;

const account = async (path: string, body: object, token: string | null = null): Promise<Body> =>
  (await (await fetch(`${base}/account/api/${path}`, { method: "POST", headers: { "content-type": "application/json", ...(token === null ? {} : { authorization: `Bearer ${token}` }) }, body: JSON.stringify(body) })).json()) as Body;

async function join(entry: { setup?: string; invite?: string }, name: string): Promise<{ token: string; being: string }> {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
  const challenge = String((await account("device-key/challenge", {})).challenge);
  const signature = Buffer.from(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, new TextEncoder().encode(signedText(base, challenge)))).toString("base64url");
  const joined = await account("device-key", { publicKey: await crypto.subtle.exportKey("jwk", pair.publicKey), challenge, signature, signup: { name, ...entry }, bearer: true });
  expect(joined.ok).toBe(true);
  const limited = await account("tokens/make", { label: "export", beings: [String(joined.being)] }, String(joined.token));
  return { token: String(limited.token), being: String(joined.being) };
}

const node$ = (being: string, token: string) => {
  const q = (extra: Record<string, string> = {}) => new URLSearchParams({ device: "this node", as: being, api: String(UI_API.speaks), ...extra }).toString();
  const headers = { authorization: `Bearer ${token}` };
  return {
    act: async (action: object) => (await (await fetch(`${base}/api/act?${q()}`, { method: "POST", headers, body: JSON.stringify(action) })).json()) as { ok: boolean; made?: string },
    attach: async (scope: string, bytes: Uint8Array<ArrayBuffer>, type: string) => (await (await fetch(`${base}/api/attach?${q({ scope, prop: "file0", type })}`, { method: "POST", headers, body: bytes })).json()) as { ok: boolean },
  };
};

const things = (files: { path: string; bytes: Uint8Array }[]) => JSON.parse(new TextDecoder().decode(files.find((f) => f.path === "data/things.json")?.bytes)) as { id: string; kind: string; props: Record<string, unknown>; files: Record<string, string> }[];

test("a program exports its being's things and files with its token, and none of another's", async () => {
  const setup = node.setupLink;
  if (setup == null) throw new Error("the demo node started with an owner");
  const owner = await join({ setup: new URL(setup).hash.slice("#setup=".length) }, "exporter");
  const invite = await account("invite", { as: owner.being }, owner.token);
  const other = await join({ invite: String(invite.token) }, "someone else");
  const me = node$(owner.being, owner.token);
  const them = node$(other.being, other.token);

  const posts = String((await me.act({ do: "make", kind: "posts", props: {}, readers: ["*"] })).made);
  expect((await me.act({ do: "set", scope: owner.being, prop: "posts", value: posts })).ok).toBe(true);
  const said = String((await me.act({ do: "make", kind: "message", in: posts, props: { text: "exported words", attachments: [{ prop: "file0", name: "note.txt", type: "text/plain", size: 5 }] }, readers: [`read@${posts}`], writers: [`read@${posts}`] })).made);
  expect((await me.attach(said, new TextEncoder().encode("hello"), "text/plain")).ok).toBe(true);
  // Someone else's reply on it, and their own private place: neither is the exporter's.
  await them.act({ do: "fetch", scope: posts });
  expect((await them.act({ do: "make", kind: "message", in: said, props: { text: "a reply that isn't yours" }, readers: [`read@${said}`] })).ok).toBe(true);
  expect((await them.act({ do: "make", kind: "posts", props: { name: "private" }, readers: [] })).ok).toBe(true);
  expect((await me.act({ do: "make", kind: "mark", in: said, props: { like: 1 }, readers: [`read@${said}`] })).ok).toBe(true);

  const archive = await gather(httpExportApi(base, { device: "this node", as: owner.being }, owner.token), owner.being, { places: EXPORT_PLACES, most: 5000 });
  const files = unzip(zip(archive.files));
  expect(files.map((f) => f.path)).toContain("README.md");
  const list = things(files);
  const words = list.find((t) => t.id === said);
  expect(words?.props.text).toBe("exported words");
  expect(list.some((t) => t.kind === "mark" && t.props.like === 1)).toBe(true);
  expect(list.some((t) => t.id === posts)).toBe(true);
  expect(list.some((t) => t.props.text === "a reply that isn't yours" || t.props.name === "private")).toBe(false);
  const path = words?.files.file0;
  expect(path).toBe(`files/${said}/file0-note.txt`);
  expect(new TextDecoder().decode(files.find((f) => f.path === path)?.bytes)).toBe("hello");

  // The token reaches its being only.
  expect(await gather(httpExportApi(base, { device: "this node", as: other.being }, owner.token), other.being, { places: EXPORT_PLACES, most: 50 }).then(() => "", (e: unknown) => String(e))).toContain("403");
});

test("the page's export as a demo person holds what they made and nothing they can't read", async () => {
  const dir = (await (await fetch(`${base}/api/devices?api=${String(UI_API.speaks)}`)).json()) as { directory: { key: string; id: string }[] };
  const id = (k: string) => dir.directory.find((e) => e.key === k)?.id ?? "";
  const archive = await gather(httpExportApi(base, { device: "dae's tablet", as: id("dae") }), id("dae"), { places: EXPORT_PLACES, most: 20000 });
  const list = things(archive.files);
  const texts = list.map((t) => t.props.text).filter((x): x is string => typeof x === "string");
  expect(texts).toContain("day 317. tried to draw a heron. it's a leaf now. we move");
  expect(texts).toContain("me if it doesn't rain");
  // Priya's words to Tomek in their DM, and her notes, aren't dae's and aren't hers to read.
  expect(texts).not.toContain("did you see dae's heron");
  expect(texts).not.toContain("tree frogs: suction feet. dae was right");
  expect(list.some((t) => t.kind === "mark")).toBe(true);
  expect(archive.attached).toBeGreaterThan(0);
  expect(archive.stopped).toBe(false);
});

test("an export holds the person's pages as a markdown folder, each block's type written as its markdown", async () => {
  const dir = (await (await fetch(`${base}/api/devices?api=${String(UI_API.speaks)}`)).json()) as { directory: { key: string; id: string }[] };
  const priya = dir.directory.find((e) => e.key === "priya")?.id ?? "";
  const archive = await gather(httpExportApi(base, { device: "priya's phone", as: priya }), priya, { places: EXPORT_PLACES, most: 20000 });
  const note = new TextDecoder().decode(archive.files.find((f) => f.path === "notes/to read.md")?.bytes);
  expect(note).toBe("## papers\n\n- [x] that local-first paper tomek sent\n- [ ] the CRDT survey dae keeps quoting\n\n## books\n\n1. The Frog Book\n2. Small Networks\n\n> read slower than you think\n");
  const todo = things(archive.files).find((t) => t.props.text === "that local-first paper tomek sent");
  expect(todo?.props).toMatchObject({ type: "to-do", checked: true });
});
