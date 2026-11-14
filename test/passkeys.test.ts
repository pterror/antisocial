/**
 * Passkeys through the real sign-in page in headless Chromium (CHROMIUM_PATH, from the flake's dev
 * shell), with Chromium's WebAuthn virtual authenticator standing in for a platform authenticator.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import puppeteer, { type Browser as Chromium, type CDPSession, type Page } from "puppeteer-core";
import type { Server } from "bun";
import { bundleApp } from "../src/ui.ts";
import { testNode, type TestNode } from "./accounts-helpers.ts";

const executablePath = process.env.CHROMIUM_PATH;
if (executablePath === undefined) throw new Error("CHROMIUM_PATH isn't set; run this inside `nix develop`");

let node: TestNode;
let server: Server<undefined>;
let chromium: Chromium;
let base = "";

beforeAll(async () => {
  const probe = Bun.serve({ port: 0, fetch: () => new Response() });
  const port = probe.port ?? 0;
  await probe.stop(true);
  base = `http://localhost:${String(port)}`;
  const root = new URL("..", import.meta.url).pathname;
  const page = { html: await Bun.file(`${root}public/account/index.html`).text(), js: await bundleApp(false, "public/account/page.ts"), css: await Bun.file(`${root}public/account/page.css`).text() };
  node = await testNode({}, base, page);
  server = Bun.serve({ port, fetch: async (req, s) => (await node.node.routes.answer(req, s.requestIP(req)?.address ?? "")) ?? new Response("not found", { status: 404 }) });
  chromium = await puppeteer.launch({ executablePath, headless: true, args: ["--no-sandbox"] });
});

afterAll(async () => {
  await chromium.close();
  await server.stop(true);
  await node.stop();
});

async function withAuthenticator(): Promise<{ page: Page; cdp: CDPSession; id: string }> {
  const page = await chromium.newPage();
  const cdp = await page.createCDPSession();
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
  return { page, cdp, id: authenticatorId };
}

const shown = (page: Page, sel: string) => page.$eval(sel, (el) => !(el as HTMLElement).hidden);

async function until(page: Page, text: string): Promise<void> {
  await page.waitForFunction((t) => document.querySelector(".notice")?.textContent.includes(t) === true, { timeout: 10_000 }, text);
}

test("make a passkey account with no email, sign out, and sign in with the passkey alone", async () => {
  const { page } = await withAuthenticator();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${base}/account`);
  await page.type(".sign-up-form input[name=name]", "wren");
  await page.click("button[data-signup=passkey]");
  await until(page, "account made");
  await page.waitForFunction(() => document.querySelector<HTMLElement>(".mine")?.hidden === false);
  expect(await page.$$eval(".methods li", (li) => li.map((l) => l.dataset.kind))).toEqual(["passkey"]);

  await page.click("button[data-do=sign-out]");
  await page.waitForFunction(() => document.querySelector<HTMLElement>(".sign-in")?.hidden === false);
  await page.click("button[data-do=passkey]");
  await until(page, "signed in");
  expect(await shown(page, ".mine")).toBe(true);
  expect(errors).toEqual([]);
  await page.close();
});

test("a passkey assertion is refused when replayed or tampered with, and once its passkey is removed", async () => {
  const { page } = await withAuthenticator();
  await page.goto(`${base}/account`);
  // The test before ends signed in, in the same browser.
  await page.evaluate(() => fetch("/account/api/sign-out", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }));
  await page.reload();
  await page.waitForFunction(() => document.querySelector<HTMLElement>(".sign-in")?.hidden === false);
  await page.type(".sign-up-form input[name=name]", "dae");
  await page.click("button[data-signup=passkey]");
  await until(page, "account made");
  await page.waitForFunction(() => document.querySelector<HTMLElement>(".mine")?.hidden === false);
  await page.click("button[data-link=device-key]");
  await until(page, "this device's key was added");
  await page.click("button[data-do=sign-out]");
  await page.waitForFunction(() => document.querySelector<HTMLElement>(".sign-in")?.hidden === false);

  let captured = "";
  page.on("request", (r) => {
    if (r.url().endsWith("/account/api/passkey")) captured = r.postData() ?? "";
  });
  await page.click("button[data-do=passkey]");
  await until(page, "signed in");
  expect(captured).not.toBe("");

  const replay = (body: string) => page.evaluate(async (b) => (await (await fetch("/account/api/passkey", { method: "POST", headers: { "content-type": "application/json" }, body: b })).json()) as { ok: boolean }, body);
  expect((await replay(captured)).ok).toBe(false);

  const parsed = JSON.parse(captured) as { response: { response: { clientDataJSON: string } } };
  const clientData = JSON.parse(Buffer.from(parsed.response.response.clientDataJSON, "base64url").toString()) as { challenge: string };
  const { challenge } = await page.evaluate(async () => (await (await fetch("/account/api/passkey/options", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).json()) as { challenge: string });
  clientData.challenge = challenge;
  parsed.response.response.clientDataJSON = Buffer.from(JSON.stringify(clientData)).toString("base64url");
  expect((await replay(JSON.stringify(parsed))).ok).toBe(false);

  const methods = await page.evaluate(async () => ((await (await fetch("/account/api/me")).json()) as { methods: { id: string; kind: string }[] }).methods);
  const passkey = methods.find((m) => m.kind === "passkey")?.id ?? "";
  const removed = await page.evaluate(async (id) => (await (await fetch("/account/api/unlink", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ method: id }) })).json()) as { ok: boolean }, passkey);
  expect(removed.ok).toBe(true);
  await page.click("button[data-do=sign-out]");
  await page.waitForFunction(() => document.querySelector<HTMLElement>(".sign-in")?.hidden === false);
  await page.click("button[data-do=passkey]");
  await until(page, "not recognised");
  await page.close();
});
