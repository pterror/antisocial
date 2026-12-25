/** What somebody may see is there for them as soon as they may, though the server said no when they first asked. Needs what `server.ts` needs. */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import * as Y from "yjs";
import { newKey, type Client, type Key, type Opened } from "../../client/index.ts";
import { openText } from "../../client/text.ts";
import { CLEANUP_MS, canRun, someone, startServer, until, type Server, type Someone, type Wire } from "./server.ts";

setDefaultTimeout(40_000);

describe.skipIf(!canRun)("a right that comes", () => {
  let server: Server;
  let ana: Someone & { wire: () => Wire };
  let ben: Someone & { wire: () => Wire };
  let a: Client;
  let b: Client;
  let room: Key;
  const ok = async (c: Client, act: string, args: Parameters<Client["act"]>[1]) => {
    const o = await c.act(act, args).done;
    if (!o.ok) throw new Error(`${act}: ${o.why}`);
  };
  const refused = async (v: Opened) => { await until(() => v.state === "refused", `${v.name} is refused`, 10_000); };
  const comes = async (v: Opened) => { await until(() => v.state === "ready" && v.refusal === null && v.ids.length > 0, `${v.name} is there`, 15_000); };

  beforeAll(async () => {
    server = await startServer();
    [ana, ben] = await Promise.all([someone(server, "Ana"), someone(server, "Ben")]);
    [a, b] = [ana.client(), ben.client()];
    room = newKey();
    await ok(a, "create_community", { name: "Room", open: true, key: room });
    await ok(b, "join_in", { place: room });
  }, 60_000);
  afterAll(async () => {
    await Promise.all([a.close(), b.close()]);
    await server.close();
  }, CLEANUP_MS);

  test("a private page, once they're let in", async () => {
    await ok(a, "say", { place: ana.person, text: "for a few" });
    await ok(a, "go_private", { yes: true });
    const posts = b.open("place", { place: ana.person });
    const who = b.open("person", { person: ana.person });
    await refused(posts);
    await ok(b, "follow", { place: ana.person });
    await until(() => who.rows.get(who.ids[0] ?? "")?.i_follow === true, "it's asked for");
    expect(posts.state).toBe("refused");
    await ok(a, "approve", { person: ben.person });
    await comes(posts);
    posts.close();
    who.close();
  });

  test("whether one's own page is private is what the server says, at once and after", async () => {
    const mine = a.open("person", { person: ana.person });
    const is = () => mine.rows.get(mine.ids[0] ?? "")?.private;
    await until(() => is() === true, "it's private");
    const open = a.act("go_private", { yes: false });
    expect(is()).toBe(false);
    await open.done;
    await until(() => a.waiting === 0, "it's answered");
    await Bun.sleep(300);
    expect(is()).toBe(false);
    // Done elsewhere, by another program of theirs.
    const other = ana.client();
    await ok(other, "go_private", { yes: true });
    await until(() => is() === true, "it's heard here", 10_000);
    await ok(other, "go_private", { yes: false });
    await other.close();
    mine.close();
  });

  test("a place and a text opened to them with nothing else said about it, the text from its start", async () => {
    const [place, thing] = [newKey(), newKey()];
    await ok(a, "create_channel", { place: room, name: "shut", only: ana.person, key: place });
    await ok(a, "say", { place, text: "in there", key: thing });
    const posts = b.open("place", { place });
    const text = b.open("text", { thing });
    const written = () => {
      const doc = new Y.Doc();
      for (const r of text.rows.values()) if (typeof r.edit === "string") Y.applyUpdate(doc, Uint8Array.from(atob(r.edit), (c) => c.charCodeAt(0)));
      return JSON.stringify([...doc.share.keys()].map((k) => doc.getText(k).toJSON()));
    };
    const page = openText(a, thing, true);
    await page.ready;
    page.body.insert(0, "first ");
    await until(() => a.waiting === 0, "it's written");
    await Promise.all([refused(posts), refused(text)]);
    await ok(a, "allow", { thing: place, act: "see", stand: "self", who: ben.person });
    await comes(posts);
    await until(() => written().includes("first "), "its text is there", 15_000);
    // Taken away and given again, it's as it is then.
    await ok(a, "allow", { thing: place, act: "see", stand: "self", who: ben.person, yes: false });
    await Promise.all([refused(posts), refused(text)]);
    await ok(a, "say", { place, text: "meanwhile" });
    page.body.insert(0, "second ");
    await until(() => a.waiting === 0, "it's written");
    await ok(a, "allow", { thing: place, act: "see", stand: "self", who: ben.person });
    await until(() => posts.ids.length === 2, "both are there", 15_000);
    await until(() => written().includes("second first "), "all of its text is there", 15_000);
    posts.close();
    text.close();
    page.close();
  });
});
