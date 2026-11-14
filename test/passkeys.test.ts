/**
 * Passkeys through the account page in the shell, in headless Chromium (CHROMIUM_PATH, from the flake's dev
 * shell), with Chromium's WebAuthn virtual authenticator standing in for a platform authenticator.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import puppeteer, { type Browser as Chromium, type CDPSession, type Page } from "puppeteer-core";
import { serveDemo, type Running } from "../src/server.ts";
import { buildUi } from "../src/ui.ts";

const executablePath = process.env.CHROMIUM_PATH;
if (executablePath === undefined) throw new Error("CHROMIUM_PATH isn't set; run this inside `nix develop`");

let node: Running;
let chromium: Chromium;
let base = "";

beforeAll(async () => {
  const probe = Bun.serve({ port: 0, fetch: () => new Response() });
  const port = probe.port ?? 0;
  await probe.stop(true);
  base = `http://localhost:${String(port)}`;
  node = await serveDemo({ port, ui: await buildUi(), env: { ...process.env, SIGNUPS: "open", ADMIN_SOCKET: `${process.env.XDG_RUNTIME_DIR ?? "/tmp"}/antisocial-passkeys-${String(port)}.sock` } });
  chromium = await puppeteer.launch({ executablePath, headless: true, args: ["--no-sandbox"] });
});

afterAll(async () => {
  await chromium.close();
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

const state = (page: Page, s: string) => page.waitForSelector(`.account[data-state="${s}"]`, { timeout: 10_000 });

async function until(page: Page, text: string): Promise<void> {
  await page.waitForFunction((t) => [...document.querySelectorAll(".account-notice, .account-said")].some((el) => el.textContent.toLowerCase().includes(t.toLowerCase())), { timeout: 10_000 }, text);
}

test("make a passkey account with no email, sign out, and sign in with the passkey alone", async () => {
  const { page } = await withAuthenticator();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${base}/account`);
  await state(page, "out");
  await page.type(".sign-up-form input[name=name]", "wren");
  await page.click("button[data-signup=passkey]");
  await until(page, "account made");
  await state(page, "in");
  expect(await page.$$eval(".methods li", (li) => li.map((l) => l.dataset.kind))).toEqual(["passkey"]);

  await page.click("button[data-do=sign-out]");
  await state(page, "out");
  await page.click("button[data-do=passkey]");
  await until(page, "signed in");
  await state(page, "in");
  expect(errors).toEqual([]);
  await page.close();
});

test("a passkey assertion is refused when replayed or tampered with, and once its passkey is removed", async () => {
  const { page } = await withAuthenticator();
  await page.goto(`${base}/account`);
  // The test before ends signed in, in the same browser.
  await page.evaluate(() => fetch("/account/api/sign-out", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }));
  await page.reload();
  await state(page, "out");
  await page.type(".sign-up-form input[name=name]", "dae");
  await page.click("button[data-signup=passkey]");
  await until(page, "account made");
  await state(page, "in");
  await page.click("button[data-link=device-key]");
  await until(page, "this browser's key was added");
  await page.click("button[data-do=sign-out]");
  await state(page, "out");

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
  await state(page, "out");
  await page.click("button[data-do=passkey]");
  await until(page, "not recognised");
  await page.close();
});
