/**
 * Link previews at the node's edge, against a fixture server on this machine: nothing here calls
 * anywhere else. The fixture is private, so the previews it's read through allow private addresses;
 * one that doesn't refuses it, as a node on the internet does.
 */
import { afterAll, expect, test } from "bun:test";
import { isPublic, makePreviews, previewOf } from "../src/preview.ts";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
let asked = 0;
const fixture = Bun.serve({
  port: 0,
  fetch(req) {
    asked++;
    const path = new URL(req.url).pathname;
    const html = (body: string) => new Response(body, { headers: { "content-type": "text/html; charset=utf-8" } });
    switch (path) {
      case "/og":
        return html(`<html><head><title>Fallback</title><meta property="og:title" content="Frogs &amp; ponds"><meta property="og:description" content='A field guide'><meta property="og:site_name" content="Pond Weekly"><meta property="og:image" content="/frog.png"></head></html>`);
      case "/plain":
        return html(`<title>  Just a   title </title><meta name="description" content="plain words">`);
      case "/moved":
        return Response.redirect("/og", 302);
      case "/loop":
        return Response.redirect("/loop", 302);
      case "/big":
        return html(`<title>big</title>${"x".repeat(600 * 1024)}`);
      case "/json":
        return Response.json({ not: "a page" });
      case "/frog.png":
        return new Response(PNG, { headers: { "content-type": "image/png" } });
      case "/evil.svg":
        return new Response("<svg onload='alert(1)'/>", { headers: { "content-type": "image/svg+xml" } });
      default:
        return new Response("no", { status: 404 });
    }
  },
});
afterAll(() => void fixture.stop(true));
const at = (path: string) => `http://127.0.0.1:${String(fixture.port)}${path}`;

test("a page's OpenGraph tags are its preview, its image resolved against where it was read", async () => {
  const p = makePreviews({ allowPrivate: true });
  expect(await p.page(at("/og"))).toEqual({ ok: true, preview: { url: at("/og"), title: "Frogs & ponds", description: "A field guide", site: "Pond Weekly", image: at("/frog.png") } });
  expect(await p.page(at("/plain"))).toEqual({ ok: true, preview: { url: at("/plain"), title: "Just a title", description: "plain words", site: "127.0.0.1", image: null } });
});

test("redirects are followed, a few at most", async () => {
  const p = makePreviews({ allowPrivate: true });
  const moved = await p.page(at("/moved"));
  expect(moved.ok && moved.preview.url).toBe(at("/og"));
  expect(await p.page(at("/loop"))).toEqual({ ok: false, reason: "the site redirected too many times" });
});

test("what isn't a page, is too large, or isn't there is said, not previewed", async () => {
  const p = makePreviews({ allowPrivate: true });
  expect(await p.page(at("/json"))).toEqual({ ok: false, reason: "it isn't a web page" });
  expect(await p.page(at("/big"))).toEqual({ ok: false, reason: "it's larger than a preview reads" });
  expect(await p.page(at("/nothing"))).toEqual({ ok: false, reason: "the site answered 404" });
  expect(await p.page("ftp://example.org/")).toEqual({ ok: false, reason: "only web addresses are previewed" });
  expect(await p.page("not a url")).toEqual({ ok: false, reason: "that isn't a web address" });
});

test("a node on the internet won't reach private addresses, through a redirect or not", async () => {
  const p = makePreviews({ allowPrivate: false });
  const before = asked;
  expect(await p.page(at("/og"))).toEqual({ ok: false, reason: "only the usual web ports are previewed" });
  expect(await p.page("http://127.0.0.1/")).toEqual({ ok: false, reason: "that address isn't on the public internet" });
  expect(await p.page("http://[::1]/")).toEqual({ ok: false, reason: "that address isn't on the public internet" });
  expect(await p.page("http://localhost/")).toEqual({ ok: false, reason: "that address isn't on the public internet" });
  expect(asked).toBe(before);
  for (const a of ["10.0.0.1", "192.168.1.1", "172.16.0.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "fd00::1", "fe80::1", "::ffff:127.0.0.1"]) expect(isPublic(a)).toBe(false);
  for (const a of ["93.184.216.34", "2606:2800:220:1::1"]) expect(isPublic(a)).toBe(true);
});

test("a node limited to some sites refuses the rest before resolving anything", async () => {
  const p = makePreviews({ allowPrivate: true, hosts: ["127.0.0.1"] });
  expect((await p.page(at("/og"))).ok).toBe(true);
  expect(await p.page("https://jotter.notes/")).toEqual({ ok: false, reason: "this node doesn't preview that site" });
});

test("images come through the node, raster only, and answers are kept", async () => {
  const p = makePreviews({ allowPrivate: true });
  const img = await p.image(at("/frog.png"));
  expect(img.ok && img.type).toBe("image/png");
  expect(img.ok && [...img.bytes]).toEqual([...PNG]);
  expect(await p.image(at("/evil.svg"))).toEqual({ ok: false, reason: "it isn't an image a preview shows" });
  const before = asked;
  await p.page(at("/og"));
  await p.page(at("/og"));
  expect(asked - before).toBe(1);
});

test("markup is read leniently: attribute order, quotes and entities", () => {
  const p = previewOf(`<META content="Two" property=og:title><meta name="twitter:description" content="tw &#38; more"><meta name="twitter:image" content="https://cdn.example/x.jpg">`, "https://example.org/a");
  expect(p).toEqual({ url: "https://example.org/a", title: "Two", description: "tw & more", site: "example.org", image: "https://cdn.example/x.jpg" });
  expect(previewOf(`<meta property="og:image" content="javascript:alert(1)">`, "https://example.org/").image).toBeNull();
});
