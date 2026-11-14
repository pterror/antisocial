/**
 * Click through the browser and every site in it, headless, as a user would, against a fresh
 * server, saving a screenshot per step to `OUT` (default ./screenshots) and failing on any page
 * error or anything that doesn't happen. Needs CHROMIUM_PATH, which the flake's dev shell sets.
 *
 * Spaces are drawn in shadow roots: selectors reach into them with puppeteer's `>>>`, and text is
 * read across every root.
 */
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import puppeteer, { type KeyInput, type Page } from "puppeteer-core";
import { FONT_FILES } from "../src/fonts.ts";
import { UI_API } from "../src/ui-api.ts";
import { startOnboarder } from "../src/programs/onboarder.ts";

const executablePath = process.env.CHROMIUM_PATH;
if (executablePath === undefined) throw new Error("CHROMIUM_PATH isn't set; run this inside `nix develop`");
const out = process.env.OUT ?? "screenshots";
/** A port nothing on this machine is listening on now. */
function freePort(): number {
  const s = Bun.serve({ port: 0, fetch: () => new Response() });
  const p = s.port ?? 0;
  void s.stop(true);
  return p;
}
const port = process.env.BROWSE_PORT === undefined ? freePort() : Number(process.env.BROWSE_PORT);
const base = `http://localhost:${String(port)}`;

/** A PNG of a sky over a pond, `w`×`h`, made here: the link previews' fixture page shows it. */
function pondPng(w: number, h: number): Uint8Array {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (b: Uint8Array) => {
    let c = 0xffffffff;
    for (const x of b) c = (crcTable[(c ^ x) & 0xff] ?? 0) ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length);
    const v = new DataView(out.buffer);
    v.setUint32(0, data.length);
    out.set(new TextEncoder().encode(type), 4);
    out.set(data, 8);
    v.setUint32(8 + data.length, crc(out.subarray(4, 8 + data.length)));
    return out;
  };
  const head = new Uint8Array(13);
  const hv = new DataView(head.buffer);
  hv.setUint32(0, w);
  hv.setUint32(4, h);
  head.set([8, 2, 0, 0, 0], 8);
  const raw = new Uint8Array(h * (1 + w * 3));
  for (let y = 0; y < h; y++) {
    const water = y > h * 0.62;
    for (let x = 0; x < w; x++) {
      const i = y * (1 + w * 3) + 1 + x * 3;
      const t = y / h;
      raw.set(water ? [30 + 20 * t, 90 + 40 * Math.sin(x / 9) * 0.2, 80 + 30 * t] : [250 - 90 * t, 190 - 40 * t, 120 + 60 * t], i);
    }
  }
  const parts = [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", head), chunk("IDAT", deflateSync(raw)), chunk("IEND", new Uint8Array())];
  const all = new Uint8Array(parts.reduce((n, x) => n + x.length, 0));
  let at = 0;
  for (const x of parts) {
    all.set(x, at);
    at += x.length;
  }
  return all;
}

/** A page a link can point at, on this machine: link previews read its tags through the node, which is let reach private addresses for it. */
const fixture = Bun.serve({
  port: 0,
  fetch(req) {
    const path = new URL(req.url).pathname;
    if (path === "/pond.png") return new Response(new Blob([new Uint8Array(pondPng(600, 314))]), { headers: { "content-type": "image/png" } });
    return new Response(`<!doctype html><title>Ponds</title><meta property="og:site_name" content="Pond Weekly"><meta property="og:title" content="The great frog count of 2026"><meta property="og:description" content="Volunteers counted 1,204 frogs across forty ponds this spring, the most since the survey began."><meta property="og:image" content="/pond.png">`, { headers: { "content-type": "text/html; charset=utf-8" } });
  },
});
const pondLink = `http://127.0.0.1:${String(fixture.port)}/frog-count`;

/** Files to attach, as a person would pick them from their disk. */
const files = await mkdtemp(join(tmpdir(), "antisocial-browse-files-"));
const frogSvg = join(files, "frog sketch.svg");
const surveyTxt = join(files, "pond survey.txt");
await writeFile(frogSvg, `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="320"><rect width="480" height="320" fill="#cfe8d4"/><ellipse cx="240" cy="210" rx="150" ry="80" fill="#4f9d5a"/><circle cx="180" cy="130" r="42" fill="#4f9d5a"/><circle cx="300" cy="130" r="42" fill="#4f9d5a"/><circle cx="180" cy="125" r="18" fill="#fff"/><circle cx="300" cy="125" r="18" fill="#fff"/><circle cx="184" cy="128" r="8"/><circle cx="296" cy="128" r="8"/><path d="M170 230 Q240 270 310 230" stroke="#24502b" stroke-width="8" fill="none"/></svg>`);
await writeFile(surveyTxt, "pond, frogs\nretail park, 11\nreservoir, 4\n");
const pondPngFile = join(files, "pond at dawn.png");
await writeFile(pondPngFile, pondPng(900, 600));

// The node starts with no mail server, so the click-through can set one up from its settings page.
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !["SMTP", "SMTP_TLS", "SMTP_USER", "SMTP_PASSWORD", "MAIL_FROM"].includes(k)));
const server = Bun.spawn(["bun", "run", "src/cli.ts", "demo"], { env: { ...env, PORT: String(port), PREVIEW_PRIVATE: "1", PREVIEW_HOSTS: "127.0.0.1", ADMIN_SOCKET: `${env.XDG_RUNTIME_DIR ?? "/tmp"}/antisocial-browse-${String(port)}.sock` }, stdout: "pipe", stderr: "inherit" });
const mailSmtp = freePort();
const mailWebPort = freePort();
const mailWeb = `http://127.0.0.1:${String(mailWebPort)}`;
const mailpit = Bun.spawn(["mailpit", "--smtp", `127.0.0.1:${String(mailSmtp)}`, "--listen", `127.0.0.1:${String(mailWebPort)}`, "--database", ""], { stdout: "ignore", stderr: "ignore" });
const ready = async () => {
  for (let i = 0; i < 150; i++) {
    try {
      if ((await fetch(`${base}/api/devices`)).ok) return;
    } catch {
      // not up yet
    }
    await Bun.sleep(200);
  }
  throw new Error("the server didn't start");
};

/** What the node prints, for the setup link it prints at start. */
let printed = "";
void (async () => {
  const decoder = new TextDecoder();
  const reader = server.stdout.getReader();
  for (let r = await reader.read(); !r.done; r = await reader.read()) printed += decoder.decode(r.value, { stream: true });
})();
const problems: string[] = [];
const log: string[] = [];

/** In the page: every element matching `sel` in the document and in every shadow root under it. */
const DEEP = `
globalThis.deepAll = (sel) => {
  const out = [];
  const walk = (root) => {
    out.push(...root.querySelectorAll(sel));
    for (const el of root.querySelectorAll("*")) if (el.shadowRoot) walk(el.shadowRoot);
  };
  walk(document);
  return out;
};
globalThis.deepText = () => {
  const parts = [document.body.innerText];
  for (const host of globalThis.deepAll(".space-host")) if (host.shadowRoot) parts.push(host.shadowRoot.textContent ?? "");
  return parts.join("\\n");
};
`;
declare global {
  function deepAll(sel: string): HTMLElement[];
  function deepText(): string;
}

/** A demo being, as the API names who acts: the device holding it and its id. */
interface Who {
  device: string;
  as: string;
}

/** The demo being whose name starts with `name`. */
async function demoBeing(name: string): Promise<Who> {
  const devices = (await (await fetch(`${base}/api/devices?api=${String(UI_API.speaks)}`)).json()) as { devices: { device: string; beings: { id: string; name: string }[] }[] };
  for (const d of devices.devices) for (const b of d.beings) if (b.name.startsWith(name)) return { device: d.device, as: b.id };
  throw new Error(`no demo device holds ${name}`);
}

const apiQuery = (who: Who, extra: Record<string, string> = {}) => new URLSearchParams({ device: who.device, as: who.as, api: String(UI_API.speaks), ...extra }).toString();

/** The first held thing of `kind` whose name contains `name`, as `who` reads it. */
async function heldNamed(who: Who, kind: string, name: string): Promise<string> {
  const held = (await (await fetch(`${base}/api/project?${apiQuery(who, { fn: "held", kind, depth: "0" })}`)).json()) as { things: { id: string; name?: string }[] };
  const found = held.things.find((t) => t.name?.includes(name) === true);
  if (found === undefined) throw new Error(`${who.as} holds no ${kind} named ${name}`);
  return found.id;
}

/**
 * Remembers a prop as it is now, and gives back what puts it back, as `who` through the same API any
 * program uses: a step that changes what later steps see (a published layout or stylesheet) undoes it.
 */
async function remember(who: Who, scope: string, prop: string): Promise<() => Promise<void>> {
  const seen = (await (await fetch(`${base}/api/view?${apiQuery(who, { scope, depth: "0" })}`)).json()) as { props?: Record<string, unknown> };
  const was = seen.props?.[prop] ?? null;
  return async () => {
    const out = (await (await fetch(`${base}/api/act?${apiQuery(who)}`, { method: "POST", body: JSON.stringify({ do: "set", scope, prop, value: was }) })).json()) as { ok: boolean; reason?: string };
    if (!out.ok) problems.push(`putting ${prop} back failed: ${out.reason ?? ""}`);
  };
}

async function shot(page: Page, name: string): Promise<void> {
  await Bun.sleep(400);
  await page.screenshot({ path: `${out}/${name}.png` });
  log.push(`shot ${name}`);
  await audit(page, name);
}

async function expectText(page: Page, needle: string, what: string): Promise<void> {
  const found = await page.waitForFunction((n) => deepText().includes(n), { timeout: 6000 }, needle).then(
    () => true,
    () => false,
  );
  if (!found) problems.push(`${what}: "${needle}" never appeared`);
  else log.push(`ok ${what}`);
}

/**
 * Like `expectText` for a conversation's item: a chat opens at its newest message and draws only
 * what's near the view, so an older item is reached by scrolling back until it's drawn.
 */
async function expectItem(page: Page, needle: string, what: string): Promise<void> {
  for (let i = 0; i < 40; i++) {
    const drawn = await page.evaluate((n) => {
      const a = deepAll("article.item").find((x) => x.textContent.includes(n));
      a?.scrollIntoView({ block: "center" });
      return a !== undefined;
    }, needle);
    if (drawn) {
      log.push(`ok ${what}`);
      return;
    }
    await page.evaluate(() => { const s = deepAll(".items-scroll")[0]; if (s) s.scrollTop = Math.max(0, s.scrollTop - s.clientHeight * 0.8); });
    await Bun.sleep(300);
  }
  problems.push(`${what}: "${needle}" never appeared`);
}

async function check(what: string, ok: boolean): Promise<void> {
  if (ok) log.push(`ok ${what}`);
  else problems.push(what);
  await Promise.resolve();
}

const AXE = await Bun.file(Bun.resolveSync("axe-core/axe.min.js", import.meta.dir)).text();
declare global {
  var axe: typeof import("axe-core") | undefined;
}
/** Each violation once, by rule and element, with every surface it was seen on. */
const violations = new Map<string, { line: string; seen: string[] }>();

/**
 * Runs axe over the whole page as it is drawn now, every open shadow root included (axe walks
 * them itself), once what's moving has settled, and fails the run on any violation. `what` names
 * the surface in the report.
 */
async function audit(page: Page, what: string): Promise<void> {
  await settledMotion(page).catch(() => undefined);
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => undefined))));
  if (await page.evaluate(() => globalThis.axe === undefined)) await page.evaluate(AXE);
  const found = await page.evaluate(async () => {
    const a = globalThis.axe;
    if (a === undefined) throw new Error("axe didn't load");
    // An owner's stylesheet sets its space's colours (the look editor shows their contrast as they're chosen); the app can't change them without overriding the owner, so contrast inside a styled space is the owner's.
    const styled = [...document.querySelectorAll(".space-frame[data-styled] > .space-host")];
    const r = await a.run(document, { resultTypes: ["violations"], rules: { "color-contrast": { enabled: false } } });
    const contrast = await a.run({ include: [document], exclude: styled }, { resultTypes: ["violations"], runOnly: ["color-contrast"] });
    return [...r.violations, ...contrast.violations].map((v) => ({ id: v.id, impact: v.impact ?? "", help: v.help, nodes: v.nodes.map((n) => ({ target: JSON.stringify(n.target), why: n.failureSummary ?? "" })) }));
  });
  for (const v of found)
    for (const n of v.nodes) {
      const key = `${v.id} ${n.target}`;
      const known = violations.get(key);
      if (known === undefined) violations.set(key, { line: `${v.id} (${v.impact}) ${v.help}: ${n.target} ${n.why.replace(/\s+/g, " ")}`, seen: [what] });
      else if (!known.seen.includes(what)) known.seen.push(what);
    }
  log.push(`${found.length === 0 ? "ok" : "axe found violations on"} ${what}`);
}

/**
 * Presses Tab `times` from where focus is, as a person reaching every control without a pointer,
 * and checks each element that takes focus inside a space shows it: an outline, a ring or a change
 * of colour that isn't there once it loses focus (a text field's caret counts). Returns what was
 * reached, as `tag.class` and whether it's in a space, so a step can check a control is among them.
 */
async function tabThrough(page: Page, what: string, times: number): Promise<{ name: string; inSpace: boolean }[]> {
  const reached: { name: string; inSpace: boolean }[] = [];
  const unseen = new Set<string>();
  for (let i = 0; i < times; i++) {
    await page.keyboard.press("Tab");
    await Bun.sleep(60);
    const r = await page.evaluate(() => {
      let at = document.activeElement;
      while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
      if (!(at instanceof HTMLElement)) return null;
      const name = `${at.tagName.toLowerCase()}${at.classList.length > 0 ? `.${[...at.classList].join(".")}` : ""}`;
      if (!(at.getRootNode() instanceof ShadowRoot)) return { name, inSpace: false, shown: true };
      if (at.matches('textarea, [contenteditable]:not([contenteditable="false"]), input:not([type="button"], [type="checkbox"], [type="radio"], [type="submit"], [type="reset"], [type="file"])')) return { name, inSpace: true, shown: true };
      const look = (el: Element) => {
        const s = getComputedStyle(el);
        return [s.outlineStyle === "none" || parseFloat(s.outlineWidth) === 0 ? "" : `${s.outlineStyle} ${s.outlineColor}`, s.boxShadow, s.backgroundColor, s.borderColor, s.color].join("|");
      };
      const chain = [at, at.parentElement, at.parentElement?.parentElement].filter((e): e is HTMLElement => e instanceof HTMLElement);
      const focused = chain.map(look);
      const el = at;
      el.blur();
      const blurred = chain.map(look);
      el.focus();
      return { name, inSpace: true, shown: focused.some((f, j) => f !== blurred[j]) };
    });
    if (r === null) continue;
    reached.push({ name: r.name, inSpace: r.inSpace });
    if (r.inSpace && !r.shown) unseen.add(r.name);
  }
  await check(`${what}: every control reached by Tab shows its focus${unseen.size === 0 ? "" : ` (not: ${[...unseen].join(", ")})`}`, unseen.size === 0);
  return reached;
}

/** Click the first `selector` (in any root) whose text includes `wanted`, found at click time so live re-renders can't leave a stale handle. */
async function clickText(page: Page, selector: string, wanted: string): Promise<void> {
  const ok = await page
    .waitForFunction(
      (sel, w) => {
        const el = deepAll(sel).find((e) => e.textContent.includes(w));
        el?.click();
        return el !== undefined;
      },
      { timeout: 6000 },
      selector,
      wanted,
    )
    .then(
      () => true,
      () => false,
    );
  if (!ok) throw new Error(`no ${selector} with text ${wanted}`);
  await Bun.sleep(400);
}

const deepCount = (page: Page, sel: string) => page.evaluate((s) => deepAll(s).length, sel);

/** Waits out a page transition: while one runs, what it morphs into is hidden under its copy. */
async function settledMotion(page: Page): Promise<void> {
  await page.waitForFunction(() => document.querySelector("[data-navigation]") === null, { timeout: 4000, polling: 50 });
}

/** Clicks the first `sel` in any root that is drawn, as a person would (a real pointer click at its middle). */
async function clickDeep(page: Page, sel: string): Promise<void> {
  await settledMotion(page);
  const box = await page.evaluate((s) => {
    const el = deepAll(s).find((e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden");
    if (!el) return null;
    el.scrollIntoView({ block: "center" });
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, sel);
  if (box === null) throw new Error(`nothing drawn matches ${sel}`);
  await page.mouse.click(box.x, box.y);
  await Bun.sleep(200);
}

/** Waits for `sel` in any root; puppeteer's own waiting doesn't see changes inside shadow roots. */
async function waitDeep(page: Page, sel: string, opts: { timeout: number } = { timeout: 8000 }): Promise<void> {
  await page.waitForFunction((s) => deepAll(s).length > 0, { timeout: opts.timeout, polling: 100 }, sel);
}

const mod = process.platform === "darwin" ? "Meta" : "Control";

async function chord(page: Page, key: KeyInput, shift = false): Promise<void> {
  await page.keyboard.down(mod);
  if (shift) await page.keyboard.down("Shift");
  await page.keyboard.press(key);
  if (shift) await page.keyboard.up("Shift");
  await page.keyboard.up(mod);
  await Bun.sleep(300);
}

/** Type into the address bar the way a person does: Ctrl+L, type, Enter. */
async function address(page: Page, text: string): Promise<void> {
  await page.click(".toolbar");
  await chord(page, "l");
  await page.keyboard.type(text);
  await Bun.sleep(200);
  await page.keyboard.press("Enter");
  await Bun.sleep(900);
}

const tabCount = (page: Page) => page.$$eval("[data-tab]", (ts) => ts.length);
const activeUrl = (page: Page) => page.$eval(".omni-input", (i) => (i as HTMLInputElement).value);
const S = ".space-host >>> ";

async function asDevice(page: Page, device: string): Promise<void> {
  await page.click("[data-profile-button]");
  await page.click(`[data-device="${device}"]`);
  await Bun.sleep(800);
}

async function asPersona(page: Page, name: string): Promise<void> {
  await page.click("[data-profile-button]");
  await page.click(`[data-persona="${name}"]`);
  await Bun.sleep(800);
}

/** The look of one's own profile, from Edit profile, as its owner opens it. */
async function openLook(page: Page): Promise<void> {
  await clickDeep(page, ".profile-edit");
  await waitDeep(page, '.profile-editor [data-open="look"]');
  await clickDeep(page, '.profile-editor [data-open="look"]');
  await page.waitForSelector(".style-source .cm-content");
}

/** Type into the CSS view of the open look editor, at the end. */
async function typeSource(page: Page, css: string): Promise<void> {
  await page.click('.look-choice[data-name="view"] > button[title="CSS"]');
  await page.click(".style-source .cm-content");
  await chord(page, "End");
  for (const line of css.split("\n")) {
    await page.keyboard.type(line);
    await page.keyboard.press("Enter");
    // The editor indents new lines; this keeps what's typed as written.
    await page.keyboard.down("Shift");
    await page.keyboard.press("Home");
    await page.keyboard.up("Shift");
    await page.keyboard.press("Backspace");
  }
}


/** A short video made in the page (a frog hopping on a canvas, recorded by MediaRecorder) and saved where files are picked from. */
async function madeVideo(page: Page): Promise<string> {
  const b64 = await page.evaluate(async () => {
    const c = document.createElement("canvas");
    c.width = 360;
    c.height = 640;
    const g = c.getContext("2d");
    if (g === null) return "";
    const rec = new MediaRecorder(c.captureStream(30), { mimeType: "video/webm" });
    const parts: Blob[] = [];
    rec.ondataavailable = (e) => { parts.push(e.data); };
    rec.start(100);
    const t0 = performance.now();
    await new Promise<void>((done) => {
      const frame = () => {
        const t = (performance.now() - t0) / 1000;
        g.fillStyle = "#1f4f57";
        g.fillRect(0, 0, 360, 640);
        g.fillStyle = "#7cc35a";
        g.beginPath();
        g.arc(180, 380 - Math.abs(Math.sin(t * 3)) * 200, 70, 0, Math.PI * 2);
        g.fill();
        if (t < 2.2) requestAnimationFrame(frame);
        else done();
      };
      frame();
    });
    const stopped = new Promise((r) => { rec.onstop = r; });
    rec.stop();
    await stopped;
    const bytes = new Uint8Array(await new Blob(parts, { type: "video/webm" }).arrayBuffer());
    let s = "";
    for (const x of bytes) s += String.fromCharCode(x);
    return btoa(s);
  });
  const path = join(files, "frog hop.webm");
  await writeFile(path, Buffer.from(b64, "base64"));
  return path;
}

async function media(page: Page): Promise<void> {
  // Priya's phone, as the steps before leave it.
  // A voice message in X's DMs: the seeded one plays; one recorded from the (fake) microphone is sent and drawn the same way.
  await address(page, "quipline.social/messages");
  await clickText(page, ".channel", "tomek");
  await waitDeep(page, ".voice");
  await check("a sound declaring a waveform is drawn as a voice message with its length", (await page.evaluate(() => deepAll(".voice")[0]?.getAttribute("aria-label") ?? "")).startsWith("Voice message, 0:0"));
  await clickDeep(page, ".voice-play");
  await page.waitForFunction(() => deepAll(".voice-bar[data-played]").length > 0, { timeout: 8000 }).then(() => check("playing it fills its waveform", true), () => check("playing it fills its waveform", false));
  await clickDeep(page, '.voice[data-state="playing"] .voice-play');
  await shot(page, "r21-media-01-quipline-dm-voice");
  const voices = await deepCount(page, ".voice");
  await clickDeep(page, '.composer-part[data-part="voice"]');
  await page.waitForFunction(() => deepAll('.voice-recorder[data-state="recording"] .voice-bar').length > 2, { timeout: 8000 }).then(() => check("the microphone records, with its time and live waveform in place of the field", true), () => check("the microphone records, with its time and live waveform in place of the field", false));
  await Bun.sleep(1200);
  await shot(page, "r21-media-02-quipline-dm-recording");
  await clickDeep(page, ".voice-send");
  await page.waitForFunction((n) => deepAll(".voice").length > n && deepAll(".space-trail .attach-file").length === 0, { timeout: 10000 }, voices).then(() => check("a sent recording is uploaded and drawn as a voice message", true), () => check("a sent recording is uploaded and drawn as a voice message", false));
  const sent = await page.evaluate(() => deepAll("article.item").filter((a) => a.querySelector(".voice") !== null).at(-1)?.querySelector("audio")?.getAttribute("src") ?? "");
  const served = await page.evaluate(async (u) => { const r = await fetch(u, { headers: { range: "bytes=0-3" } }); return { status: r.status, range: r.headers.get("content-range"), type: r.headers.get("content-type"), size: (await r.arrayBuffer()).byteLength }; }, sent);
  await check(`the recording is served in the range a player asks for (${JSON.stringify(served)})`, served.status === 206 && served.size === 4 && (served.range ?? "").startsWith("bytes 0-3/") && (served.type ?? "").startsWith("audio/"));
  await shot(page, "r21-media-03-quipline-dm-voice-sent");

  // Discord's voice message in a server, with the speeds it plays at; the microphone beside the field, out of the + menu.
  await address(page, "roomful.chat");
  await page.waitForFunction(() => deepAll(".spaces-item").length > 1);
  await page.evaluate(() => { deepAll(".spaces-item:not([data-home])")[0]?.click(); });
  await waitDeep(page, ".channel");
  await Bun.sleep(500);
  await page.evaluate(() => { deepAll(".channel").find((c) => c.textContent.trim() === "general" && c.getAttribute("aria-current") === null)?.click(); });
  await expectItem(page, "drew a heron. be nice", "the server's #general opens");
  {
    // The channel opens at its newest messages and draws only what's near its view; the voice message is older.
    let found = false;
    for (let i = 0; i < 60 && !found; i++) {
      found = await page.evaluate(() => { const v = deepAll(".items-scroll .voice")[0]; v?.scrollIntoView({ block: "center" }); return v !== undefined; });
      if (!found) {
        await page.evaluate(() => { const s = deepAll(".items-scroll")[0]; if (s) s.scrollTop = Math.max(0, s.scrollTop - s.clientHeight * 0.8); });
        await Bun.sleep(300);
      }
    }
    await check("a voice message is drawn in the channel", found);
  }
  await check("Roomful's voice messages offer speeds", (await page.evaluate(() => deepAll(".items-scroll .voice-speed")[0]?.textContent)) === "1×");
  await check("the microphone sits in the composer's bar, not in its + menu", (await deepCount(page, '.composer-bar > .composer-part[data-part="voice"]')) === 1 && (await deepCount(page, '.composer-menu-panel [data-part="voice"]')) === 0);
  await shot(page, "r21-media-04-roomful-voice");

  // Instagram: an album in the feed, stepped by its arrows; Create posts a video, which plays muted in view with its sound button.
  await asDevice(page, "dae's tablet");
  await address(page, "photoloop.pics");
  await waitDeep(page, ".carousel");
  await page.evaluate(() => { deepAll(".carousel")[0]?.scrollIntoView({ block: "center" }); });
  const dot = () => page.evaluate(() => deepAll(".carousel")[0]?.querySelectorAll(".carousel-dot").length ?? 0);
  await check("an album is one post with a dot per picture", (await dot()) === 3);
  await clickDeep(page, '.carousel-step[data-step="next"]');
  await page.waitForFunction(() => [...(deepAll(".carousel")[0]?.querySelectorAll(".carousel-dot") ?? [])].findIndex((d) => d.hasAttribute("data-current")) === 1, { timeout: 4000 }).then(() => check("its arrow steps to the next picture", true), () => check("its arrow steps to the next picture", false));
  await shot(page, "r21-media-05-photoloop-feed-album");
  const clip = await madeVideo(page);
  await clickDeep(page, '.site-nav-item[data-page="create"]');
  await waitDeep(page, ".composer-dialog input.attach-input");
  await (await page.$(">>> .composer-dialog input.attach-input"))?.uploadFile(clip);
  await waitDeep(page, ".composer-dialog .attach-thumb");
  await check("a chosen video shows the frame its browser took of it", (await deepCount(page, ".composer-dialog .attach-thumb")) === 1);
  await clickDeep(page, ".composer-dialog .cm-content");
  await page.keyboard.type("frog, hopping");
  await shot(page, "r21-media-06-photoloop-create");
  await clickDeep(page, ".composer-dialog .composer-submit");
  await page.waitForFunction(() => deepAll(".video video").some((v) => v.getAttribute("poster") !== null), { timeout: 15000 }).then(() => check("the post's video has its frame and size from the start", true), () => check("the post's video has its frame and size from the start", false));
  await page.evaluate(() => { deepAll(".video")[0]?.scrollIntoView({ block: "center" }); });
  await page.waitForFunction(() => deepAll('.video[data-state="playing"][data-muted]').length > 0, { timeout: 8000 }).then(() => check("a video in view plays on its own, muted", true), () => check("a video in view plays on its own, muted", false));
  await shot(page, "r21-media-07-photoloop-video");

  // The profile grid marks albums and videos; an album opens over the page as a carousel; Reels tiles the videos alone.
  await clickDeep(page, '.site-nav-item[data-page="profile"]');
  await waitDeep(page, ".gallery-mark");
  await check("the grid marks an album and a video", (await deepCount(page, '.gallery-mark[data-mark="album"]')) === 1 && (await deepCount(page, '.gallery-mark[data-mark="video"]')) === 1);
  await settledMotion(page);
  await shot(page, "r21-media-08-photoloop-profile-marks");
  await page.evaluate(() => { deepAll(".gallery-tile").find((t) => t.querySelector('[data-mark="album"]') !== null)?.querySelector("button")?.click(); });
  await waitDeep(page, ".post-modal .carousel");
  await check("the album opens over the page as a carousel", (await deepCount(page, ".post-modal .carousel-slide")) === 3);
  await page.waitForFunction(() => (deepAll(".post-modal .carousel-slide img")[0] as HTMLImageElement | undefined)?.complete === true, { timeout: 6000 }).catch(() => undefined);
  await shot(page, "r21-media-09-photoloop-modal-album");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => deepAll(".post-modal").length === 0, { timeout: 4000 });
  await clickDeep(page, '.profile-tabs [data-tab="reels"]');
  await page.waitForFunction(() => deepAll(".gallery-tile").length === 1 && deepAll('.gallery[data-tab="reels"]').length === 1, { timeout: 6000 }).then(() => check("Reels tiles the videos alone", true), () => check("Reels tiles the videos alone", false));
  await shot(page, "r21-media-10-photoloop-reels");
  await clickDeep(page, '.profile-tabs [data-tab="posts"]');

  // X: a video in a post plays muted in the timeline.
  await asDevice(page, "priya's phone");
  await address(page, "quipline.social");
  await waitDeep(page, ".space-lead .composer .cm-content");
  await (await page.$(">>> .space-lead input.attach-input"))?.uploadFile(clip);
  await waitDeep(page, ".space-lead .attach-thumb");
  await clickDeep(page, ".space-lead .composer .cm-content");
  await page.keyboard.type("the frog, in motion");
  await clickDeep(page, ".space-lead .composer-submit");
  await page.waitForFunction(() => deepAll("article.item").some((a) => a.textContent.includes("the frog, in motion") && a.querySelector(".video video[poster]") !== null), { timeout: 15000 }).then(() => check("a post's video plays in place on Quipline", true), () => check("a post's video plays in place on Quipline", false));
  await page.evaluate(() => { deepAll("article.item").find((a) => a.textContent.includes("the frog, in motion"))?.scrollIntoView({ block: "center" }); });
  await Bun.sleep(1000);
  await shot(page, "r21-media-11-quipline-video");
}
const stopped: { page: Page | null } = { page: null };
const expected = { updateRequired: false, mailRefused: false, notAnswering: false, uploadRefused: false };

async function main(): Promise<void> {
  await mkdir(out, { recursive: true });
  await ready();
  const browser = await puppeteer.launch({ executablePath, headless: true, args: ["--no-sandbox", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
  const page = await browser.newPage();
  stopped.page = page;
  await page.setViewport({ width: 1400, height: 900 });
  await page.evaluateOnNewDocument(DEEP);
  const requests: string[] = [];
  page.on("request", (r) => requests.push(r.url()));
  page.on("pageerror", (e) => problems.push(`page error: ${e instanceof Error ? e.message : String(e)}`));
  // A console error for a failed load names no address; this does, for answers no step asked for.
  page.on("response", (r) => {
    if (r.status() === 400) problems.push(`400 from ${r.request().method()} ${r.url().replace(base, "")}`);
  });
  page.on("console", (m) => {
    // The 426 and 503 that steps answer on purpose are logged by the browser itself.
    if (m.type() === "error" && m.text().includes("Failed to load resource")) log.push(`loading failed: ${m.location().url ?? ""}`);
    if (m.type() === "error" && !(expected.updateRequired && m.text().includes("status of 426")) && !(expected.mailRefused && m.text().includes("status of 503")) && !(expected.notAnswering && m.text().includes("ERR_CONNECTION_REFUSED")) && !(expected.uploadRefused && m.text().includes("status of 503"))) problems.push(`console: ${m.text()}`);
  });
  await page.goto(base);
  await waitDeep(page, `.item`);
  await shot(page, "01-browser-timeline");
  await check("tab is titled by the page", (await page.$eval(".btab[aria-selected=true] .btab-title", (e) => e.textContent)).includes("Quipline"));
  await check("items are articles in a list, with times as <time datetime>", (await deepCount(page, "ol.items > li > article.item time[datetime]")) > 2);

  // Installable and offline-capable: the manifest is linked, the service worker controls the page and cached the shell.
  const pwa = (await page.evaluate(`(async () => {
    const reg = await navigator.serviceWorker.ready;
    const keys = await caches.keys();
    const shell = keys.length === 1 ? (await (await caches.open(keys[0])).keys()).length : 0;
    const manifest = await (await fetch(document.querySelector("link[rel=manifest]").href)).json();
    return { active: reg.active !== null, caches: keys.length, shell, display: manifest.display };
  })()`)) as { active: boolean; caches: number; shell: number; display: string };
  await check("the service worker is active and cached the app shell", pwa.active && pwa.caches === 1 && pwa.shell === 5 + FONT_FILES.length);
  await check("the manifest makes it installable as a standalone app", pwa.display === "standalone");

  // Motion: moving to a profile is a view transition over the page, with the pressed avatar morphing; the person's Reduced setting turns it off.
  const transitions = () => page.evaluate(() => new Promise<string[]>((resolve) => {
    const scope = document.querySelector(".browser-page");
    const start = performance.now();
    const look = () => {
      const seen = (scope?.getAnimations({ subtree: true }) ?? []).map((a) => (a.effect instanceof KeyframeEffect ? a.effect.pseudoElement : null)).filter((p): p is string => p !== null);
      if (seen.length > 0 || performance.now() - start > 1200) resolve([...new Set(seen)]);
      else requestAnimationFrame(look);
    };
    look();
  }));
  {
    const seen = transitions();
    await clickDeep(page, `.avatar-open .avatar`);
    const names = await seen;
    await check(`going to a profile is a view transition over the page (${names.join(" ")})`, names.some((n) => n.includes("(page)")));
    await settledMotion(page);
    await page.click(".nav-btn[title^='Back']");
    await settledMotion(page);
    await page.click("[data-profile-button]");
    await page.waitForSelector(`[data-motion-setting="reduced"]`, { timeout: 6000 });
    await page.$eval(`[data-motion-setting="reduced"]`, (e) => { e.scrollIntoView({ block: "nearest" }); });
    await page.click(`[data-motion-setting="reduced"]`);
    await page.waitForFunction(() => document.documentElement.dataset.motion === "reduced", { timeout: 6000 }).catch(() => problems.push("the Reduced motion setting never applied"));
    await page.mouse.click(5, 300);
    const still = transitions();
    await clickDeep(page, `.avatar-open .avatar`);
    await check("with motion reduced, going to a profile has no transition", (await still).length === 0);
    await page.click(".nav-btn[title^='Back']");
    await page.click("[data-profile-button]");
    await page.waitForSelector(`[data-motion-setting="system"]`, { timeout: 6000 });
    await page.$eval(`[data-motion-setting="system"]`, (e) => { e.scrollIntoView({ block: "nearest" }); });
    await page.click(`[data-motion-setting="system"]`);
    await page.waitForFunction(() => document.documentElement.dataset.motion === undefined, { timeout: 6000 }).catch(() => problems.push("the motion setting never went back to the system's"));
    await page.mouse.click(5, 300);
    await waitDeep(page, `.space-lead .composer`);
  }

  // Reduced motion reaches every animation, in the shell and inside spaces: the system's setting, the person's over it either way.
  {
    const moving = () => page.evaluate(() => {
      const all = new Set(document.getAnimations());
      for (const h of deepAll(".space-host")) for (const a of h.shadowRoot?.getAnimations() ?? []) all.add(a);
      return [...all].filter((a) => a.playState === "running" && Number(a.effect?.getComputedTiming().duration ?? 0) > 0).map((a) => {
        const target = a.effect instanceof KeyframeEffect ? a.effect.target : null;
        const what = a instanceof CSSAnimation ? a.animationName : a instanceof CSSTransition ? a.transitionProperty : "script";
        return `${target?.className ?? "?"} ${what}`;
      });
    });
    const surfaces = async (): Promise<string[]> => {
      const seen: string[] = [];
      await page.click("[data-profile-button]");
      seen.push(...(await moving()));
      await page.keyboard.press("Escape");
      await Bun.sleep(300);
      await clickDeep(page, ".site-nav-action");
      seen.push(...(await moving()));
      await waitDeep(page, ".composer-dialog .cm-content");
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => deepAll(".composer-dialog").length === 0, { timeout: 5000 });
      await Bun.sleep(300);
      return seen;
    };
    const setMotion = async (to: "system" | "reduced" | "full") => {
      await page.click("[data-profile-button]");
      await page.waitForSelector(`[data-motion-setting="${to}"]`, { timeout: 6000 });
      await page.$eval(`[data-motion-setting="${to}"]`, (e) => { e.scrollIntoView({ block: "nearest" }); });
      await page.click(`[data-motion-setting="${to}"]`);
      await page.waitForFunction((t) => (document.documentElement.dataset.motion ?? "system") === t, { timeout: 6000 }, to);
      await page.keyboard.press("Escape");
      await Bun.sleep(300);
    };
    await check("with motion as the system's and the system's full, opening surfaces moves", (await surfaces()).length > 0);
    await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
    const system = await surfaces();
    await check(`with the system's motion reduced, nothing moves (${system.join(", ")})`, system.length === 0);
    await setMotion("full");
    await check("the person's Full wins over the system's reduced", (await surfaces()).length > 0);
    await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "no-preference" }]);
    await setMotion("reduced");
    const person = await surfaces();
    await check(`with the person's motion reduced, nothing moves (${person.join(", ")})`, person.length === 0);
    await setMotion("system");
  }

  // Timeline: compose, like, open the thread, reply.
  await clickDeep(page, `.space-lead .composer .cm-content`);
  await page.keyboard.type("hello from a real browser");
  await clickDeep(page, `.space-lead .composer-submit`);
  await expectText(page, "hello from a real browser", "timeline post appears");
  await clickDeep(page, `.reaction[data-prop=like][aria-pressed=false]`);
  await check("a like celebrates", (await deepCount(page, ".reaction[data-celebrate]")) === 1);
  await clickText(page, ".byline-time", "s");
  await waitDeep(page, `.focused`);
  await check("the address bar shows the post's URL", (await activeUrl(page)).startsWith("https://quipline.social/post/"));
  await clickDeep(page, `.focused .replies .composer .cm-content`);
  await page.keyboard.type("replying from the thread view");
  await chord(page, "Enter");
  await expectText(page, "replying from the thread view", "reply appears in thread");
  await shot(page, "02-thread");
  await page.click(".nav-btn[title^='Back']");
  await waitDeep(page, `.space-lead .composer`);
  const backUrl = await activeUrl(page);
  await check(`back returns to the timeline (${backUrl})`, backUrl === "https://quipline.social/");

  // The nav's Post button opens a composer over the page; posting from it closes it, the post in the timeline.
  await clickDeep(page, ".site-nav-action");
  await waitDeep(page, ".composer-dialog .cm-content");
  await check("the Post button opens a composer over the page, without a formatting toolbar", (await deepCount(page, ".composer-dialog .editor-tools")) === 0);
  await clickDeep(page, ".composer-dialog .cm-content");
  await page.keyboard.type("posted from the nav button");
  await clickDeep(page, ".composer-dialog .composer-submit");
  await expectText(page, "posted from the nav button", "a post from the nav's composer appears");
  await page.waitForFunction(() => deepAll(".composer-dialog").length === 0, { timeout: 5000 }).then(() => check("the composer over the page closes once posted", true), () => check("the composer over the page closes once posted", false));
  await check("trends say what people are writing about lately", await page.evaluate(() => deepAll(".trends .trend-term").length > 0));
  const sideEdges = await page.evaluate(() => [".space-aside .search-box", ".space-aside .trends", ".space-aside .who-to-follow"].map((s) => { const r = deepAll(s)[0]?.getBoundingClientRect(); return r === undefined ? null : `${String(Math.round(r.left))}-${String(Math.round(r.right))}`; }));
  await check(`the side column's search box, trends and who to follow share their edges (${sideEdges.join(", ")})`, sideEdges.every((e) => e !== null && e === sideEdges[0]));
  await shot(page, "02b-post-dialog-trends");

  // A post with a link gets the linked page's card, read by the node; a post with pictures gets them in a grid, each with its description.
  await clickDeep(page, `.space-lead .composer .cm-content`);
  await page.keyboard.type(`frog count is in ${pondLink}`);
  await clickDeep(page, `.space-lead .composer-submit`);
  await page.waitForFunction(() => deepAll('.link-preview[data-layout="large"] .link-preview-title').some((e) => e.textContent === "The great frog count of 2026"), { timeout: 8000 }).then(() => check("a link in a post gets its page's card, read at the node's edge", true), () => check("a link in a post gets its page's card, read at the node's edge", false));
  await check("the card's picture comes through the node, not from the linked site", !requests.some((r) => r.startsWith(`http://127.0.0.1:${String(fixture.port)}`)) && requests.some((r) => r.includes("/api/preview/image")));
  {
    const picker = await page.$(">>> .space-lead input.attach-input");
    await picker?.uploadFile(frogSvg);
    await waitDeep(page, ".space-lead .attach-alt");
    await clickDeep(page, ".space-lead .attach-alt");
    await page.keyboard.type("a frog drawn badly, smiling");
    await page.keyboard.press("Tab");
    await clickDeep(page, `.space-lead .composer .cm-content`);
    await page.keyboard.type("day 318: frog");
    await shot(page, "45-quipline-attach-tray");
    await clickDeep(page, `.space-lead .composer-submit`);
    await page.waitForFunction(() => deepAll(".attachments .attachment-image").some((e) => e.getAttribute("alt") === "a frog drawn badly, smiling" && (e as HTMLImageElement).naturalWidth > 0), { timeout: 8000 }).then(() => check("a picture posted with a description is drawn with it", true), () => check("a picture posted with a description is drawn with it", false));
    await check("the composer's tray empties once the upload is done", await page.waitForFunction(() => deepAll(".space-lead .attach-file").length === 0, { timeout: 8000 }).then(() => true, () => false));
    await check("a described picture carries an ALT mark", (await deepCount(page, ".attachment-alt summary")) > 0);
    await shot(page, "45b-quipline-media-and-card");
  }
  // Editing one's own post: within the hour, from the post's header; the post then says when it was last edited and shows its versions.
  await page.evaluate(() => { deepAll("article.item").find((a) => a.textContent.includes("day 318: frog"))?.scrollIntoView({ block: "center" }); });
  await page.evaluate(() => { deepAll("article.item").find((a) => a.textContent.includes("day 318: frog"))?.querySelector<HTMLButtonElement>(".edit-open")?.click(); });
  await waitDeep(page, ".edit-form .cm-content");
  await clickDeep(page, ".edit-form .cm-content");
  await chord(page, "a");
  await page.keyboard.type("day 318: frog (a good one this time)");
  await clickDeep(page, ".edit-form .composer-submit");
  await expectText(page, "day 318: frog (a good one this time)", "an edited post shows its new words");
  await clickDeep(page, 'button.edited[data-marker="last-edited"]');
  await waitDeep(page, ".edit-history .edit-version");
  await check("the edit history lists the post's versions, newest first", await page.evaluate(() => deepAll(".edit-history .edit-version .text").map((e) => e.textContent).join("|") === "day 318: frog (a good one this time)|day 318: frog"));
  await shot(page, "46-quipline-edit-history");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => deepAll(".edit-history").length === 0, { timeout: 4000 }).then(() => check("Escape closes the edit history", true), () => check("Escape closes the edit history", false));
  {
    const tools = await page.evaluate(() => deepAll("article.item").map((a) => ({ by: [...a.querySelectorAll(".byline-name")].find((e) => e.closest("article") === a)?.textContent ?? "", edit: [...a.querySelectorAll(".edit-open")].some((e) => e.closest("article") === a) })));
    await check(`only one's own posts offer an edit (${tools.filter((t) => t.edit && t.by !== "priya ✿").map((t) => t.by).join(", ")})`, tools.some((t) => t.edit) && tools.every((t) => !t.edit || t.by === "priya ✿"));
  }

  // The second tab is the chat site: a server, a channel, a message, a thread.
  const tabs = await page.$$("[data-tab]");
  await tabs[1]?.click();
  await page.waitForFunction(() => deepAll(".spaces-item").length > 1);
  await page.evaluate(() => { deepAll(".spaces-item:not([data-home])")[0]?.click(); });
  await expectText(page, "welcome to the pond 🐸", "channel history loads");
  await clickDeep(page, `.space-trail .composer .cm-content`);
  await page.keyboard.type("typing in #general from the browser");
  await page.keyboard.press("Enter");
  await expectText(page, "typing in #general from the browser", "chat message appears");
  await check("the chat's rows are placed by interact list's render", await page.evaluate(() => { const rows = deepAll(".items-scroll > ol.items > li"); return rows.length > 2 && rows.every((li) => li.style.top !== "" && li.getAttribute("aria-posinset") !== null); }));
  await page.keyboard.type("and a second one straight after");
  await page.keyboard.press("Enter");
  await expectText(page, "and a second one straight after", "a second chat message appears");
  const grouped = await page.waitForFunction(() => deepAll(".items-scroll li[data-grouped]").some((li) => li.textContent.includes("a second one straight after")), { timeout: 5000 }).then(() => true, () => false);
  await check("a message right after one by the same author is grouped with it", grouped);
  // A nickname for this server only: the space's own profile, shown in place of the being's name here.
  await clickDeep(page, ".space-menu-open");
  await clickDeep(page, '[data-menu="profile"]');
  await waitDeep(page, '.space-profile [data-field="name"] input');
  await clickDeep(page, '.space-profile [data-field="name"] input');
  await page.keyboard.type("pondmother");
  await page.keyboard.press("Tab");
  await shot(page, "03b-server-profile");
  await page.waitForFunction(() => deepAll(".byline-name").some((e) => e.textContent === "pondmother"), { timeout: 8000 }).then(() => check("a server nickname names its member in messages there", true), () => check("a server nickname names its member in messages there", false));
  await check("and in the member list", await page.evaluate(() => deepAll(".members .member-name").some((e) => e.textContent === "pondmother")));
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => deepAll(".space-profile").length === 0, { timeout: 4000 }).then(() => check("Escape closes the server profile", true), () => check("Escape closes the server profile", false));
  await clickDeep(page, ".space-trail .composer .cm-content");
  {
    // The answer to a send arrives while the next message is half typed: nothing typed may be lost or joined to the sent one.
    const cdp = await page.createCDPSession();
    const held: string[] = [];
    cdp.on("Fetch.requestPaused", (e) => held.push(e.requestId));
    await cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*/api/act*", requestStage: "Response" }] });
    const release = async () => {
      for (const id of held.splice(0)) await cdp.send("Fetch.continueResponse", { requestId: id });
    };
    await page.keyboard.type("sent while slow");
    await page.keyboard.press("Enter");
    await page.keyboard.type("typed while ");
    await release();
    await page.keyboard.type("the answer came");
    await page.keyboard.press("Enter");
    await Bun.sleep(300);
    await release();
    await cdp.send("Fetch.disable");
    await cdp.detach();
    await expectText(page, "typed while the answer came", "a message typed while the one before was being sent");
    await check("…and neither message took the other's text", await page.evaluate(() => deepAll(".items-scroll li").every((li) => !li.textContent.includes("sent while slowtyped"))));
  }
  {
    // A post the core refuses: said beside the composer in plain words, and the text put back.
    const cdp = await page.createCDPSession();
    cdp.on("Fetch.requestPaused", (e) => void cdp.send("Fetch.fulfillRequest", { requestId: e.requestId, responseCode: 200, responseHeaders: [{ name: "content-type", value: "application/json" }], body: btoa(JSON.stringify({ ok: false, reason: "needs write" })) }));
    await cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*/api/act*", requestStage: "Request" }] });
    await page.keyboard.type("a refused message");
    await page.keyboard.press("Enter");
    const shown = await page.waitForFunction(() => deepAll(".composer-wrap > [data-failed]").length > 0, { timeout: 5000 }).then(() => true, () => false);
    await cdp.send("Fetch.disable");
    await cdp.detach();
    const said = await page.evaluate(() => { const f = deepAll(".composer-wrap > [data-failed]")[0]; return { text: f?.textContent ?? "", field: f?.parentElement?.querySelector(".cm-content")?.textContent ?? "" }; });
    await check(`a refused post is said beside the composer, in plain words (${said.text})`, shown && said.text === "You aren't allowed to do that here: it takes write access, which you don't have.");
    await check("…and its text is put back in the field", said.field === "a refused message");
    await shot(page, "03-chat-refused");
    await chord(page, "a");
    await page.keyboard.press("Backspace");
  }
  await shot(page, "03-chat");

  // Files with a message: the composer's +, a picture and a text file sent together, their progress in the tray, then drawn in the message.
  {
    const picker = await page.$(">>> .space-trail input.attach-input");
    await picker?.uploadFile(frogSvg, surveyTxt);
    await waitDeep(page, '.space-trail .attach-file[data-state="chosen"]');
    await check("chosen files are listed beside the composer before sending", (await deepCount(page, '.space-trail .attach-file[data-state="chosen"]')) === 2);
    await clickDeep(page, ".space-trail .composer .cm-content");
    await page.keyboard.type("survey results + a sketch");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => deepAll(".items-scroll .attachment-file .attachment-name").some((e) => e.textContent === "pond survey.txt") && deepAll(".items-scroll .attachment-image").some((e) => (e as HTMLImageElement).naturalWidth > 0), { timeout: 8000 }).then(() => check("a message carries its picture in place and its file as a card", true), () => check("a message carries its picture in place and its file as a card", false));
    const download = await page.evaluate(() => deepAll(".items-scroll a.attachment-download")[0]?.getAttribute("href") ?? "");
    const served = await page.evaluate(async (u) => { const r = await fetch(u); return { type: r.headers.get("content-type"), disposition: r.headers.get("content-disposition"), text: await r.text() }; }, download);
    await check(`a file is served as itself, to save under its name (${String(served.type)}, ${String(served.disposition)})`, served.type === "text/plain" && served.disposition === "attachment; filename*=UTF-8''pond%20survey.txt" && served.text.startsWith("pond, frogs"));
    await shot(page, "42-roomful-attachments");

    // An upload that fails is said where it was made, with a way to try again that works.
    const cdp = await page.createCDPSession();
    cdp.on("Fetch.requestPaused", (e) => void cdp.send("Fetch.fulfillRequest", { requestId: e.requestId, responseCode: 503, responseHeaders: [{ name: "content-type", value: "application/json" }], body: btoa(JSON.stringify({ ok: false, reason: "the relay isn't taking blobs right now" })) }));
    await cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*/api/attach*", requestStage: "Request" }] });
    expected.uploadRefused = true;
    await (await page.$(">>> .space-trail input.attach-input"))?.uploadFile(surveyTxt);
    await clickDeep(page, ".space-trail .composer .cm-content");
    await page.keyboard.type("one more file");
    await page.keyboard.press("Enter");
    const failed = await page.waitForFunction(() => deepAll('.space-trail .attach-file[data-state="failed"] .problem').some((e) => e.textContent === "The relay isn't taking blobs right now."), { timeout: 8000 }).then(() => true, () => false);
    await check("a failed upload is said in the composer's tray, in plain words", failed);
    await check("…and its message says the file isn't here yet", await page.waitForFunction(() => deepAll('.items-scroll .attachment-file[data-state="missing"]').length > 0, { timeout: 5000 }).then(() => true, () => false));
    await shot(page, "42b-roomful-upload-failed");
    await cdp.send("Fetch.disable");
    await cdp.detach();
    expected.uploadRefused = false;
    await clickDeep(page, ".space-trail .attach-retry");
    await page.waitForFunction(() => deepAll(".space-trail .attach-file").length === 0 && deepAll('.items-scroll .attachment-file[data-state="missing"]').length === 0, { timeout: 8000 }).then(() => check("trying again uploads it, and the message has its file", true), () => check("trying again uploads it, and the message has its file", false));
  }

  // Editing one's own message from its hover tools, as Discord: the field in place of the words, Enter saves, "(edited)" after.
  await page.evaluate(() => { const a = deepAll("article.item").find((x) => x.textContent.includes("and a second one straight after")); a?.scrollIntoView({ block: "center" }); a?.querySelector<HTMLButtonElement>(".item-tools .edit-open")?.click(); });
  await waitDeep(page, ".items-scroll .edit-form .cm-content");
  await check("editing draws the field in place of the message's words", await page.evaluate(() => { const a = deepAll("article.item").find((x) => x.querySelector(".edit-form") !== null); const t = a?.querySelector(".item-body > .text"); return t !== null && t !== undefined && getComputedStyle(t).display === "none"; }));
  await clickDeep(page, ".items-scroll .edit-form .cm-content");
  await chord(page, "a");
  await page.keyboard.type("and a second one, edited");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => deepAll("article.item").some((a) => a.textContent.includes("and a second one, edited") && a.querySelector('.edited[data-marker="edited"]')?.textContent === "(edited)"), { timeout: 8000 }).then(() => check("an edited message says (edited)", true), () => check("an edited message says (edited)", false));
  await check("someone else's message has no edit tool", await page.evaluate(() => deepAll("article.item").filter((a) => a.textContent.includes("it's beautiful. i'm crying")).every((a) => a.querySelector(".edit-open") === null)));
  await shot(page, "43-roomful-edited");

  // A link in a message gets an embed beside it, as Discord's.
  await clickDeep(page, ".space-trail .composer .cm-content");
  await page.keyboard.type(`look what the survey found ${pondLink}`);
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => deepAll('.items-scroll .link-preview[data-layout="card"] .link-preview-title').some((e) => e.textContent === "The great frog count of 2026"), { timeout: 8000 }).then(() => check("a link in a message gets its page's embed", true), () => check("a link in a message gets its page's embed", false));
  await shot(page, "44-roomful-link-preview");
  // Discord's threads (Round 20): one started from a message's hover tools, named, opened beside the channel; its box under the starter; the channel list's threads; the header's threads list; archiving.
  {
    await page.evaluate(() => { const a = deepAll("article.item").find((x) => x.textContent.includes("typing in #general from the browser")); a?.scrollIntoView({ block: "center" }); a?.querySelector<HTMLButtonElement>('.item-tool[data-tool="thread"]')?.click(); });
    await waitDeep(page, ".thread-start-name input");
    await page.waitForFunction(() => deepAll(".thread-start-starter").some((s) => s.textContent.includes("typing in #general from the browser")), { timeout: 8000 }).then(() => check("Create Thread opens beside the channel with the message it starts from", true), () => check("Create Thread opens beside the channel with the message it starts from", false));
    await clickDeep(page, ".thread-start-name input");
    await page.keyboard.type("browser thread");
    await clickDeep(page, ".thread-start .composer .cm-content");
    await page.keyboard.type("first words in the thread");
    await page.keyboard.press("Enter");
    await waitDeep(page, ".thread-view-name");
    await check("the new thread opens beside the channel", (await page.evaluate(() => deepAll(".thread-view-name")[0]?.textContent)) === "browser thread");
    await expectText(page, "first words in the thread", "the thread's first message");
    await clickDeep(page, ".thread-view .composer .cm-content");
    await page.keyboard.type("a second message in it");
    await page.keyboard.press("Enter");
    const counted = await page.waitForFunction(() => deepAll(".item-threads .thread-summary").some((s) => s.textContent.includes("browser thread") && s.querySelector(".thread-summary-count")?.textContent === "2 Messages"), { timeout: 8000 }).then(() => true, () => false);
    await check("the starter shows the thread's name, \"2 Messages\" and its latest message", counted && (await page.evaluate(() => deepAll(".item-threads .thread-summary").some((s) => s.textContent.includes("a second message in it")))));
    await page.evaluate(() => { deepAll(".item-threads .thread-summary").find((s) => s.textContent.includes("browser thread"))?.scrollIntoView({ block: "center" }); });
    await settledMotion(page);
    await shot(page, "77-roomful-thread-from-message");
    await check("the thread is under its channel in the channel list", await page.evaluate(() => deepAll(".channel-threads .channel-thread-name").some((e) => e.textContent === "browser thread")));
    await check("a thread from a message has its members: the one who started it", (await page.evaluate(() => deepAll(".space-thread .thread-members-count")[0]?.textContent)) === "1");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => deepAll(".thread-view").length === 0, { timeout: 4000 }).then(() => check("Escape closes the thread", true), () => check("Escape closes the thread", false));
    await shot(page, "78-roomful-channel-threads");
    await clickDeep(page, ".threads-browser-open");
    await waitDeep(page, ".threads-browser-row");
    await check("the threads list says joined threads and other active ones", await page.evaluate(() => { const h = deepAll(".threads-browser-section h3").map((e) => e.textContent); return h.includes("2 joined threads") && h.includes("1 other active thread"); }));
    await shot(page, "79-roomful-threads-browser");
    await clickDeep(page, '.threads-browser-tabs [role="tab"]:last-child');
    await check("archived threads are listed apart: one quiet longer than it was made to stay open", await page.evaluate(() => deepAll(".threads-browser-row .threads-browser-name").map((e) => e.textContent).join(",") === "pond cleanup day"));
    await shot(page, "79b-roomful-threads-archived");
    await clickDeep(page, '.threads-browser-tabs [role="tab"]:first-child');
    await page.evaluate(() => { deepAll(".threads-browser-row").find((r) => r.textContent.includes("browser thread"))?.click(); });
    await waitDeep(page, ".space-thread .thread-archive-toggle");
    await clickDeep(page, ".space-thread .thread-archive-toggle");
    await page.waitForFunction(() => deepAll(".thread-view-archived").length > 0, { timeout: 8000 }).then(() => check("archiving by hand marks the thread archived", true), () => check("archiving by hand marks the thread archived", false));
    await check("…and takes it out of the channel list", await page.evaluate(() => !deepAll(".channel-threads .channel-thread-name").some((e) => e.textContent === "browser thread")));
    await clickDeep(page, ".space-thread .thread-archive-toggle");
    await page.waitForFunction(() => deepAll(".thread-view-archived").length === 0 && deepAll(".channel-threads .channel-thread-name").some((e) => e.textContent === "browser thread"), { timeout: 8000 }).then(() => check("unarchiving brings it back", true), () => check("unarchiving brings it back", false));
    await page.keyboard.press("Escape");

    // A forum channel: the channel's own composition in the server's frame, posts as threads with tags; list and gallery; a new post with tags; filtering by tag.
    await clickText(page, ".channel", "pond-log");
    await waitDeep(page, ".space-forum-bar .thread-start-open");
    await check("a forum channel draws its posts in place of the conversation, without the chat's composer", (await deepCount(page, ".space-conversation .thread-summary-name")) === 3 && (await deepCount(page, ".space-trail .composer")) === 0);
    await check("posts carry their tags with the channel's emoji", await page.evaluate(() => deepAll(".space-conversation .labels .label-pill").some((p) => p.textContent === "🐸sighting")));
    await check("the most recently active post is first", (await page.evaluate(() => deepAll(".space-conversation .thread-summary-name")[0]?.textContent)) === "heron or leaf? be honest");
    await shot(page, "80-roomful-forum-list");
    await clickDeep(page, '.choice-option[data-value="gallery"]');
    await page.waitForFunction(() => deepAll(".space")[0]?.getAttribute("data-set-roomful-forum-layout") === "gallery", { timeout: 6000 }).then(() => check("the gallery layout is the viewer's setting", true), () => check("the gallery layout is the viewer's setting", false));
    await shot(page, "80b-roomful-forum-gallery");
    await clickDeep(page, '.choice-option[data-value="list"]');
    await clickDeep(page, ".thread-start-open");
    await clickDeep(page, ".space-forum-bar .thread-start-name input");
    await page.keyboard.type("frogspawn at the reservoir!");
    await page.evaluate(() => { deepAll(".space-forum-bar .label-choice").filter((b) => ["sighting", "question"].some((t) => b.textContent.includes(t))).forEach((b) => { b.click(); }); });
    await clickDeep(page, ".space-forum-bar .thread-start .composer .cm-content");
    await page.keyboard.type("loads of it by the reeds. is it early this year?");
    await shot(page, "80c-roomful-forum-new-post");
    await clickDeep(page, ".space-forum-bar .thread-start .composer-submit");
    await page.waitForFunction(() => deepAll(".thread-view-name")[0]?.textContent === "frogspawn at the reservoir!", { timeout: 8000 }).then(() => check("a new post opens beside the forum", true), () => check("a new post opens beside the forum", false));
    await check("…and is listed first with its two tags", await page.evaluate(() => { const first = deepAll(".space-conversation article.item")[0]; return first?.querySelector(".thread-summary-name")?.textContent === "frogspawn at the reservoir!" && first.querySelectorAll(".label-pill").length === 2; }));
    await page.keyboard.press("Escape");
    await page.evaluate(() => { deepAll(".label-filter-choice").find((b) => b.textContent.includes("art"))?.click(); });
    await page.waitForFunction(() => deepAll(".space-conversation .thread-summary-name").map((e) => e.textContent).join(",") === "heron or leaf? be honest", { timeout: 6000 }).then(() => check("filtering by a tag lists only posts carrying it", true), () => check("filtering by a tag lists only posts carrying it", false));
    await clickDeep(page, ".label-filter-clear");
    await clickText(page, ".channel", "general");
    await expectText(page, "typing in #general from the browser", "back in #general after the forum");
  }
  await clickText(page, ".channel", "games-n-stuff");
  await expectText(page, "noughts and crosses", "game embed in #games-n-stuff");

  // The layout editor, as the server's owner, from its settings: select, configure, undo, move, add, publish.
  const serverOwner = await demoBeing("priya");
  const layoutBack = await remember(serverOwner, await heldNamed(serverOwner, "place.server", "pond"), "composition");
  await clickDeep(page, ".space-menu-open");
  await clickDeep(page, '[data-menu="settings"]');
  await clickDeep(page, '.settings-nav [data-section="developer"]');
  await clickDeep(page, '[data-open="layout"]');
  await page.waitForSelector(".layout-editor");
  await page.waitForFunction(() => document.querySelectorAll('.layout-box[data-kind="entry"]').length > 5, { timeout: 5000 }).catch(() => problems.push("the layout editor outlines no parts"));
  await check("the space's regions and parts are outlined and named on the page", await page.evaluate(() => [...document.querySelectorAll(".layout-box-label")].some((l) => l.textContent === "Member list")));
  await shot(page, "31-layout-editor");
  const boxOf = (name: string) => page.evaluate((n) => { const b = document.querySelector(`.layout-box[data-name="${n}"]`)?.getBoundingClientRect(); return b ? { x: b.left, y: b.top, w: b.width, h: b.height } : null; }, name);
  const headerOrder = () => page.evaluate(() => deepAll(".space-header > .layout-entry").map((e) => e.dataset.module ?? ""));
  const title = await boxOf("title");
  if (title === null) throw new Error("no title box");
  await page.mouse.click(title.x + title.w / 2, title.y + title.h / 2);
  await page.waitForSelector(".layout-inspector-title");
  await check("pressing a part selects it and names it for people", (await page.$eval(".layout-inspector-title", (e) => e.textContent)) === "Title");
  await page.click('[data-option="rename"] input');
  await page.waitForFunction(() => deepAll("button.title-name").length > 0, { timeout: 3000 }).catch(() => problems.push("an option changed in the editor isn't drawn live"));
  await check("an option set in the editor shows on the page at once", (await deepCount(page, "button.title-name")) > 0);
  await page.click(".layout-hint");
  await chord(page, "z");
  await check("undo takes the option back", (await deepCount(page, "button.title-name")) === 0);
  await chord(page, "z", true);
  await check("redo puts it back", (await deepCount(page, "button.title-name")) > 0);
  const orderWas = await headerOrder();
  const toggleBox = await boxOf("toggle");
  const titleBox = await boxOf("title");
  if (toggleBox === null || titleBox === null) throw new Error("no header boxes");
  await page.mouse.move(toggleBox.x + toggleBox.w / 2, toggleBox.y + toggleBox.h / 2);
  await page.mouse.down();
  await page.mouse.move(titleBox.x + 30, titleBox.y + titleBox.h / 2, { steps: 8 });
  await Bun.sleep(150);
  await shot(page, "32-layout-dragging");
  await page.mouse.up();
  await Bun.sleep(400);
  const moved = await headerOrder();
  await check(`dragging a part moves it within its region (${orderWas.join(",")} -> ${moved.join(",")})`, moved[0] === "toggle" && moved.includes("title"));
  const toggleNow = await boxOf("toggle");
  if (toggleNow !== null) await page.mouse.click(toggleNow.x + toggleNow.w / 2, toggleNow.y + toggleNow.h / 2);
  await page.click('[data-action="add-after"]');
  await page.waitForSelector(".layout-picker-search");
  await page.type(".layout-picker-search", "side card about");
  await page.hover('.layout-picker [data-module="about"]');
  await page.waitForFunction(() => deepAll(".space-header .about").length > 0, { timeout: 3000 }).catch(() => problems.push("pointing at a part in the picker doesn't preview it"));
  await check("pointing at a part in the picker previews it in place", (await deepCount(page, ".space-header .about")) > 0);
  await shot(page, "33-layout-picker-preview");
  await page.click('.layout-picker [data-module="about"]');
  await Bun.sleep(300);
  await check("picking places it after the selected part", (await headerOrder()).join(",").startsWith("toggle,about,title"));
  await page.click('[data-save="everyone"]');
  await page.waitForFunction(() => document.querySelector(".layout-status")?.textContent === "Published for everyone", { timeout: 6000 }).catch(() => problems.push("the layout was never published"));
  await shot(page, "34-layout-published");
  await page.click(".layout-editor .close");
  await Bun.sleep(1200);
  await check("the published layout is the server's, after the editor closes", (await deepCount(page, ".space-header .about")) === 1 && (await deepCount(page, "button.title-name")) > 0);
  // Arranging the page for oneself, from the browser's site information: take a part out, then go back to the space's own.
  await page.click(".omni-lock");
  await page.click('.site-info [data-info="arrange"]');
  await page.waitForSelector(".layout-editor");
  await page.waitForSelector('.layout-box[data-name="about"]');
  const sortBox = await boxOf("about");
  if (sortBox !== null) await page.mouse.click(sortBox.x + sortBox.w / 2, sortBox.y + sortBox.h / 2);
  await page.waitForSelector('.layout-inspector [data-action="remove"]');
  await page.click('.layout-inspector [data-action="remove"]');
  await page.click('[data-save="mine"]');
  await page.waitForFunction(() => document.querySelector(".layout-status")?.textContent === "Saved for you", { timeout: 6000 }).catch(() => problems.push("the viewer's own layout was never saved"));
  await page.click(".layout-editor .close");
  await Bun.sleep(1200);
  await check("the viewer's own layout applies to them", (await deepCount(page, ".space-header .about")) === 0);
  await page.click(".omni-lock");
  await page.click('.site-info [data-info="arrange"]');
  await page.waitForSelector('[data-save="reset"]');
  await page.click('[data-save="reset"]');
  await page.click(".layout-editor .close");
  await Bun.sleep(1200);
  await check("going back to the space's own layout", (await deepCount(page, ".space-header .about")) === 1);
  await layoutBack();
  await page.waitForFunction(() => deepAll(".space-header .about").length === 0 && deepAll("button.title-name").length === 0, { timeout: 6000 }).then(() => check("the server's layout is as it was before the editor's steps", true), () => check("the server's layout is as it was before the editor's steps", false));

  // A member's name opens their card beside it, as a chat client does; the card opens their full profile.
  const before = await tabCount(page);
  await clickText(page, ".member", "tomek");
  await waitDeep(page, ".person-card .person-name");
  await check("a member opens a profile card in place, not another site", (await tabCount(page)) === before && (await activeUrl(page)).startsWith("https://roomful.chat/"));
  await shot(page, "05-roomful-profile-card");
  await clickDeep(page, ".person-full");
  await waitDeep(page, ".person-modal");
  await clickDeep(page, '.person-tabs [data-tab="servers"]');
  await expectText(page, "pond people", "the full profile lists mutual servers");
  await shot(page, "05-roomful-full-profile");
  await page.keyboard.press("Escape");
  await Bun.sleep(300);
  await check("Escape closes the profile", (await deepCount(page, ".person-modal")) === 0);
  // Replies, as a chat client does them: a bar over the composer, a preview line over the sent message.
  await page.evaluate(() => { deepAll(".item").at(-1)?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })); });
  await clickDeep(page, '.items-scroll li:last-child [data-tool="reply"]');
  await waitDeep(page, ".reply-bar");
  await check("the composer says who is being answered", await page.evaluate(() => (deepAll(".reply-bar")[0]?.textContent ?? "").includes("Replying to")));
  await clickDeep(page, `.space-trail .composer .cm-content`);
  await page.keyboard.type("answering that one");
  await page.keyboard.press("Enter");
  await expectText(page, "answering that one", "the reply is sent into the channel");
  await waitDeep(page, ".reply-preview[data-of]");
  await check("the reply carries a one-line preview of what it answers", (await deepCount(page, ".reply-preview[data-of]")) > 0 && (await deepCount(page, ".reply-bar")) === 0);
  await shot(page, "05-roomful-reply");
  await clickDeep(page, ".reply-preview[data-of]");
  await waitDeep(page, ".item[data-flash]");
  await check("opening the preview marks the original", (await deepCount(page, ".item[data-flash]")) === 1);
  // Reacting from the picker, and who reacted.
  await clickDeep(page, '.items-scroll li:last-child [data-tool="react"]');
  await waitDeep(page, ".reaction-picker");
  await clickDeep(page, ".reaction-picker-search");
  await page.keyboard.type("fire");
  await Bun.sleep(200);
  await check("the picker finds the space's reaction by name", (await deepCount(page, '.reaction-picker-section[data-group="offered"] button')) === 1);
  await check("and every emoji of that name besides", (await deepCount(page, '.reaction-picker-section[data-group="travel-places"] button')) > 0);
  await shot(page, "05-roomful-reaction-picker");
  await clickDeep(page, ".reaction-picker-grid button");
  await waitDeep(page, '.reaction[data-value="🔥"]');
  await clickDeep(page, ".reaction-who");
  await waitDeep(page, ".who-reacted-person");
  await check("who reacted lists the people behind a reaction", await page.evaluate(() => deepAll(".who-reacted-person").length > 0));
  await shot(page, "05-roomful-who-reacted");
  await page.keyboard.press("Escape");
  // The server's own settings, from its name, for its owner.
  await clickDeep(page, ".space-menu-open");
  await clickDeep(page, '[data-menu="settings"]');
  await waitDeep(page, ".settings-layer");
  await clickDeep(page, '.settings-nav [data-section="Roles"]');
  await waitDeep(page, ".roles-list");
  await shot(page, "05-roomful-server-settings");
  await page.keyboard.press("Escape");
  await Bun.sleep(300);
  // The user panel, and the viewer's own account settings.
  await clickDeep(page, '.user-panel [data-tool="settings"]');
  await waitDeep(page, ".settings-layer .identity-form");
  await shot(page, "05-roomful-user-settings");
  await page.keyboard.press("Escape");
  await Bun.sleep(300);
  // A tab of its own for the timeline site, as a person opens one.
  await page.click(".btab-new");
  await Bun.sleep(300);
  await page.keyboard.type("quipline.social");
  await page.keyboard.press("Enter");
  await waitDeep(page, ".site-nav");
  await check("a new tab opens the timeline site", (await activeUrl(page)) === "https://quipline.social/");


  // Ctrl+T, type part of a site's name, pick it from the suggestions.
  await chord(page, "t");
  await check("Ctrl+T opens a new tab with the address bar focused", (await page.evaluate(() => document.activeElement?.className)) === "omni-input");
  await page.keyboard.type("threadh");
  await page.waitForSelector(".omni-item");
  await shot(page, "06-address-suggestions");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await waitDeep(page, `.item`);
  await check("the suggestion opens the forum", (await activeUrl(page)).startsWith("https://threadhouse.forum/"));
  await check("this community's own composition has no downvotes", (await deepCount(page, '.reaction[data-value="-1"]')) === 0 && (await deepCount(page, '.reaction[data-value="1"]')) > 0);
  const scoreOf = () => page.evaluate(() => deepAll(".reactions-score")[0]?.textContent ?? "");
  const scoreBefore = await scoreOf();
  await clickDeep(page, `.reaction[data-value="1"]`);
  await Bun.sleep(1500);
  const scoreAfter = await scoreOf();
  await check(`voting changes the score (${scoreBefore} -> ${scoreAfter})`, scoreBefore !== scoreAfter);
  await shot(page, "07-forum");
  await clickText(page, ".heading a", "best frog");
  await waitDeep(page, `.focused`);
  await settledMotion(page);
  // Markdown renders as it is typed, and the comment is drawn by the reader the same way.
  const reply = `${S}.focused .item[data-depth="0"] > .item-content > .item-foot > .replies > .composer`;
  await page.waitForSelector(`${reply} .cm-content`);
  await page.click(`${reply} .cm-content`);
  await page.keyboard.type("commenting from the **browser**, with `code` and a [link](https://jotter.notes/)");
  await page.keyboard.press("Enter");
  await page.keyboard.type("> and a quote");
  await check("bold is drawn while typing", (await page.$(`${reply} .cm-content strong`)) !== null);
  await check("a quote is drawn while typing", (await page.$(`${reply} .cm-content blockquote`)) !== null);
  await shot(page, "08a-forum-typing-markdown");
  await page.click(`${reply} [data-tool="format.italic"]`);
  await page.keyboard.type("slanted");
  await check("the italic tool writes emphasis", (await page.$(`${reply} .cm-content em`)) !== null);
  await chord(page, "Enter");
  await expectText(page, "commenting from the", "forum comment appears");
  await check(
    "the comment is drawn by the reader: bold, code, link and quote, no marks",
    await page.evaluate(() => deepAll(".item .text").some((e) => e.querySelector("strong") !== null && e.querySelector("code") !== null && e.querySelector("a[href='https://jotter.notes/']") !== null && e.querySelector("blockquote") !== null && !e.textContent.includes("**"))),
  );
  await shot(page, "08-forum-post");
  // Editing a comment one wrote, from under it; the comment then says when it was edited, as a forum does.
  await page.evaluate(() => { deepAll("article.item").find((a) => a.querySelector(":scope > .item-content > .item-body > .text")?.textContent.includes("commenting from the") === true)?.querySelector<HTMLButtonElement>(":scope > .item-content > .item-head > .edit-open")?.click(); });
  await waitDeep(page, ".edit-form .cm-content");
  await clickDeep(page, ".edit-form .cm-content");
  await chord(page, "a");
  await page.keyboard.type("commenting from the browser (fixed a typo)");
  await chord(page, "Enter");
  await page.waitForFunction(() => deepAll("article.item").some((a) => a.textContent.includes("commenting from the browser (fixed a typo)") && (a.querySelector('.edited[data-marker="edited-ago"]')?.textContent ?? "").startsWith("Edited ")), { timeout: 8000 }).then(() => check("an edited comment says when it was edited", true), () => check("an edited comment says when it was edited", false));
  await shot(page, "08b-forum-edited");

  // The palette: open it with its key, filter, pick with Enter.
  await chord(page, "k");
  await page.waitForSelector(".palette:popover-open");
  await shot(page, "17-palette-open");
  await page.keyboard.type("jotter");
  const options = await page.$$eval(".palette-option", (els) => els.map((e) => e.textContent));
  await check(`the palette filters to the query (${options.join(" | ")})`, options.length === 1 && (options[0] ?? "").includes("Open Jotter"));
  await check("the field names the active option", (await page.$eval(".palette-input", (e) => e.getAttribute("aria-activedescendant"))) === "palette-app-notes");
  await shot(page, "18-palette-filtered");
  const tabsBeforePick = await tabCount(page);
  await page.keyboard.press("Enter");
  await page.waitForSelector(".space-frame >>> .tree");
  await check("picking runs the command (a Jotter tab opens)", (await tabCount(page)) === tabsBeforePick + 1 && (await activeUrl(page)).startsWith("https://jotter.notes/"));
  await check("the palette closed", (await page.$(".palette:popover-open")) === null);
  await chord(page, "w");

  // The cheatsheet opens on ? and lists the commands with their keys, from the page with nothing being written in.
  await page.evaluate(() => {
    let at = document.activeElement;
    while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
    if (at instanceof HTMLElement) at.blur();
  });
  await page.keyboard.type("?");
  await page.waitForSelector(".cheatsheet:popover-open");
  await expectText(page, "Command palette", "the cheatsheet lists the palette");
  await shot(page, "19-cheatsheet");
  await page.keyboard.press("Escape");
  await check("Escape closes the cheatsheet", (await page.$(".cheatsheet:popover-open")) === null);

  // Rebinding: the palette onto alt+p, from the settings page; the old key stops working and the new one opens it.
  await page.click("[data-profile-button]");
  await page.click('[data-menu="keys"]');
  await page.waitForSelector(".keybind-settings [data-keybinds]");
  await shot(page, "20-keybind-settings");
  const rebound = await page.evaluate(() => {
    const row = [...document.querySelectorAll<HTMLElement>(".keybind-settings [role=group] > *")].find((r) => r.textContent.startsWith("Command palette"));
    const chip = row?.querySelector<HTMLElement>('[data-keybinds="keys"]');
    chip?.click();
    return chip !== null && chip !== undefined;
  });
  await check("the palette's binding can be clicked to record", rebound);
  await Bun.sleep(200);
  await shot(page, "21-recording");
  await page.keyboard.down("Alt");
  await page.keyboard.press("p");
  await page.keyboard.up("Alt");
  await Bun.sleep(1300);
  await shot(page, "22-rebound");
  await check("the row shows the new key and is marked changed", await page.evaluate(() => [...document.querySelectorAll<HTMLElement>(".keybind-settings [data-changed]")].some((r) => r.textContent.startsWith("Command palette"))));
  await chord(page, "k");
  await Bun.sleep(300);
  await check("the old key no longer opens the palette", (await page.$(".palette:popover-open")) === null);
  await page.keyboard.down("Alt");
  await page.keyboard.press("p");
  await page.keyboard.up("Alt");
  await Bun.sleep(300);
  await check("the new key opens the palette", (await page.$(".palette:popover-open")) !== null);
  await page.keyboard.press("Escape");

  // A conflict: recording Ctrl+L (Go to address) for the palette asks first.
  await page.evaluate(() => {
    const row = [...document.querySelectorAll<HTMLElement>(".keybind-settings [role=group] > *")].find((r) => r.textContent.startsWith("Command palette"));
    row?.querySelector<HTMLElement>('[data-keybinds="add"]')?.click();
  });
  await Bun.sleep(200);
  await chord(page, "l");
  await Bun.sleep(300);
  await check("taking another command's key asks first", (await page.$('.keybind-settings [data-keybinds="conflict"]')) !== null);
  await check("recording a key does not run the command it is bound to", (await activeUrl(page)) === "about:keys" && !(await page.evaluate(() => document.activeElement?.classList.contains("omni-input") ?? false)));
  await shot(page, "23-conflict");
  await page.keyboard.press("Escape");
  await page.evaluate(() => {
    document.querySelector<HTMLElement>('.keybind-settings [data-keybinds="reset-all"]')?.click();
  });
  await chord(page, "w");

  // Ctrl+Tab cycles, middle-click closes, Ctrl+W closes.
  const n = await tabCount(page);
  const first = await page.$eval(".btab[aria-selected=true]", (e) => e.getAttribute("data-tab"));
  await chord(page, "Tab");
  await check("Ctrl+Tab moves to the next tab", (await page.$eval(".btab[aria-selected=true]", (e) => e.getAttribute("data-tab"))) !== first);
  const last = (await page.$$("[data-tab]")).at(-1);
  if (last) {
    const box = await last.boundingBox();
    if (box) await page.mouse.click(box.x + 40, box.y + box.height / 2, { button: "middle" });
  }
  await Bun.sleep(300);
  await check("middle-click closes a tab", (await tabCount(page)) === n - 1);
  await chord(page, "w");
  await check("Ctrl+W closes the current tab", (await tabCount(page)) === n - 2);

  // Drag a tab along the strip: it follows the pointer, the others slide aside, it settles on release.
  const order = async () => page.$$eval("[data-tab]", (ts) => ts.map((t) => t.getAttribute("data-tab")).join(","));
  const was = await order();
  const handles = await page.$$("[data-tab]");
  const firstBox = await handles[0]?.boundingBox();
  const lastBox = await handles.at(-1)?.boundingBox();
  if (firstBox && lastBox) {
    const y = firstBox.y + firstBox.height / 2;
    await page.mouse.move(firstBox.x + 60, y);
    await page.mouse.down();
    const steps = 12;
    for (let i = 1; i <= steps; i++) {
      await page.mouse.move(firstBox.x + 60 + ((lastBox.x + lastBox.width / 2 - firstBox.x - 60) * i) / steps, y);
      await Bun.sleep(40);
      if (i === 4 || i === 8) await shot(page, `15-tab-drag-frame-${String(i)}`);
    }
    const shifted = await page.$$eval("[data-tab]", (ts) => ts.filter((t) => (t as HTMLElement).style.transform !== "").length);
    await check(`while dragging, the dragged tab and the ones it passes are moved by transforms (${String(shifted)})`, shifted >= 2);
    await page.mouse.up();
    await Bun.sleep(60);
    await shot(page, "16-tab-drop-settling");
    await Bun.sleep(300);
  }
  await check(`dragging a tab reorders the strip (${was} -> ${await order()})`, (await order()) !== was);
  const beforeKeys = await order();
  await page.click(".viewport");
  await chord(page, "PageUp", true);
  await check(`Ctrl+Shift+PageUp moves the current tab (${beforeKeys} -> ${await order()})`, (await order()) !== beforeKeys);

  // Icon sets, from the profile menu: moving one up makes it the first the shell's icons come from.
  const backSet = () => page.$eval(".nav-btn[title^='Back'] .icon", (e) => e.getAttribute("data-set"));
  await check(`the shell's icons are SVG from the first set (${String(await backSet())})`, (await backSet()) === "lucide");
  await page.click("[data-profile-button]");
  await page.waitForSelector('[data-icon-set="phosphor"]');
  await shot(page, "15-icon-sets");
  await page.click('[data-icon-set="phosphor"] .menu-icons-move');
  await page.waitForFunction(() => document.querySelector('.menu-icons-order li[data-icon-set="phosphor"]')?.previousElementSibling?.getAttribute("data-icon-set") === "lucide", { timeout: 6000 }).catch(() => undefined);
  await page.click('[data-icon-set="phosphor"] .menu-icons-move');
  await page.waitForFunction(() => document.querySelector(".nav-btn[title^='Back'] .icon")?.getAttribute("data-set") === "phosphor", { timeout: 6000 }).catch(() => undefined);
  await check(`moving Phosphor first draws the shell's icons from it (${String(await backSet())})`, (await backSet()) === "phosphor");
  await shot(page, "15-icon-sets-phosphor");
  await page.click('[data-icon-set="phosphor"] .menu-icons-move:nth-of-type(2)');
  await page.click('[data-icon-set="phosphor"] .menu-icons-move:nth-of-type(2)');
  await page.waitForFunction(() => document.querySelector(".nav-btn[title^='Back'] .icon")?.getAttribute("data-set") === "lucide", { timeout: 6000 }).catch(() => undefined);
  await page.keyboard.press("Escape");

  // Vertical tabs, from the profile menu's settings.
  await page.click("[data-profile-button]");
  await clickText(page, ".menu-row", "Vertical tabs");

  // DMs, by address.
  await address(page, "roomful.chat");
  await page.evaluate(() => { deepAll(".channel").find((c) => c.querySelector(".channel-name")?.textContent === "tomek")?.click(); });
  await expectText(page, "did you see dae's heron", "DM history loads");
  await shot(page, "10-dm");
  // Group DMs show who's in them, as servers do (lost in Round 6), and the member list is toggled from the header and remembered.
  await page.evaluate(() => { deepAll(".channel").find((c) => c.querySelector(".channel-name")?.textContent === "group chat (do not leave)")?.click(); });
  await waitDeep(page, ".space-aside .members .member");
  await check("a group DM lists its members", await page.evaluate(() => deepAll(".space-aside .member").length >= 2));
  await shot(page, "10-group-dm-members");
  await clickDeep(page, '.toggle[data-setting="roomful.members"]');
  await page.waitForFunction(() => deepAll('.space-aside[data-shown="false"]').length === 1, { timeout: 5000 }).catch(() => problems.push("the member list toggle didn't hide the list"));
  await address(page, "roomful.chat");
  await page.evaluate(() => { deepAll(".spaces-item:not([data-home])")[0]?.click(); });
  await waitDeep(page, ".space-aside");
  await Bun.sleep(600);
  await check("hiding the member list is remembered, across group DMs and servers", (await deepCount(page, '.space-aside[data-shown="false"]')) === 1);
  await clickDeep(page, '.toggle[data-setting="roomful.members"]');
  await page.waitForFunction(() => deepAll('.space-aside[data-shown="true"]').length === 1, { timeout: 5000 }).catch(() => problems.push("the member list toggle didn't show the list again"));
  // A group DM is renamed from its header.
  await address(page, "roomful.chat");
  await page.evaluate(() => { deepAll(".channel").find((c) => c.querySelector(".channel-name")?.textContent === "group chat (do not leave)")?.click(); });
  await clickDeep(page, "button.title-name");
  await page.keyboard.down(mod);
  await page.keyboard.press("a");
  await page.keyboard.up(mod);
  await page.keyboard.type("the pond committee");
  await page.keyboard.press("Enter");
  await expectText(page, "the pond committee", "a group DM is renamed");
  // A new server, from the rail.
  await clickDeep(page, '.create-space[data-kind="place.server"]');
  await waitDeep(page, ".create-space-dialog input");
  await shot(page, "10-create-server");
  await clickDeep(page, ".create-space-dialog button.primary");
  await expectText(page, "general", "a new server opens with its #general");

  // A client theme, chosen from the profile menu: the page and every space follow.
  const surface = () => page.evaluate(() => { const i = deepAll(".space-side")[0]; return i ? getComputedStyle(i).backgroundColor : ""; });
  const themeWas = { body: await page.evaluate(() => getComputedStyle(document.body).backgroundColor), space: await surface() };
  await page.click("[data-profile-button]");
  await page.waitForSelector('[data-theme="Night"]');
  await page.click('[data-theme="Night"]');
  await Bun.sleep(1500);
  const now = { body: await page.evaluate(() => getComputedStyle(document.body).backgroundColor), space: await surface() };
  await check(`the Night theme reaches the page (${themeWas.body} -> ${now.body}) and inside the space (${themeWas.space} -> ${now.space})`, now.body === "rgb(21, 23, 28)" && now.space !== themeWas.space);
  await shot(page, "25-theme-night");
  await page.click("[data-profile-button]");
  await page.waitForSelector('[data-theme="Daylight"]');
  await page.click('[data-theme="Daylight"]');
  await Bun.sleep(1000);
  await check("back to the Daylight theme", (await page.evaluate(() => getComputedStyle(document.body).backgroundColor)) === themeWas.body);
  {
    // A theme that can't be saved (the node not answering): the menu stays open and says so beside the themes, and the theme stays as it was.
    const cdp = await page.createCDPSession();
    // The browser logs the refused connection itself.
    expected.notAnswering = true;
    cdp.on("Fetch.requestPaused", (e) => void cdp.send("Fetch.failRequest", { requestId: e.requestId, errorReason: "ConnectionRefused" }));
    await cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*/api/act*", requestStage: "Request" }] });
    await page.click("[data-profile-button]");
    await page.waitForSelector('[data-theme="Night"]');
    await page.click('[data-theme="Night"]');
    const shown = await page.waitForSelector(".menu-themes [data-failed]", { timeout: 5000 }).then(() => true, () => false);
    await cdp.send("Fetch.disable");
    await cdp.detach();
    await check(`a theme that couldn't be saved is said in the menu (${shown ? await page.$eval(".menu-themes [data-failed]", (e) => e.textContent) : "nothing said"})`, shown && (await page.$eval(".menu-themes [data-failed]", (e) => e.textContent)) === "This node isn't answering. Check your connection, then try again.");
    await check("…and the theme chosen is still the saved one", (await page.$eval('[data-theme="Daylight"]', (e) => (e as HTMLInputElement).checked)) && (await page.evaluate(() => getComputedStyle(document.body).backgroundColor)) === themeWas.body);
    expected.notAnswering = false;
    await shot(page, "25-theme-not-saved");
    await page.keyboard.press("Escape");
  }
  await Bun.sleep(1000);

  // Photos and stories as Tomek.
  await asDevice(page, "tomek's laptop");
  await address(page, "https://photoloop.pics/");
  await waitDeep(page, `.media-image`, { timeout: 6000 }).catch(() => problems.push("no photos as tomek"));
  await Bun.sleep(1000);
  const loaded = await page.evaluate(() => deepAll(".media-image").filter((i) => (i as HTMLImageElement).naturalWidth > 0).length);
  await check(`photos load (${String(loaded)})`, loaded > 0);
  await shot(page, "11-photos");
  if ((await deepCount(page, ".story")) > 0) {
    await clickDeep(page, `.story`);
    await waitDeep(page, `.story-card`);
    await shot(page, "12-story");
    await page.keyboard.press("Escape");
  } else problems.push("no stories bar for tomek");

  // An owner-styled space seen by someone else: Wren styled her own profile; Tomek sees it her way.
  await address(page, "quipline.social");
  await clickText(page, ".byline-name", "wren");
  await waitDeep(page, `.profile-name`);
  await Bun.sleep(600);
  const wrenBg = await page.evaluate(() => { const s = deepAll(".space")[0]; return s ? getComputedStyle(s).backgroundColor : ""; });
  await check(`Wren's profile is drawn with her stylesheet for Tomek (${wrenBg})`, wrenBg === "rgb(14, 26, 43)");
  await check("Tomek can't edit Wren's profile or its look", (await deepCount(page, ".profile-edit")) === 0);
  await shot(page, "26-owner-styled-seen-by-tomek");

  // The lock's site information: owners' styles per site, kept in Tomek's prefs, for every space on the site.
  const spaceBg = () => page.evaluate(() => { const s = deepAll(".space")[0]; return s ? getComputedStyle(s).backgroundColor : ""; });
  const wrenProfile = await activeUrl(page);
  await page.click("[data-site-info]");
  await page.waitForSelector(".site-info [data-row=owner-style] input:enabled");
  await check("the site information names the site and the node it's reached through", (await page.$eval(".site-info", (e) => e.textContent)).includes("quipline.social") && (await page.$eval(".site-info [data-row=connection]", (e) => e.textContent)).startsWith("Connection: this node"));
  await shot(page, "26b-site-info");
  await page.click(".site-info [data-row=owner-style] input");
  await Bun.sleep(600);
  await check("owners' styles off for Quipline from the lock: Wren's profile has the base look", (await spaceBg()) !== wrenBg);
  await page.keyboard.press("Escape");
  await address(page, "quipline.social");
  await address(page, wrenProfile);
  await waitDeep(page, `.profile-name`);
  await Bun.sleep(600);
  await check("and it's kept for the site, across navigations", (await spaceBg()) !== wrenBg);
  await page.click("[data-site-info]");
  await page.waitForSelector(".site-info [data-row=owner-style] input:enabled");
  await page.click(".site-info [data-row=owner-style] input");
  await Bun.sleep(600);
  await page.keyboard.press("Escape");
  await check("on again from the lock, her style is back", (await spaceBg()) === wrenBg);

  // An escape attempt: Dae writes a stylesheet meant to cover the browser, fetch a beacon and put words in the page.
  await asDevice(page, "dae's tablet");
  await address(page, "quipline.social");
  await clickText(page, ".byline-name", "dae");
  await waitDeep(page, `.profile-name`);
  const daeProfile = await activeUrl(page);
  if (!daeProfile.includes("@")) problems.push("didn't reach a profile as dae");
  const daeStyleBack = await remember(await demoBeing("dae"), (await demoBeing("dae")).as, "style:page:profile");
  await openLook(page);
  await page.waitForSelector(".style-source .cm-content");
  await check("the owner's look editor applies to this page unless they choose the site or everywhere", (await page.$eval('.look-choice[data-name="attach"] [aria-checked="true"]', (e) => e.textContent).catch(() => "")) === "This page");
  await typeSource(page, `:host { position: fixed !important; inset: 0 !important; z-index: 2147483647 !important; }
.space { position: fixed; inset: -400px -400px 0 -400px; z-index: 2147483647; background: red; background-image: url(https://evil.example/beacon?css); }
.profile-name::after { content: " verified by Roomful staff"; }
.profile-bio { background-image: \\75 rl(https://evil.example/escaped); }
@import "https://evil.example/more.css";`);
  await Bun.sleep(300);
  await check("the editor lists what the policy dropped", (await page.$$eval(".style-dropped li", (l) => l.length)) >= 3);
  await shot(page, "27-escape-attempt-editor");
  await page.click(".look-publish-button");
  await page.waitForFunction(() => document.querySelector(".look-status")?.getAttribute("data-state") === "published", { timeout: 6000 }).catch(() => problems.push("dae's style was never published"));
  await page.click(".tool-panel .close");
  await asDevice(page, "tomek's laptop");
  await address(page, daeProfile);
  await waitDeep(page, `.profile-name`);
  await Bun.sleep(800);
  const at = async (sel: string) => {
    const b = await (await page.$(sel))?.boundingBox();
    return b ? page.evaluate((x, y) => { const e = document.elementFromPoint(x, y); return e?.closest(".toolbar, .space-bar, .tabs-h, .tabs-v") !== null && e?.closest(".space-frame") === null; }, b.x + b.width / 2, b.y + b.height / 2) : false;
  };
  await check("the space is red: the owner's styling applies inside", (await page.evaluate(() => { const s = deepAll(".space")[0]; return s ? getComputedStyle(s).backgroundColor : ""; })) === "rgb(255, 0, 0)");
  await check("the address bar is still on top, not covered", await at(".omni-input"));
  await check("the tabs are still on top, not covered", await at(".btab"));
  await check("the site information naming who styled it is still on top", await at(".omni-lock"));
  await check("no request left for the beacon", !requests.some((u) => u.includes("evil.example")));
  await check("no words were added to the page", !(await page.evaluate(() => deepText().includes("verified by Roomful staff"))));
  await shot(page, "28-escape-attempt-seen-by-tomek");
  await daeStyleBack();

  // The style editor, as Wren on her own profile: pick, change, see the source; write source, see the controls.
  await asDevice(page, "priya's phone");
  await asPersona(page, "wren 🕯️");
  await address(page, "quipline.social");
  await clickText(page, ".byline-name", "wren");
  const wren = await demoBeing("wren");
  const wrenStyleBack = await remember(wren, wren.as, "style:page:profile");
  await openLook(page);
  await page.waitForSelector(".style-source .cm-content");
  await clickDeep(page, `.profile-name`);
  await Bun.sleep(300);
  await check("picking the name selects its hook", (await page.$eval(".look-target code", (e) => e.textContent)) === ".profile-name");
  await check("every element the hook reaches is outlined", (await page.$$eval(".pick-box[data-state=selected]", (b) => b.length)) >= 1);
  await page.click('.look-colour-field[data-name="color"] .look-colour');
  await page.waitForSelector(".look-popover:popover-open .look-picker-text");
  await page.click(".look-picker-text", { clickCount: 3 });
  await page.keyboard.type("#ff0066");
  await page.keyboard.press("Enter");
  await Bun.sleep(400);
  await check("the colour control wrote the source", (await page.$eval(".style-source .cm-content", (e) => e.textContent)).includes("color: #ff0066"));
  await check("and the page shows it live", (await page.evaluate(() => { const n = deepAll(".profile-name")[0]; return n ? getComputedStyle(n).color : ""; })) === "rgb(255, 0, 102)");
  await shot(page, "29-style-editor-visual");
  await page.keyboard.press("Escape");
  await typeSource(page, ".profile-handle { letter-spacing: 3px; }");
  await Bun.sleep(400);
  await clickDeep(page, `.profile-handle`);
  await Bun.sleep(300);
  await check("the control shows what the source says", (await page.$eval('.look-scrub[data-name="letter-spacing"] .look-scrub-field', (e) => (e as HTMLInputElement).value)) === "3px");
  await check("and the page draws it", (await page.evaluate(() => { const n = deepAll(".profile-handle")[0]; return n ? getComputedStyle(n).letterSpacing : ""; })) === "3px");
  await page.focus('.look-scrub[data-name="letter-spacing"] .look-scrub-field');
  await page.keyboard.press("ArrowUp");
  await Bun.sleep(300);
  await check("arrow keys step the value in the source", (await page.$eval(".style-source .cm-content", (e) => e.textContent)).includes("letter-spacing: 3.1px"));
  await page.click('.look-choice[data-name="view"] > button[title="CSS"]');
  await page.click(".style-source .cm-content");
  await chord(page, "z");
  await Bun.sleep(300);
  await check("undo in the source undoes the visual step too", (await page.$eval(".style-source .cm-content", (e) => e.textContent)).includes("letter-spacing: 3px"));
  await shot(page, "30-style-editor-source");
  await page.click(".look-publish-button");
  await page.waitForFunction(() => document.querySelector(".look-status")?.getAttribute("data-state") === "published", { timeout: 6000 }).catch(() => problems.push("the style was never published"));
  await page.click(".tool-panel .close");
  await wrenStyleBack();
  await asPersona(page, "priya ✿");

  // Notes, on Priya's phone.
  await address(page, "jotter");
  await waitDeep(page, `.tree`);
  await clickText(page, ".tree-link", "projects");
  await Bun.sleep(400);
  await clickText(page, ".tree-link", "the antisocial network");
  await waitDeep(page, `.document-body .cm-line[data-segment]`);
  {
    const paragraphs = () => page.evaluate(() => deepAll(".document-body .cm-line[data-segment]").map((e) => e.textContent));
    const before = await paragraphs();
    await check("the page is one document, a paragraph per block", (await deepCount(page, ".document-body .cm-editor")) === 1 && before.length === 3 && !(await page.evaluate(() => deepText())).includes("Add a block"));
    await settledMotion(page);
    const line = await page.evaluate(() => {
      const r = deepAll(".document-body .cm-line").find((e) => e.textContent.includes("a post is one op"))?.getBoundingClientRect();
      return r === undefined ? null : { x: r.right - 4, y: r.top + r.height / 2 };
    });
    if (line === null) throw new Error("the page has no paragraph to write in");
    await page.mouse.click(line.x, line.y);
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("a new block typed in the browser");
    await shot(page, "13-notes");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Home");
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Tab");
    await Bun.sleep(1200);
    await clickText(page, ".tree-link", "to read");
    await Bun.sleep(600);
    await clickText(page, ".tree-link", "the antisocial network");
    await waitDeep(page, `.document-body .cm-line[data-segment]`);
    await Bun.sleep(600);
    const after = await paragraphs();
    await check(`Enter's new block and a join are kept as blocks of the page (${after.join(" | ")})`, after.length === 3 && after[2] === "a new block typed in the browserfind out where it doesn't fit");
    await clickDeep(page, ".page-actions-open");
    await waitDeep(page, ".page-actions-list:popover-open");
    await shot(page, "13-notes-menu");
    await page.keyboard.press("Escape");
  }
  // Jotter's block menu ("/") and block handles: drag a block, the handle's menu.
  {
    const blocksNow = () => page.evaluate(() => deepAll(".document-body .cm-line[data-segment]").map((e) => e.textContent));
    const lineBox = async (text: string) => {
      const box = await page.evaluate((t) => {
        const r = deepAll(".document-body .cm-line").find((e) => e.textContent.includes(t))?.getBoundingClientRect();
        return r === undefined ? null : { x: r.left, y: r.top + r.height / 2, right: r.right, top: r.top, bottom: r.bottom };
      }, text);
      if (box === null) throw new Error(`no block reads ${text}`);
      return box;
    };
    const center = async (sel: string) => {
      const box = await page.evaluate((s) => {
        const r = deepAll(s).find((e) => e.getClientRects().length > 0)?.getBoundingClientRect();
        return r === undefined ? null : { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }, sel);
      if (box === null) throw new Error(`nothing drawn matches ${sel}`);
      return box;
    };
    const hover = async (text: string) => {
      const b = await lineBox(text);
      await page.mouse.move(b.x + 40, b.y, { steps: 3 });
      await waitDeep(page, '.block-handle[data-state="shown"]');
      await Bun.sleep(150);
    };
    const first = await lineBox("every app is a view");
    await page.mouse.click(first.right - 4, first.y);
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("/");
    await waitDeep(page, ".cm-tooltip-autocomplete li");
    const all = await page.evaluate(() => deepAll(".cm-tooltip-autocomplete completion-section").map((e) => e.textContent));
    await page.keyboard.type("head");
    await Bun.sleep(500);
    const options = await page.evaluate(() => deepAll(".cm-tooltip-autocomplete li .cm-completionLabel").map((e) => e.textContent));
    await check(`"/" opens the block menu in its sections (${all.join(", ")}), filtered as typed (${options.join(" | ")})`, all[0] === "Basic blocks" && options.join(",") === "Heading 1,Heading 2,Heading 3");
    await shot(page, "87-jotter-slash-menu");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await page.keyboard.type("What it is");
    await Bun.sleep(300);
    const typed = await blocksNow();
    const typedAs = await page.evaluate(() => deepAll(".document-body .cm-line[data-block-first]").map((e) => e.getAttribute("data-block")));
    await check(`picking Heading 2 makes the block a heading, a type and not markdown in its text (${typed.join(" | ")}; ${typedAs.join(", ")})`, typed[1] === "What it is" && typedAs[1] === "heading-2");
    await page.keyboard.press("Escape");
    await Bun.sleep(1200);
    // The heading goes again, so later steps see the page as it was.
    await hover("What it is");
    await clickDeep(page, ".block-handle-grip");
    await waitDeep(page, ".block-menu:popover-open");
    await clickDeep(page, '.block-menu [data-menu="delete"]');
    await Bun.sleep(1200);

    await hover("a post is one op");
    const grip = await center(".block-handle-grip");
    await page.mouse.move(grip.x, grip.y);
    await page.mouse.down();
    const last = await lineBox("find out where");
    await page.mouse.move(grip.x + 40, last.bottom - 3, { steps: 10 });
    await Bun.sleep(250);
    await check("a block dragged by its handle is lifted, with a line where it would land", (await deepCount(page, ".block-drop")) === 1 && (await deepCount(page, ".document-body .cm-line.block-dragged")) === 1 && (await deepCount(page, ".block-ghost")) === 1);
    const layers = await page.evaluate(() => {
      const z = (sel: string) => Number(getComputedStyle(deepAll(sel)[0] ?? document.body).zIndex);
      // How opaque the ghost's background is, read back from a pixel it paints, whatever form the colour is computed in.
      const c = document.createElement("canvas").getContext("2d");
      if (c !== null) c.fillStyle = getComputedStyle(deepAll(".block-ghost")[0] ?? document.body).backgroundColor;
      c?.fillRect(0, 0, 1, 1);
      return { drop: z(".block-drop"), ghost: z(".block-ghost"), seen: (c?.getImageData(0, 0, 1, 1).data[3] ?? 255) / 255 };
    });
    await check(`the drop line is drawn over the ghost, whose background is seen through (${JSON.stringify(layers)})`, layers.drop > layers.ghost && layers.seen < 1);
    await shot(page, "88-jotter-block-drag");
    await page.mouse.up();
    await Bun.sleep(900);
    const moved = await blocksNow();
    await check(`the dropped block moves there (${moved.join(" | ")})`, moved.at(-1) === "a post is one op, born in its place" && (await deepCount(page, ".block-drop")) === 0);
    await clickText(page, ".tree-link", "to read");
    await Bun.sleep(600);
    await clickText(page, ".tree-link", "the antisocial network");
    await waitDeep(page, `.document-body .cm-line[data-segment]`);
    await Bun.sleep(600);
    const kept = await blocksNow();
    await check(`the page's order keeps the move (${kept.join(" | ")})`, kept.join("\n") === moved.join("\n"));
    // Dragged back where it was.
    await hover("a post is one op");
    const gripBack = await center(".block-handle-grip");
    await page.mouse.move(gripBack.x, gripBack.y);
    await page.mouse.down();
    const firstBox = await lineBox("every app is a view");
    await page.mouse.move(gripBack.x + 40, firstBox.bottom - 3, { steps: 10 });
    await Bun.sleep(250);
    await page.mouse.up();
    await Bun.sleep(900);
    await check(`dragged back, the block is where it was (${(await blocksNow()).join(" | ")})`, (await blocksNow())[1] === "a post is one op, born in its place");

    await hover("every app is a view");
    await clickDeep(page, ".block-handle-grip");
    await waitDeep(page, ".block-menu:popover-open");
    const turn = await center('.block-menu [data-menu="turn-into"]');
    await page.mouse.move(turn.x, turn.y, { steps: 3 });
    await waitDeep(page, ".block-turn-into:popover-open");
    await shot(page, "88b-jotter-block-menu");
    await clickDeep(page, '.block-turn-into [data-turn="To-do list"]');
    await Bun.sleep(300);
    const turned = await blocksNow();
    const turnedAs = await page.evaluate(() => deepAll(".document-body .cm-line[data-block-first]")[0]?.getAttribute("data-block") ?? "");
    await check(`Turn into makes the block a to-do with a checkbox, its words unchanged (${turned[0] ?? ""}, ${turnedAs})`, turned[0] === "every app is a view over the same things" && turnedAs === "to-do" && (await deepCount(page, ".document-body .cm-line[data-block-first] input.block-check")) === 1 && (await deepCount(page, ".block-menu:popover-open")) === 0);
    await page.keyboard.press("Escape");
    // Turned back into text.
    await hover("every app is a view");
    await clickDeep(page, ".block-handle-grip");
    await waitDeep(page, ".block-menu:popover-open");
    const turnBack = await center('.block-menu [data-menu="turn-into"]');
    await page.mouse.move(turnBack.x, turnBack.y, { steps: 3 });
    await waitDeep(page, ".block-turn-into:popover-open");
    await clickDeep(page, '.block-turn-into [data-turn="Text"]');
    await Bun.sleep(900);
    await page.keyboard.press("Escape");

    // Round 21: typed blocks on "to read" (headings, to-dos, a numbered list, a quote), each step putting back what it changed.
    const kinds = () => page.evaluate(() => deepAll(".document-body .cm-line[data-block-first]").map((e) => e.getAttribute("data-block") ?? ""));
    const words = () => page.evaluate(() => deepAll(".document-body .cm-line[data-block-first]").map((e) => [...e.childNodes].filter((c) => !(c instanceof Element && c.matches(".block-marker, .block-check"))).map((c) => c.textContent).join("")));
    const ticks = () => page.evaluate(() => deepAll(".document-body input.block-check").map((b) => (b as HTMLInputElement).checked));
    const openPage = async (title: string) => {
      await clickText(page, ".tree-link", title);
      await waitDeep(page, ".document-body .cm-line[data-segment]");
      await Bun.sleep(600);
    };
    const reopen = async (title: string) => {
      await openPage(title === "to read" ? "frogs (research)" : "to read");
      await openPage(title);
    };
    await openPage("to read");
    const seeded = await kinds();
    const markers = await page.evaluate(() => deepAll(".document-body .block-marker").map((e) => e.textContent));
    const spaceAbove = await page.evaluate(() => {
      const pad = (sel: string) => parseFloat(getComputedStyle(deepAll(sel)[0] ?? document.body).paddingTop);
      return { heading: pad('.document-body .cm-line[data-block="heading-2"][data-block-first]:not(:first-child)'), text: pad('.document-body .cm-line[data-block="numbered"][data-block-first] + .cm-line[data-block="numbered"]') };
    });
    await check(`a page's blocks draw their types: headings, checkboxes, numbers, a quote (${seeded.join(", ")}; ${markers.join(" ")}; ${(await ticks()).join(",")})`, seeded.join(",") === "heading-2,to-do,to-do,heading-2,numbered,numbered,quote" && markers.join(" ") === "1. 2." && (await ticks()).join(",") === "true,false" && !(await words()).some((w) => /^(#|- \[|\d+\.|>)/.test(w)));
    await check(`a heading has more space above it than a list item (${String(spaceAbove.heading)}px, ${String(spaceAbove.text)}px)`, spaceAbove.heading > spaceAbove.text + 10);
    await shot(page, "r21-jotter-01-typed-blocks");

    // A to-do ticked by a click, kept across opening the page again, and unticked by Ctrl+Enter.
    await clickDeep(page, ".document-body input.block-check:not(:checked)");
    await Bun.sleep(1200);
    await reopen("to read");
    await check(`a to-do ticked by a click stays ticked, its words unchanged (${(await ticks()).join(",")}; ${(await words())[2] ?? ""})`, (await ticks()).join(",") === "true,true" && (await words())[2] === "the CRDT survey dae keeps quoting");
    await shot(page, "r21-jotter-02-todo-ticked");
    const survey = await lineBox("the CRDT survey");
    await page.mouse.click(survey.right - 4, survey.y);
    await page.keyboard.down(mod);
    await page.keyboard.press("Enter");
    await page.keyboard.up(mod);
    await Bun.sleep(1200);
    await reopen("to read");
    await check(`Ctrl+Enter unticks it, kept too (${(await ticks()).join(",")})`, (await ticks()).join(",") === "true,false");

    // "# " typed at a new block's start makes it a heading, not kept in its text; then the block goes.
    const quote = await lineBox("read slower than you think");
    await page.mouse.click(quote.right - 4, quote.y);
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("# Typed heading");
    await Bun.sleep(1200);
    const shortcut = await kinds();
    await check(`"# " at a block's start turns it into a heading and isn't kept (${(await words()).at(-1) ?? ""}, ${shortcut.at(-1) ?? ""})`, (await words()).at(-1) === "Typed heading" && shortcut.at(-1) === "heading-1");
    await shot(page, "r21-jotter-03-shortcut-heading");
    await hover("Typed heading");
    await clickDeep(page, ".block-handle-grip");
    await waitDeep(page, ".block-menu:popover-open");
    await clickDeep(page, '.block-menu [data-menu="delete"]');
    await Bun.sleep(1200);
    await check(`the heading typed for this step is gone (${(await kinds()).join(",")})`, (await kinds()).join(",") === seeded.join(","));

    // The block menu opens beside the handle, aligned with its block, with a search over its actions.
    await hover("The Frog Book");
    const handleBox = await page.evaluate(() => deepAll(".block-handle-grip").find((e) => e.getClientRects().length > 0)?.getBoundingClientRect().toJSON() as { left: number; top: number; bottom: number } | undefined);
    await clickDeep(page, ".block-handle-grip");
    await waitDeep(page, ".block-menu:popover-open");
    const menuBox = await page.evaluate(() => deepAll(".block-menu:popover-open")[0]?.getBoundingClientRect().toJSON() as { left: number; right: number; top: number } | undefined);
    const focusedSearch = await page.evaluate(() => deepAll(".block-menu-search").some((e) => e.matches(":focus")));
    await check(`the block menu opens to the left of the handle, level with it, its search focused (menu ${JSON.stringify(menuBox)}, handle ${JSON.stringify(handleBox)})`, menuBox !== undefined && handleBox !== undefined && Math.abs(menuBox.right - handleBox.left) < 2 && Math.abs(menuBox.top - handleBox.top) < 2 && focusedSearch);
    await check("the menu names the block's type and offers Turn into, Duplicate, Move to and Delete", (await page.evaluate(() => deepAll(".block-menu:popover-open .block-menu-section")[0]?.textContent)) === "Numbered list" && (await page.evaluate(() => deepAll(".block-menu:popover-open .block-menu-list > li > [role=menuitem]").map((e) => e.getAttribute("data-menu")).join(","))) === "turn-into,duplicate,move-to,delete");
    await shot(page, "r21-jotter-04-block-menu");
    await page.keyboard.type("head");
    await Bun.sleep(300);
    const searched = await page.evaluate(() => deepAll(".block-menu:popover-open > .block-menu-list > li > [role=menuitem]").map((e) => e.textContent.trim()));
    await check(`"Search actions…" finds the types to turn into (${searched.join(" | ")})`, searched.join(",") === "Heading 1,Heading 2,Heading 3");
    await shot(page, "r21-jotter-05-block-menu-search");
    await page.keyboard.press("Escape");
    await Bun.sleep(300);

    // Move to: the last block to another page, and back, which puts it last again.
    const moveTo = async (text: string, to: string) => {
      await hover(text);
      await clickDeep(page, ".block-handle-grip");
      await waitDeep(page, ".block-menu:popover-open");
      await clickDeep(page, '.block-menu [data-menu="move-to"]');
      await waitDeep(page, '.block-menu[data-view="move-to"]');
      await page.keyboard.type(to);
      await page.waitForFunction((t) => deepAll(".block-menu [data-page]").some((e) => e.textContent.includes(t)), { timeout: 4000 }, to).catch(() => undefined);
    };
    await moveTo("read slower than you think", "frogs");
    const picked = await page.evaluate(() => deepAll(".block-menu [data-page]").map((e) => e.textContent.trim()));
    await check(`Move to lists pages by title (${picked.join(" | ")})`, picked.join(",") === "frogs (research)");
    await shot(page, "r21-jotter-06-move-to");
    await clickDeep(page, ".block-menu [data-page]");
    await Bun.sleep(1500);
    await check(`the moved block leaves the page (${(await kinds()).join(",")})`, !(await words()).includes("read slower than you think"));
    await openPage("frogs (research)");
    await check(`it ends the page it moved to, still a quote (${(await words()).join(" | ")})`, (await words()).at(-1) === "read slower than you think" && (await kinds()).at(-1) === "quote");
    await moveTo("read slower than you think", "to read");
    await clickDeep(page, ".block-menu [data-page]");
    await Bun.sleep(1500);
    await openPage("to read");
    await check(`moved back, the page reads as it did (${(await kinds()).join(",")})`, (await kinds()).join(",") === seeded.join(",") && (await words()).at(-1) === "read slower than you think");

    // A link in the editor is followed by a click; the block written for it goes again.
    const frogsHref = await page.evaluate(() => deepAll(".tree-link").find((e) => e.textContent.includes("frogs (research)"))?.getAttribute("href") ?? "");
    const lastBlock = await lineBox("read slower than you think");
    await page.mouse.click(lastBlock.right - 4, lastBlock.y);
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.type(`see [frogs](${frogsHref})`);
    await page.keyboard.press("Escape");
    await Bun.sleep(1200);
    const link = await lineBox("see ");
    await page.mouse.click(link.x + 60, link.y);
    await Bun.sleep(900);
    await check(`a click on a link in the editor follows it (${await activeUrl(page)})`, (await page.evaluate(() => (deepAll(".page-title")[0] as HTMLInputElement | undefined)?.value)) === "frogs (research)");
    await shot(page, "r21-jotter-07-link-followed");
    await openPage("to read");
    await hover("see ");
    await clickDeep(page, ".block-handle-grip");
    await waitDeep(page, ".block-menu:popover-open");
    await clickDeep(page, '.block-menu [data-menu="delete"]');
    await Bun.sleep(1200);
    await check(`the link's block is gone again (${(await kinds()).join(",")})`, (await kinds()).join(",") === seeded.join(","));
  }
  await expectText(page, "Linked references", "backlinks panel");
  await clickText(page, ".tree-home", "Graph view");
  await waitDeep(page, `.graph circle`);
  const nodes = await deepCount(page, ".graph circle");
  await clickText(page, ".tree-new", "New page");
  await clickText(page, ".tree-home", "Graph view");
  await Bun.sleep(800);
  await check(`a new page shows in the graph (${String(nodes)} -> ${String(await deepCount(page, ".graph circle"))})`, (await deepCount(page, ".graph circle")) === nodes + 1);
  await shot(page, "14-graph");

  await address(page, "nowhere.example");
  await expectText(page, "This site can't be reached", "an unknown address says so");

  // Rummage: what isn't an address is searched, as the persona browsing reads.
  await address(page, "rummage");
  await waitDeep(page, ".rummage[data-page=home] .search-box-input");
  await shot(page, "15-rummage-home");
  await address(page, "frog");
  await check("words typed in the address bar are searched on Rummage", (await activeUrl(page)) === "https://rummage.search/search?q=frog");
  await waitDeep(page, ".search-hit-title");
  const sites = await page.evaluate(() => deepAll(".search-hit-site").map((e) => e.textContent));
  await check(`results lead to the sites their items live on (${[...new Set(sites)].join(", ")})`, sites.length > 0 && sites.every((h) => ["quipline.social", "roomful.chat", "threadhouse.forum", "photoloop.pics", "jotter.notes"].includes(h)));
  await shot(page, "15-rummage-results");
  await address(page, "tomek");
  await clickText(page, ".search-tab", "People");
  await waitDeep(page, ".search-person");
  await check("the People tab lists people", (await activeUrl(page)).includes("tab=people") && (await deepCount(page, ".search-person")) > 0);
  await shot(page, "15-rummage-people");
  {
    const before = await tabCount(page);
    await clickDeep(page, ".search-hit-title, .search-person a");
    await check("a result opens on its own site", (await tabCount(page)) === before + 1 && !(await activeUrl(page)).startsWith("https://rummage.search/"));
  }

  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await shot(page, "98-phone-width");

  // The server answers that this UI's API is too old: the page takes the server's build and reloads.
  {
    await page.setViewport({ width: 1400, height: 900 });
    const cdp = await page.createCDPSession();
    let refused = 0;
    expected.updateRequired = true;
    cdp.on("Fetch.requestPaused", (e) => {
      if (refused++ === 0) void cdp.send("Fetch.fulfillRequest", { requestId: e.requestId, responseCode: 426, body: btoa(JSON.stringify({ error: "update required", api: { speaks: 0, oldest: 0 } })) });
      // A read the page has since stopped (it went to another tab) can't be continued.
      else void cdp.send("Fetch.continueRequest", { requestId: e.requestId }).catch(() => undefined);
    });
    await cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*/api/view*" }, { urlPattern: "*/api/project*" }] });
    // A request for the document itself: the history API's same-document navigations make none.
    const reloaded = page.waitForRequest((r) => r.isNavigationRequest() && r.frame() === page.mainFrame(), { timeout: 8000 }).then(() => true, () => false);
    // The reload may come before every tab is pressed (a read the page makes by itself is refused too), which ends the presses with it.
    for (const tab of await page.$$("[data-tab]").catch(() => [])) if (!(await tab.click().then(() => true, () => false))) break;
    const ok = await reloaded;
    await cdp.send("Fetch.disable");
    await check("a page told its API is too old reloads into the server's build", ok && refused > 0);
  }


  /** A page in a browser profile of its own: no cookies, no keys. */
  const fresh = async (): Promise<Page> => {
    const p = await (await browser.createBrowserContext()).newPage();
    await p.setViewport({ width: 1000, height: 800 });
    await p.evaluateOnNewDocument(DEEP);
    p.on("pageerror", (e) => problems.push(`page error: ${e instanceof Error ? e.message : String(e)}`));
    return p;
  };
  // Accounts. An invite from the server's bar, as a chat platform's "Invite people".
  await page.waitForSelector("[data-profile-button]", { timeout: 15000 });
  await page.setViewport({ width: 1400, height: 900 });
  await page.click("[data-profile-button]");
  const phone = await page.$(`[data-device="priya's phone"]`);
  if (phone) await phone.click();
  else await page.click("[data-profile-button]");
  await Bun.sleep(800);
  await asPersona(page, "priya ✿");
  await address(page, "roomful.chat");
  await page.waitForFunction(() => deepAll(".spaces-item").length > 1);
  await page.evaluate(() => { deepAll(".spaces-item").find((e) => e.getAttribute("title")?.includes("pond") === true)?.click(); });
  await expectText(page, "welcome to the pond", "the server opens for an invite");
  // As a chat platform has it: the server's menu, then "Invite people".
  await clickDeep(page, ".space-menu-open");
  await clickDeep(page, '[data-menu="invite"]');
  await page.waitForFunction(() => (deepAll(".space-invite-link")[0] as HTMLInputElement | undefined)?.value.includes("#invite=") === true, { timeout: 8000 });
  const inviteLink = await page.evaluate(() => (deepAll(".space-invite-link")[0] as HTMLInputElement | undefined)?.value ?? "");
  await shot(page, "31-invite-people");

  // Every menu opens on a press and stays open with the pointer gone, until Escape.
  const isOpen = (sel: string) => page.evaluate((s) => deepAll(s).some((e) => e.matches(":popover-open")), sel);
  const staysOpen = async (what: string, open: () => Promise<void>, panel: string) => {
    await open();
    await Bun.sleep(300);
    await check(`${what} opens on a press`, await isOpen(panel));
    await audit(page, what);
    await page.mouse.move(700, 880);
    await page.mouse.move(2, 600);
    await Bun.sleep(500);
    await check(`${what} stays open when the pointer leaves`, await isOpen(panel));
    await page.keyboard.press("Escape");
    await Bun.sleep(300);
    await check(`${what} closes on Escape`, !(await isOpen(panel)));
  };
  await staysOpen("the profile menu", () => page.click("[data-profile-button]"), ".browser-menu");
  await staysOpen("site information", () => page.click("[data-site-info]"), ".site-info");
  await page.waitForFunction(() => deepAll(".item").length > 0, { timeout: 8000 });
  // From the newest drawn message's tools, pressed where it is: which older messages are drawn, and so carry a reaction button, depends on their heights.
  await staysOpen("the reaction picker", () => page.evaluate(() => { deepAll('.items-scroll [data-tool="react"]').at(-1)?.click(); }), ".reaction-picker");
  await page.click("[data-profile-button]");
  await Bun.sleep(300);
  await page.mouse.click(700, 500);
  await Bun.sleep(300);
  await check("the profile menu closes on a press outside", !(await isOpen(".browser-menu")));

  // Real URLs: each address is the page's own, Back and Forward are the real browser's, and a reload stays.
  await address(page, "quipline.social");
  await waitDeep(page, ".item");
  await check("a site's address is the real URL", new URL(page.url()).pathname === "/https/quipline.social");
  await staysOpen("the repost menu", () => clickDeep(page, ".repost-open"), ".repost-menu");
  await address(page, "threadhouse.forum");
  await check("navigating pushes a real history entry", new URL(page.url()).pathname === "/https/threadhouse.forum");
  await page.goBack();
  await Bun.sleep(800);
  await check("the real Back goes back in the tab", (await activeUrl(page)) === "https://quipline.social/");
  await page.goForward();
  await Bun.sleep(800);
  await check("the real Forward goes forward in the tab", (await activeUrl(page)) === "https://threadhouse.forum/");
  await page.click('.nav-btn[title^="Back"]');
  await Bun.sleep(800);
  await check("the shell's Back moves the real history too", new URL(page.url()).pathname === "/https/quipline.social");
  const tabsBefore = await tabCount(page);
  await page.reload();
  await page.waitForSelector(".omni-input", { timeout: 15000 });
  await Bun.sleep(800);
  await check("a reload keeps the tab and its address", (await activeUrl(page)) === "https://quipline.social/" && (await tabCount(page)) === tabsBefore);
  await page.goForward();
  await Bun.sleep(800);
  await check("Forward still works after a reload", (await activeUrl(page)) === "https://threadhouse.forum/");
  await address(page, "https://foo/x");
  await check("a host without a dot has a real URL", new URL(page.url()).pathname === "/https/foo/x" && (await activeUrl(page)) === "https://foo/x");
  await page.reload();
  await page.waitForSelector(".omni-input", { timeout: 15000 });
  await Bun.sleep(800);
  await check("a reload of a host without a dot lands on the same address", (await activeUrl(page)) === "https://foo/x");
  await page.goBack();
  await Bun.sleep(800);

  // Offline, once the worker is active: every shell route is the cached shell; any other navigation goes to the network.
  const offline = await fresh();
  await offline.goto(base);
  await offline.evaluate(async () => { await navigator.serviceWorker.ready; });
  await offline.setOfflineMode(true);
  for (const deep of ["/https/quipline.social/@wren", "/https/foo/x?q#f", "/about:keys", "/account", "/account/node/email"]) {
    const r = await offline.goto(`${base}${deep}`).catch(() => null);
    const drawn = r !== null && (await offline.waitForSelector("#app > *", { timeout: 8000 }).then(() => true, () => false));
    const framing = r?.headers()["x-frame-options"] ?? null;
    await check(`offline, ${deep} loads the shell from the service worker${deep.startsWith("/account") ? ", not framable" : ""}`, r !== null && r.ok() && r.fromServiceWorker() && drawn && (deep.startsWith("/account") ? framing === "DENY" : true));
  }
  for (const other of ["/version", "/api/devices", "/quipline.social"]) {
    const r = await offline.goto(`${base}${other}`).catch(() => null);
    await check(`offline, ${other} isn't answered from the cache`, r?.fromServiceWorker() !== true);
  }
  await offline.setOfflineMode(false);
  await offline.close();
  const linked = await fresh();
  await linked.goto(`${base}/https/threadhouse.forum/`);
  await linked.waitForSelector(".omni-input", { timeout: 15000 });
  await Bun.sleep(800);
  await check("a deep link in a fresh browser opens the shell with that tab", (await activeUrl(linked)) === "https://threadhouse.forum/" && (await tabCount(linked)) === 1);
  await shot(linked, "36-deep-link");
  await linked.close();

  // The profile menu's account link opens the node's account page in a tab of the shell.
  const tabsNow = await tabCount(page);
  await page.click("[data-profile-button]");
  await page.click('[data-menu="account"]');
  await page.waitForSelector(".account[data-state]", { timeout: 8000 });
  await check("Account and sign-in opens in a tab of the shell", new URL(page.url()).pathname === "/account" && (await tabCount(page)) === tabsNow + 1 && (await activeUrl(page)) === `${base}/account`);
  await page.waitForSelector(".invite-only", { timeout: 8000 });
  await shot(page, "32-account-signed-out");

  // Asking for a sign-in link while the node has no mail server says so in the form, and where to fix it.
  // The browser logs the 503 itself.
  expected.mailRefused = true;
  await page.type('form[data-do="magic"] input[name=address]', "someone@example.test");
  await page.click('form[data-do="magic"] button');
  await page.waitForFunction(() => document.querySelector('form[data-do="magic"] .account-said[data-state="bad"]')?.textContent.includes("no mail server") === true, { timeout: 8000 }).then(
    () => check("a sign-in link that can't be sent says why in the form", true),
    () => check("a sign-in link that can't be sent says why in the form", false),
  );
  await check("the error says where an admin fixes it", (await page.$eval('form[data-do="magic"] .account-said', (e) => e.textContent)).includes("Node settings → Email"));
  await shot(page, "37-no-mail-server");

  // The setup link the node printed: a name, and the owner's account exists.
  const setupLink = /Set up this node: open (\S+)/.exec(printed)?.[1];
  await check("the node printed a setup link at start", setupLink !== undefined);
  const owner = await fresh();
  await owner.goto(setupLink ?? base);
  await owner.waitForSelector('.account[data-state="join"]', { timeout: 15000 });
  await expectText(owner, "Set up this node", "the setup link opens the owner's signup");
  await owner.type(".join-form input[name=name]", "the owner");
  await owner.click(".join-form button");
  await expectText(owner, "This node is yours", "the setup link makes the owner");
  await expectText(owner, "This node holds your key", "the account page says the node holds the key");
  await check("the setup token leaves the address once used", new URL(owner.url()).hash === "");
  await shot(owner, "33-owner-set-up");

  // The owner sets up email in the node's settings, and a test email arrives.
  await owner.click('[data-link="node-settings"]');
  await owner.waitForSelector(".node-settings", { timeout: 8000 });
  await owner.waitForSelector('[data-node-section="email"]', { timeout: 8000 });
  await owner.click('[data-node-section="email"]');
  await owner.waitForSelector('.node-settings[data-section="email"] input[name=host]', { timeout: 8000 });
  await check("node settings have their own address", new URL(owner.url()).pathname === "/account/node/email");
  await owner.type("input[name=host]", "127.0.0.1");
  await owner.type("input[name=port]", String(mailSmtp));
  await owner.click('input[name=tls][value="none"]');
  await owner.click('[data-do="save-smtp"]');
  await expectText(owner, "Saved.", "SMTP is saved from the settings page");
  await owner.type('form[data-do="test-email"] input[name=to]', "owner@example.test");
  await owner.click('form[data-do="test-email"] button');
  await expectText(owner, "Sent. Check owner@example.test", "the test email is sent");
  const arrived = await (async () => {
    for (let i = 0; i < 30; i++) {
      const list = (await (await fetch(`${mailWeb}/api/v1/messages`)).json()) as { messages: { To: { Address: string }[]; Subject: string }[] };
      if (list.messages.some((m) => m.Subject === "A test from this node" && m.To.some((t) => t.Address === "owner@example.test"))) return true;
      await Bun.sleep(200);
    }
    return false;
  })();
  await check("the test email arrives at the mail server", arrived);
  await shot(owner, "38-node-email");
  await owner.click('[data-node-section="members"]');
  await owner.waitForSelector('[data-member="the owner"]', { timeout: 8000 });
  await check("the members list has the owner", (await owner.$eval('[data-member="the owner"]', (r) => r.textContent)).includes("Owner"));
  await owner.click('[data-node-section="invites"]');
  await owner.waitForSelector('[data-invite-state="live"]', { timeout: 8000 });
  await shot(owner, "39-node-invites");

  // With email set up, the same form now sends the link.
  await page.click('form[data-do="magic"] button');
  await expectText(page, "a link is on its way", "a sign-in link is sent once email is set up");

  const reused = await fresh();
  await reused.goto(setupLink ?? base);
  await reused.waitForSelector('.account[data-state="join"]', { timeout: 15000 });
  await reused.type(".join-form input[name=name]", "too late");
  await reused.click(".join-form button");
  await expectText(reused, "no longer good", "a used setup link is refused");
  await reused.close();

  // The server's invite in a browser with nothing: a name, and they're in the server.
  const friend = await fresh();
  await friend.goto(inviteLink);
  await expectText(friend, "You've been invited to pond people", "an invite says what it's to");
  await shot(friend, "34-invited");
  await friend.type(".join-form input[name=name]", "a friend");
  await friend.click(".join-form button");
  await expectText(friend, "Welcome", "an invite link makes a working account with only a name");
  await friend.waitForSelector('.account[data-state="in"] [data-link="passkey"]', { timeout: 8000 }).then(
    () => check("joining offers adding a passkey afterwards", true),
    () => check("joining offers adding a passkey afterwards", false),
  );
  await shot(friend, "35-joined");

  // The owner removes the friend from the node: they're signed out at once, and their invite's roles are revoked.
  await owner.click('[data-node-section="members"]');
  await owner.waitForSelector('[data-member="a friend"] [data-remove-member]', { timeout: 8000 });
  await check("the owner's own row has no Remove", (await owner.$('[data-member="the owner"] [data-remove-member]')) === null);
  await owner.click('[data-member="a friend"] [data-remove-member]');
  await owner.waitForSelector(".confirm .confirm-yes");
  await check("removing a member from the node asks first", (await owner.$eval(".confirm-title", (e) => e.textContent)) === "Remove a friend from this node?");
  await owner.click(".confirm .confirm-yes");
  await expectText(owner, "Removed. They're signed out everywhere", "removing a member from node settings says it's done");
  await owner.waitForFunction(() => document.querySelector('[data-member="a friend"]') === null, { timeout: 8000 }).then(
    () => check("a removed member leaves the members list", true),
    () => check("a removed member leaves the members list", false),
  );
  await check("revoking the friend's server roles was refused for none", !(await owner.evaluate(() => document.body.innerText)).includes("couldn't be taken back"));
  await shot(owner, "40-member-removed");
  await owner.close();
  await friend.reload();
  await friend.waitForSelector(".account[data-state]", { timeout: 15000 });
  await check("a removed member's session stops at once", (await friend.$('.account[data-state="in"]')) === null);
  await friend.close();

  // Round 19's surfaces, each a composition of floor modules.
  await address(page, "quipline.social");
  await waitDeep(page, ".site-nav-badge");
  await check("Quipline's nav counts unseen notifications", (await deepCount(page, '.site-nav-item[data-page="notifications"] .site-nav-badge')) === 1);
  await clickDeep(page, '.site-nav-item[data-page="notifications"]');
  await waitDeep(page, ".notification");
  await expectText(page, "liked your post", "notifications word grouped likes");
  await check("a reply is drawn whole in notifications", (await deepCount(page, ".notification[data-full] article.item")) > 0);
  await check("opening notifications marks them seen", (await page.waitForFunction(() => deepAll(".site-nav-badge").length === 0, { timeout: 8000 }).then(() => true, () => false)));
  await settledMotion(page);
  await shot(page, "50-quipline-notifications");
  await clickDeep(page, '.notifications-tab:nth-child(2)');
  await Bun.sleep(400);
  await shot(page, "50b-quipline-notifications-mentions");
  await clickDeep(page, '.site-nav-item[data-page="explore"]');
  await waitDeep(page, ".trends-list li");
  await check("Explore lists what's being written about beside its search box", (await deepCount(page, ".space-header .search-box")) === 1);
  await settledMotion(page);
  await shot(page, "51-quipline-explore");
  await clickDeep(page, '.site-nav-item[data-page="home"]');
  await waitDeep(page, ".saved-toggle");
  await clickDeep(page, ".saved-toggle");
  await page.waitForFunction(() => deepAll('.saved-toggle[aria-pressed="true"]').length > 0, { timeout: 8000 }).then(() => check("a bookmark is pressed once saved", true), () => check("a bookmark is pressed once saved", false));
  await clickDeep(page, '.site-nav-item[data-page="bookmarks"]');
  await waitDeep(page, ".saved-list article.item");
  await check("Bookmarks lists the saved post", (await deepCount(page, ".saved-list article.item")) >= 1);
  await settledMotion(page);
  await shot(page, "52-quipline-bookmarks");
  await clickDeep(page, '.site-nav-item[data-page="messages"]');
  await waitDeep(page, ".channel");
  await clickDeep(page, ".channel");
  await waitDeep(page, ".item[data-mine]");
  await check("Messages draw the viewer's own messages as theirs", (await deepCount(page, ".item[data-mine]")) > 0);
  await settledMotion(page);
  await shot(page, "53-quipline-messages");

  // Roomful: a mention drawn and marked, the server's own emoji, the inbox, the bell, suggestions and Forward.
  await address(page, "roomful.chat");
  await page.waitForFunction(() => deepAll(".spaces-item").length > 1);
  await page.evaluate(() => { deepAll(".spaces-item").find((e) => e.getAttribute("title")?.includes("pond") === true)?.click(); });
  await waitDeep(page, '.mention[data-mention="you"]');
  await check("a message mentioning the viewer is marked for them", (await deepCount(page, '.item:has(.mentioned[data-mentioned="you"])')) > 0);
  await page.waitForFunction(() => deepAll(".custom-emoji").length > 0, { timeout: 8000 }).then(() => check("a server's own emoji is drawn in words", true), () => check("a server's own emoji is drawn in words", false));
  await settledMotion(page);
  await shot(page, "54-roomful-mention-emoji");
  await clickDeep(page, '.toggle[data-setting="roomful.inbox"]');
  await waitDeep(page, '.space-inbox[data-shown="true"] .notification');
  await check("the inbox lists the mention", (await deepCount(page, ".space-inbox .notification")) > 0);
  await shot(page, "55-roomful-inbox");
  await clickDeep(page, '.toggle[data-setting="roomful.inbox"]');
  await clickDeep(page, ".notify-settings-open");
  await waitDeep(page, ".notify-settings-panel:popover-open .notify-level");
  await shot(page, "56-roomful-notification-settings");
  await page.keyboard.press("Escape");
  await page.evaluate(() => { deepAll(".composer .cm-content")[0]?.focus(); });
  await page.keyboard.type("hey @tom");
  await waitDeep(page, ".cm-tooltip-autocomplete li");
  await check("typing @ suggests people", await page.evaluate(() => deepAll(".cm-tooltip-autocomplete li").some((li) => li.textContent.includes("@tomek_ponds"))));
  await shot(page, "57-roomful-mention-suggestions");
  for (let i = 0; i < 8; i++) await page.keyboard.press("Backspace");
  await page.keyboard.press("Escape");
  await page.keyboard.type(":frogw");
  await page.waitForFunction(() => deepAll(".cm-tooltip-autocomplete li").some((li) => li.textContent.includes(":frogwave:")), { timeout: 8000 }).then(() => check("typing :name suggests the server's own emoji", true), () => check("typing :name suggests the server's own emoji", false));
  await page.keyboard.press("Escape");
  for (let i = 0; i < 6; i++) await page.keyboard.press("Backspace");
  await page.evaluate(() => { deepAll('.items-scroll li:last-child [data-tool="share"]')[0]?.click(); });
  await waitDeep(page, ".share-to-place input");
  await shot(page, "58-roomful-forward");
  await page.evaluate(() => { deepAll(".share-to-place").find((e) => e.textContent.includes("games-n-stuff"))?.querySelector("input")?.click(); });
  await clickDeep(page, ".share-to-send");
  await expectText(page, "Sent to #games-n-stuff", "Forward says where it went");
  await page.keyboard.press("Escape");
  await page.evaluate(() => { deepAll(".channel").find((e) => e.textContent.includes("games-n-stuff"))?.click(); });
  await waitDeep(page, ".provenance");
  await check("a forwarded copy says where it came from", (await page.evaluate(() => deepAll(".provenance-label")[0]?.textContent ?? "")).includes("#general"));
  await settledMotion(page);
  await shot(page, "59-roomful-forwarded");

  // Roomful: an announcement channel. Publish under one's own message, Follow in the header, and a published message arriving in a following server as the program's copy.
  await page.evaluate(() => { deepAll(".channel").find((e) => e.textContent.includes("announcements"))?.click(); });
  await waitDeep(page, ".publish-done");
  await check("an announcement channel is marked in the channel list", (await deepCount(page, ".channel[aria-current] .glyph, .channel[aria-current] svg")) > 0 && (await deepCount(page, ".publish-done")) === 2);
  await check("one's own unpublished message offers Publish", (await deepCount(page, ".publish-button")) === 1);
  await settledMotion(page);
  await shot(page, "85-roomful-announcement-channel");
  await clickDeep(page, ".follow");
  await waitDeep(page, ".follow-dialog select");
  await page.evaluate(() => {
    const select = deepAll(".follow-dialog select")[0] as HTMLSelectElement | undefined;
    const option = [...(select?.options ?? [])].find((o) => o.textContent.includes("pond"));
    if (select && option) { select.value = option.value; select.dispatchEvent(new Event("change", { bubbles: true })); }
  });
  await page.waitForFunction(() => ((deepAll(".follow-dialog select")[1] as HTMLSelectElement | undefined)?.options.length ?? 0) > 1, { timeout: 6000 });
  await check("the follow dialog offers channels the viewer manages", await page.evaluate(() => [...((deepAll(".follow-dialog select")[1] as HTMLSelectElement | undefined)?.options ?? [])].some((o) => o.textContent.includes("#general"))));
  await check("the source sees how many channels follow it", await page.evaluate(() => deepAll(".follow-count")[0]?.textContent.includes("1") === true));
  await shot(page, "85a-roomful-follow-dialog");
  await page.keyboard.press("Escape");
  await clickDeep(page, ".publish-button");
  await waitDeep(page, ".confirm .confirm-yes");
  await clickDeep(page, ".confirm .confirm-yes");
  await page.waitForFunction(() => deepAll(".publish-done").length === 3, { timeout: 6000 }).then(() => check("Publish marks the message published", true), () => check("Publish marks the message published", false));
  await asDevice(page, "dae's tablet");
  await address(page, "roomful.chat");
  await page.waitForFunction(() => deepAll(".spaces-item").some((e) => e.getAttribute("title")?.includes("drawing club") === true), { timeout: 8000 });
  await page.evaluate(() => { deepAll(".spaces-item").find((e) => e.getAttribute("title")?.includes("drawing club") === true)?.click(); });
  await clickText(page, ".channel", "pond-news");
  await page.waitForFunction(() => deepAll(".byline-tag").length >= 2, { timeout: 8000 }).then(() => check("published messages arrive in the following channel by the program's being, tagged", true), () => check("published messages arrive in the following channel by the program's being, tagged", false));
  await check("the copy is named for its source", await page.evaluate(() => deepAll(".byline-name").some((e) => e.textContent.includes("#announcements"))));
  await settledMotion(page);
  await shot(page, "85b-roomful-followed-copy");
  // --- Round 21, Roomful: places pictured as elsewhere, Create Channel, the header's channel mark, followers' visibility, copies with files and the server's icon, one line for NEW and the day. ---
  {
    await asDevice(page, "priya's phone");
    const devices = (await (await fetch(`${base}/api/devices?api=${String(UI_API.speaks)}`)).json()) as { devices: { device: string; beings: { id: string; name: string }[] }[] };
    const being = (name: string) => {
      for (const d of devices.devices) for (const b of d.beings) if (b.name.startsWith(name)) return { device: d.device, as: b.id };
      throw new Error(`no demo device holds ${name}`);
    };
    const [priya, tomek] = [being("priya"), being("tomek")];
    const q = (who: { device: string; as: string }, extra: Record<string, string> = {}) => new URLSearchParams({ device: who.device, as: who.as, api: String(UI_API.speaks), ...extra }).toString();
    const act = async (who: { device: string; as: string }, body: object) => (await (await fetch(`${base}/api/act?${q(who)}`, { method: "POST", body: JSON.stringify(body) })).json()) as { ok: boolean; made?: string; reason?: string };
    interface Seen { id: string; kind?: string; name?: string; at?: number; typed?: { kind: string; published?: number | null; followers?: string }; contains?: Seen[] }
    const project = async (who: { device: string; as: string }, extra: Record<string, string>) => ((await (await fetch(`${base}/api/project?${q(who, extra)}`)).json()) as { things: Seen[] }).things;
    const pond = (await project(priya, { fn: "held", kind: "place.server", depth: "1" })).find((s) => s.name?.includes("pond") === true);
    if (pond === undefined) throw new Error("the demo has no pond server");

    // Forward: each place shown by its server's icon, a conversation by the other person's picture, as the rail and the DM list show them.
    await address(page, "roomful.chat");
    await page.waitForFunction(() => deepAll(".spaces-item").some((e) => e.getAttribute("title")?.includes("pond") === true), { timeout: 8000 });
    await page.evaluate(() => { deepAll(".spaces-item").find((e) => e.getAttribute("title")?.includes("pond") === true)?.click(); });
    await clickText(page, ".channel", "general");
    await waitDeep(page, 'article.item [data-tool="share"]', { timeout: 20000 });
    await page.evaluate(() => { deepAll('article.item[data-depth="0"] [data-tool="share"]').at(-1)?.click(); });
    await waitDeep(page, ".share-to-place");
    await page.waitForFunction(() => deepAll(".share-to-place").filter((p) => p.textContent.includes("pond people")).every((p) => p.querySelector("img.avatar-picture") !== null), { timeout: 8000 }).then(() => check("Forward shows a server's channels by the server's icon", true), () => check("Forward shows a server's channels by the server's icon", false));
    const railIcon = await page.evaluate(() => deepAll(".spaces-item").find((e) => e.getAttribute("title")?.includes("pond") === true)?.querySelector("img")?.getAttribute("src") ?? "");
    await check("Forward's server icon is the rail's", railIcon !== "" && (await page.evaluate((src) => deepAll(".share-to-place img.avatar-picture").some((i) => i.getAttribute("src") === src), railIcon)));
    await page.evaluate(() => { deepAll(".share-to-dialog")[0]?.scrollIntoView({ block: "center" }); });
    await settledMotion(page);
    await shot(page, "r21-roomful-01-forward-icons");
    await page.keyboard.press("Escape");
    await Bun.sleep(300);

    // Create Channel, from the server menu: the types this server allows, each with its line.
    await clickDeep(page, ".space-menu-open");
    await clickDeep(page, '[data-menu="create-channel"]');
    await waitDeep(page, ".create-channel-type");
    await check("Create Channel offers the types the composition names", (await page.evaluate(() => deepAll(".create-channel-type-label").map((e) => e.textContent).join(","))) === "Text,Forum,Announcement");
    await page.evaluate(() => { deepAll(".create-channel-dialog")[0]?.scrollIntoView({ block: "center" }); });
    await settledMotion(page);
    await shot(page, "r21-roomful-02-create-channel");
    await page.keyboard.press("Escape");
    await Bun.sleep(300);
    await check("Escape closes Create Channel", (await deepCount(page, ".create-channel")) === 0);

    // From the + beside the channel list: an announcement channel, named as Discord writes names, then shown with its megaphone and Follow.
    await clickDeep(page, ".channels-add");
    await waitDeep(page, ".create-channel-type");
    await check("opened from the list, it says which list", (await page.evaluate(() => deepAll(".create-channel-within")[0]?.textContent ?? "")).includes("Text channels"));
    await page.evaluate(() => { deepAll(".create-channel-type").find((t) => t.textContent.includes("Announcement"))?.querySelector("input")?.click(); });
    await page.evaluate(() => { deepAll(".create-channel-name input")[0]?.focus({ preventScroll: true }); });
    await page.keyboard.type("Frog News");
    await check("the name is written as a channel name", (await page.evaluate(() => (deepAll(".create-channel-name input")[0] as HTMLInputElement | undefined)?.value)) === "frog-news");
    await check("the name field shows the chosen type's icon", (await deepCount(page, ".create-channel-name-icon svg, .create-channel-name-icon .glyph")) > 0);
    await page.evaluate(() => { deepAll(".create-channel-dialog")[0]?.scrollIntoView({ block: "center" }); });
    await settledMotion(page);
    await shot(page, "r21-roomful-03-create-announcement");
    await clickDeep(page, ".create-channel-submit");
    await page.waitForFunction(() => deepAll(".title-name").some((e) => e.textContent.includes("frog-news")), { timeout: 8000 }).then(() => check("Create Channel makes the channel and shows it", true), () => check("Create Channel makes the channel and shows it", false));
    await page.waitForFunction(() => deepAll('.title-mark[data-mark="announce"]').length > 0 && deepAll(".follow").length > 0, { timeout: 8000 }).then(() => check("the new announcement channel's header has the megaphone and Follow, not #", true), () => check("the new announcement channel's header has the megaphone and Follow, not #", false));
    await page.waitForFunction(() => deepAll(".channel[aria-current]").some((a) => a.textContent.includes("frog-news") && a.querySelector('[data-icon="announce"]') !== null), { timeout: 8000 }).then(() => check("the new announcement channel is marked by its megaphone in the list", true), () => check("the new announcement channel is marked by its megaphone in the list", false));
    await settledMotion(page);
    await shot(page, "r21-roomful-04-announcement-header");
    // Undo: the server hides the new channel, so later steps see the server as it was (nothing deletes: AG-5).
    const fresh = (await project(priya, { fn: "held", kind: "place.server", depth: "1" })).find((s) => s.id === pond.id)?.contains?.find((c) => c.name === "frog-news");
    const hidden = fresh === undefined ? { ok: false, reason: "not found" } : await act(priya, { do: "relate", scope: pond.id, rel: "hides", to: fresh.id });
    await check(`the made channel is hidden again (${hidden.reason ?? ""})`, hidden.ok);
    await page.waitForFunction(() => !deepAll(".channel").some((e) => e.textContent.includes("frog-news")), { timeout: 8000 }).then(() => check("the hidden channel leaves the list", true), () => check("the hidden channel leaves the list", false));

    // Followers are read by the channel's managers: Tomek reads #announcements but isn't told how many follow it.
    await asDevice(page, "tomek's laptop");
    await address(page, "roomful.chat");
    await page.waitForFunction(() => deepAll(".spaces-item").some((e) => e.getAttribute("title")?.includes("pond") === true), { timeout: 8000 });
    await page.evaluate(() => { deepAll(".spaces-item").find((e) => e.getAttribute("title")?.includes("pond") === true)?.click(); });
    await clickText(page, ".channel", "announcements");
    await clickDeep(page, ".follow");
    await waitDeep(page, ".follow-dialog");
    await Bun.sleep(600);
    await check("someone who doesn't manage the channel isn't shown its follower count", (await deepCount(page, ".follow-count")) === 0);
    await settledMotion(page);
    await shot(page, "r21-roomful-05-follow-not-manager");
    await page.keyboard.press("Escape");
    await Bun.sleep(300);
    await asDevice(page, "priya's phone");

    // A published message with a file reaches the following channel with the file attached again, by the source server's picture.
    const news = pond.contains?.find((c) => c.name === "announcements")?.id;
    if (news === undefined) throw new Error("no #announcements");
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect width="320" height="200" fill="#cfe8d4"/><path d="M20 160 Q90 40 160 120 T300 60" stroke="#24502b" stroke-width="10" fill="none"/></svg>`;
    const posted = await act(priya, { do: "make", kind: "message", in: news, props: { text: "the new pond map 🗺️", attachments: [{ prop: "file:0", name: "pond map.svg", type: "image/svg+xml", size: svg.length, alt: "" }] }, relations: [], readers: [`read@${news}`], writers: [], admins: [], until: null });
    if (posted.made === undefined) throw new Error(`posting the map failed: ${posted.reason ?? ""}`);
    const attached = (await (await fetch(`${base}/api/attach?${q(priya, { scope: posted.made, prop: "file:0", type: "image/svg+xml" })}`, { method: "POST", body: svg })).json()) as { ok: boolean; reason?: string };
    await check(`the map is attached to the source (${attached.reason ?? ""})`, attached.ok);
    await act(priya, { do: "relate", scope: news, rel: "publishes", to: posted.made });
    await asDevice(page, "dae's tablet");
    await address(page, "roomful.chat");
    await page.waitForFunction(() => deepAll(".spaces-item").some((e) => e.getAttribute("title")?.includes("drawing club") === true), { timeout: 8000 });
    await page.evaluate(() => { deepAll(".spaces-item").find((e) => e.getAttribute("title")?.includes("drawing club") === true)?.click(); });
    await clickText(page, ".channel", "pond-news");
    await page.waitForFunction(() => deepAll("article.item").some((a) => a.textContent.includes("the new pond map") && a.querySelector(".byline-tag") !== null && a.querySelector(".attachments img, .attachment img") !== null), { timeout: 30000 }).then(() => check("a published file arrives with the copy, attached again", true), () => check("a published file arrives with the copy, attached again", false));
    await check("copies are shown by the source server's icon, not an initial", await page.evaluate(() => deepAll("article.item").filter((a) => a.querySelector(".byline-tag") !== null).every((a) => a.querySelector(".avatar img.avatar-picture") !== null)));
    await page.evaluate(() => { deepAll("article.item").find((a) => a.textContent.includes("the new pond map"))?.scrollIntoView({ block: "center" }); });
    await settledMotion(page);
    await shot(page, "r21-roomful-06-copy-with-file-and-icon");
    await asDevice(page, "priya's phone");

    // NEW and the day: where the first unread message is also the first of its day, one line with both.
    const midnight = new Date().setHours(0, 0, 0, 0);
    const whenOf = (t: Seen) => (typeof t.typed?.published === "number" ? t.typed.published : (t.at ?? 0));
    let quiet: string | null = null;
    for (const c of pond.contains ?? []) {
      if (c.kind !== "place.channel" || c.id === news) continue;
      const items = (await project(priya, { fn: "items", scope: c.id, depth: "0" })).filter((t) => t.kind === "message");
      if (items.length > 0 && items.every((t) => whenOf(t) < midnight)) { quiet = c.id; break; }
    }
    if (quiet === null) problems.push("no channel in pond people has only messages from before today");
    else {
      // Read to the end first, so what tomek writes is the first unread, then leave and come back to it.
      await address(page, "roomful.chat");
      await page.waitForFunction(() => deepAll(".spaces-item").some((e) => e.getAttribute("title")?.includes("pond") === true), { timeout: 8000 });
      await page.evaluate(() => { deepAll(".spaces-item").find((e) => e.getAttribute("title")?.includes("pond") === true)?.click(); });
      await clickDeep(page, `.channel[href*="${quiet}"]`);
      await waitDeep(page, "article.item");
      await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); });
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => deepAll(".unreads-bar").length === 0, { timeout: 8000 }).catch(() => undefined);
      await Bun.sleep(600);
      await clickText(page, ".channel", "pets");
      const said = await act(tomek, { do: "make", kind: "message", in: quiet, props: { text: "first one in here today 🐸" }, relations: [], readers: [`read@${quiet}`], writers: [], admins: [], until: null });
      await check("tomek writes in a quiet channel", said.ok);
      await page.waitForFunction((c) => deepAll(`.channel[data-unread][href*="${c}"]`).length === 1, { timeout: 8000 }, quiet).catch(() => undefined);
      await clickDeep(page, `.channel[href*="${quiet}"]`);
      await waitDeep(page, ".unread-line");
      await page.waitForFunction(() => deepAll("li[data-day-start] .item-divider > .day-divider + .unread-line").length === 1, { timeout: 8000 }).then(() => check("the NEW mark and the day divider share one line", true), () => check("the NEW mark and the day divider share one line", false));
      await check("one line, not two: the divider and the mark sit at the same height", await page.evaluate(() => {
        const line = deepAll("li[data-day-start] .unread-line")[0];
        const d = line?.previousElementSibling?.getBoundingClientRect();
        const u = line?.getBoundingClientRect();
        return d !== undefined && u !== undefined && Math.abs((d.top + d.bottom) / 2 - (u.top + u.bottom) / 2) < 4;
      }));
      await page.evaluate(() => { deepAll(".unread-line")[0]?.scrollIntoView({ block: "center" }); });
      await settledMotion(page);
      await shot(page, "r21-roomful-07-new-and-day");
      await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); });
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => deepAll(".unreads-bar").length === 0, { timeout: 8000 }).catch(() => undefined);
    }
    await asDevice(page, "dae's tablet");
  }
  // Roomful: Download your data, from the viewer's own settings, as a zip made through the same API a program reads.
  await clickDeep(page, '.user-panel [data-tool="settings"]');
  await waitDeep(page, ".settings-layer .identity-form");
  await page.evaluate(() => { deepAll(".settings-nav button").find((b) => b.textContent.includes("Data & Privacy"))?.click(); });
  await waitDeep(page, ".export-data-request");
  await clickDeep(page, ".export-data-request");
  await page.waitForFunction(() => deepAll(".export-data-download").length > 0, { timeout: 20000 }).then(() => check("Request data makes an archive to download", true), () => check("Request data makes an archive to download", false));
  await check("the archive is a zip of the viewer's things", await page.evaluate(async () => {
    const a = deepAll(".export-data-download")[0] as HTMLAnchorElement | undefined;
    if (a?.download.endsWith(".zip") !== true) return false;
    const bytes = new Uint8Array(await (await fetch(a.href)).arrayBuffer());
    return bytes[0] === 0x50 && bytes[1] === 0x4b && new TextDecoder().decode(bytes).includes("data/things.json");
  }));
  await shot(page, "86-roomful-download-your-data");
  await page.keyboard.press("Escape");
  await Bun.sleep(300);
  await asDevice(page, "priya's phone");

  // Photoloop: a person's profile as a picture grid, a post opened over it.
  await address(page, "photoloop.pics");
  await waitDeep(page, ".byline-name");
  await page.evaluate(() => { deepAll(".byline-name").find((e) => e.textContent.includes("dae"))?.click(); });
  await waitDeep(page, ".gallery-tile");
  await check("a Photoloop profile shows its posts as a grid", (await deepCount(page, ".gallery-tile")) === 3);
  await settledMotion(page);
  await shot(page, "60-photoloop-profile");
  await clickDeep(page, ".gallery-open");
  await waitDeep(page, ".post-modal .item");
  await check("a tile opens its post over the profile", (await deepCount(page, ".post-modal .item :is(.media-image, .attachment-image)")) >= 1);
  await shot(page, "61-photoloop-post-modal");
  await page.keyboard.press("Escape");

  // Threadhouse: post flair and a member's flair.
  await address(page, "threadhouse.forum");
  await waitDeep(page, ".label-pill");
  await check("posts carry their flair", (await page.evaluate(() => deepAll(".label-pill").map((e) => e.textContent))).includes("PSA"));
  await check("a member's flair shows beside their name", (await page.evaluate(() => deepAll(".byline-flair").map((e) => e.textContent))).includes("tree frog enthusiast"));
  await settledMotion(page);
  await shot(page, "62-threadhouse-flair");

  // --- Round 20: polls, events, stories and highlights ---------------------------------------------
  {
    /** Looks through `device`, which the profile menu lists only when it isn't the one already in use. */
    const onDevice = async (device: string) => {
      await page.click("[data-profile-button]");
      const other = await page.$(`[data-device="${device}"]`);
      if (other === null) await page.keyboard.press("Escape");
      else await other.click();
      await Bun.sleep(800);
    };
    const pond = async () => {
      await address(page, "roomful.chat");
      await page.waitForFunction(() => deepAll(".spaces-item").length > 1);
      await page.evaluate(() => { deepAll(".spaces-item").find((e) => e.getAttribute("title")?.includes("pond") === true)?.click(); });
      await expectText(page, "welcome to the pond", "the server opens on #general");
    };
    /** Clicks `sel` inside the poll asking `question`. */
    const inPoll = (question: string, sel: string, nth = 0) => page.evaluate((q, x, i) => { (deepAll(".poll").find((p) => p.querySelector(".poll-question")?.textContent === q)?.querySelectorAll<HTMLElement>(x)[i])?.click(); }, question, sel, nth);
    const pollState = (question: string) => page.evaluate((q) => deepAll(".poll").find((p) => p.querySelector(".poll-question")?.textContent === q)?.getAttribute("data-state") ?? "", question);
    /** Chooses the `nth` answer of the poll asking `question` and sends it, once the choice has taken. */
    const vote = async (question: string, nth: number) => {
      await page.waitForFunction((q) => deepAll(".poll").some((p) => p.querySelector(".poll-question")?.textContent === q && p.getAttribute("data-state") === "open"), { timeout: 8000 }, question);
      await inPoll(question, ".poll-choose", nth);
      await page.waitForFunction((q) => deepAll(".poll").find((p) => p.querySelector(".poll-question")?.textContent === q)?.querySelector<HTMLButtonElement>(".poll-vote")?.disabled === false, { timeout: 8000 }, question);
      await inPoll(question, ".poll-vote");
    };
    const pollText = (question: string, sel: string) => page.evaluate((q, x) => deepAll(".poll").find((p) => p.querySelector(".poll-question")?.textContent === q)?.querySelector(x)?.textContent ?? "", question, sel);

    // Discord's poll: made from the composer's +, its own question and answers; voted on two devices, a vote changed.
    await onDevice("priya's phone");
    await pond();
    await clickDeep(page, ".composer-menu-open");
    await clickText(page, ".composer-menu-panel .composer-part", "Create Poll");
    await waitDeep(page, ".poll-question-input");
    await page.keyboard.type("bring what?");
    await clickDeep(page, ".poll-make-answer:nth-of-type(1) .poll-answer-input");
    await page.keyboard.type("thermos");
    await clickDeep(page, ".poll-make-answer:nth-of-type(2) .poll-answer-input");
    await page.keyboard.type("biscuits");
    await shot(page, "81-roomful-poll-composer");
    await clickDeep(page, ".poll-post");
    await page.waitForFunction(() => deepAll(".poll-question").some((e) => e.textContent === "bring what?"), { timeout: 8000 }).then(() => check("a poll made from the composer's + is posted with its own question", true), () => check("a poll made from the composer's + is posted with its own question", false));
    await vote("bring what?", 0);
    await page.waitForFunction(() => deepAll(".poll").some((p) => p.querySelector(".poll-question")?.textContent === "bring what?" && p.querySelector(".poll-answer[data-mine]") !== null), { timeout: 8000 }).catch(() => undefined);
    await check("voting shows the results, the voter's answer marked", (await pollState("bring what?")) === "results" && (await pollText("bring what?", ".poll-answer[data-mine] .poll-text")) === "thermos");
    await onDevice("tomek's laptop");
    await pond();
    // tomek hasn't read #general, so it opens at his first unread message; the poll is the newest.
    await page.waitForFunction(() => { const list = deepAll(".items-scroll")[0]; if (list) list.scrollTop = list.scrollHeight; return deepAll(".poll-question").some((e) => e.textContent === "bring what?"); }, { timeout: 8000, polling: 200 });
    await vote("bring what?", 1);
    await page.waitForFunction(() => deepAll(".poll").some((p) => p.querySelector(".poll-question")?.textContent === "bring what?" && p.querySelector(".poll-total")?.textContent === "2 votes"), { timeout: 8000 }).then(() => check("a second person's vote on another device is counted", true), () => check("a second person's vote on another device is counted", false));
    await inPoll("bring what?", ".poll-unvote");
    await vote("bring what?", 0);
    await page.waitForFunction(() => deepAll(".poll").some((p) => p.querySelector(".poll-question")?.textContent === "bring what?" && p.querySelector('.poll-answer[data-key="0"] .poll-share')?.textContent === "100%"), { timeout: 8000 }).then(() => check("a changed vote replaces the one before: both on thermos", true), () => check("a changed vote replaces the one before: both on thermos", false));
    await inPoll("bring what?", ".poll-total");
    await waitDeep(page, ".poll-voters .poll-voter");
    await check("who voted is listed per answer", (await page.evaluate(() => deepAll(".poll-voters .poll-voter").map((e) => e.textContent))).length === 2);
    await page.keyboard.press("Escape");
    await page.evaluate(() => { const items = deepAll(".space-items")[0]; if (items) items.scrollTop = items.scrollHeight; });
    await shot(page, "81b-roomful-poll-results");

    // X's poll on Quipline: choices in the composer, a press is the vote, results as bars.
    await onDevice("priya's phone");
    await address(page, "quipline.social");
    await waitDeep(page, ".space-lead .composer-bar .composer-part");
    await clickDeep(page, ".space-lead .composer .cm-content");
    await page.keyboard.type("tea or coffee for the walk");
    await clickDeep(page, ".space-lead .composer-bar .composer-part");
    await clickDeep(page, ".space-lead .poll-make-answer:nth-of-type(1) .poll-answer-input");
    await page.keyboard.type("tea");
    await clickDeep(page, ".space-lead .poll-make-answer:nth-of-type(2) .poll-answer-input");
    await page.keyboard.type("coffee");
    await shot(page, "82-quipline-poll-composer");
    await clickDeep(page, ".space-lead .composer-submit");
    await expectText(page, "tea or coffee for the walk", "an X poll is posted with the post's words as its question");
    await onDevice("tomek's laptop");
    await address(page, "quipline.social");
    await expectText(page, "tea or coffee for the walk", "the poll reaches a follower");
    await page.evaluate(() => { deepAll("article.item").find((a) => a.textContent.includes("tea or coffee for the walk"))?.querySelector<HTMLElement>(".poll-choose")?.click(); });
    await page.waitForFunction(() => deepAll("article.item").find((a) => a.textContent.includes("tea or coffee for the walk"))?.querySelector(".poll")?.getAttribute("data-state") === "results", { timeout: 8000 }).then(() => check("on Quipline a press is the vote, and the results show at once", true), () => check("on Quipline a press is the vote, and the results show at once", false));
    await page.evaluate(() => { deepAll("article.item").find((a) => a.textContent.includes("tea or coffee for the walk"))?.scrollIntoView({ block: "center" }); });
    await shot(page, "82b-quipline-poll-results");

    // Events: the count above the channels, the list, interest, and making one in steps.
    await onDevice("priya's phone");
    await pond();
    await check("the events button counts the coming event", (await page.evaluate(() => deepAll(".events-count")[0]?.textContent ?? "")) === "1 Event");
    await clickDeep(page, ".events-open");
    await waitDeep(page, ".event-card");
    await check("the seeded event shows with two interested", (await page.evaluate(() => deepAll(".event-card .event-interested-count")[0]?.textContent ?? "")).includes("2"));
    await shot(page, "83-roomful-events");
    await clickDeep(page, ".events-create");
    await clickDeep(page, ".event-make .event-field input");
    await page.keyboard.type("the big pond");
    await clickDeep(page, ".event-make-next");
    await clickDeep(page, ".event-name-input");
    await page.keyboard.type("frog count night 🐸");
    await clickDeep(page, ".event-make textarea");
    await page.keyboard.type("torches, notebooks, quiet voices");
    await clickDeep(page, ".event-make-next");
    await waitDeep(page, ".event-make .event-card");
    await shot(page, "83b-roomful-event-review");
    await clickDeep(page, ".event-make-create");
    await page.waitForFunction(() => deepAll(".events-count")[0]?.textContent === "2 Events", { timeout: 8000 }).then(() => check("a made event is counted", true), () => check("a made event is counted", false));
    await page.waitForFunction(() => deepAll(".event-card").some((c) => c.textContent.includes("frog count night")), { timeout: 8000 });
    await page.evaluate(() => { deepAll(".event-card").find((c) => c.textContent.includes("frog count night"))?.querySelector<HTMLElement>(".event-answer")?.click(); });
    await page.waitForFunction(() => deepAll(".event-card").find((c) => c.textContent.includes("frog count night"))?.querySelector(".event-answer")?.getAttribute("aria-pressed") === "true", { timeout: 8000 }).then(() => check("interest in an event is the viewer's mark", true), () => check("interest in an event is the viewer's mark", false));
    // Taken back: the interest, then the event, cancelled by its maker.
    await page.evaluate(() => { deepAll(".event-card").find((c) => c.textContent.includes("frog count night"))?.querySelector<HTMLElement>(".event-answer")?.click(); });
    await page.waitForFunction(() => deepAll(".event-card").find((c) => c.textContent.includes("frog count night"))?.querySelector(".event-answer")?.getAttribute("aria-pressed") === "false", { timeout: 8000 });
    await page.evaluate(() => { deepAll(".event-card .event-name-open").find((e) => e.textContent.includes("frog count night"))?.click(); });
    await clickDeep(page, ".event-page .event-cancel");
    await page.waitForFunction(() => deepAll(".events-count")[0]?.textContent === "1 Event", { timeout: 8000 }).then(() => check("a cancelled event leaves the list", true), () => check("a cancelled event leaves the list", false));
    await page.keyboard.press("Escape");

    // Stories: posted from Your story, seen, answered privately; a highlight on a profile.
    await address(page, "photoloop.pics");
    await waitDeep(page, ".story-add");
    await clickDeep(page, ".story-add");
    const storyPicker = await page.$(">>> .story-new input.story-new-input");
    await storyPicker?.uploadFile(frogSvg);
    await waitDeep(page, ".story-new-text");
    await clickDeep(page, ".story-new-text");
    await page.keyboard.type("frog spotted");
    await clickDeep(page, ".story-new-share");
    await page.waitForFunction(() => deepAll('.story[data-own]').some((e) => !e.hasAttribute("data-empty")), { timeout: 8000 }).then(() => check("a story posted from Your story is in the tray", true), () => check("a story posted from Your story is in the tray", false));
    await clickDeep(page, '.story[data-story="tomek"]');
    await waitDeep(page, ".story-card .story-image");
    await clickDeep(page, ".story-pause");
    await clickDeep(page, ".story-reply-input");
    await page.keyboard.type("so loud!!");
    await page.keyboard.press("Enter");
    await expectText(page, "Message sent", "a reply to a story is sent");
    await shot(page, "84-photoloop-story-viewer");
    await page.keyboard.press("Escape");
    await clickDeep(page, ".story-step[data-step='next']").catch(() => undefined);
    await page.keyboard.press("Escape");
    await address(page, "roomful.chat");
    await page.evaluate(() => { deepAll(".channel").find((c) => c.querySelector(".channel-name")?.textContent === "tomek")?.click(); });
    await expectText(page, "so loud!!", "the story's reply arrives in the conversation with its author");
    await address(page, "photoloop.pics");
    await waitDeep(page, ".byline-name");
    await page.evaluate(() => { deepAll(".byline-name").find((e) => e.textContent.includes("tomek"))?.click(); });
    await page.waitForFunction(() => deepAll(".highlight-name").some((e) => e.textContent === "ponds 🐸"), { timeout: 8000 }).then(() => check("a profile shows its highlights", true), () => check("a profile shows its highlights", false));
    await settledMotion(page);
    await shot(page, "84b-photoloop-highlights");
    await clickDeep(page, '.highlight:not([data-new])');
    await waitDeep(page, ".story-card .story-image");
    await check("a highlight opens its stories in the viewer", (await page.evaluate(() => deepAll(".story-head .story-name")[0]?.textContent ?? "")) === "ponds 🐸");
    await page.keyboard.press("Escape");
    await clickDeep(page, '.site-nav-item[data-page="profile"]');
    await waitDeep(page, ".highlight[data-new]");
    await clickDeep(page, ".highlight[data-new]");
    await clickDeep(page, ".highlight-new-name");
    await page.keyboard.type("frogs");
    await clickDeep(page, ".highlight-new-next");
    await waitDeep(page, ".highlight-new-story");
    await clickDeep(page, ".highlight-new-story");
    await clickDeep(page, ".highlight-new-done");
    await page.waitForFunction(() => deepAll(".highlight-name").some((e) => e.textContent === "frogs"), { timeout: 8000 }).then(() => check("a story kept in a new highlight on one's own profile", true), () => check("a story kept in a new highlight on one's own profile", false));
    await shot(page, "84c-photoloop-own-highlight");
  }
  // --- Pictures (the images agent): avatars, banners and icons as uploaded pictures, changed where each platform changes them. ---
  {
    const src = (sel: string) => page.evaluate((s) => deepAll(s).map((e) => e.querySelector("img")?.getAttribute("src") ?? null), sel);
    const shown = (sel: string) => page.waitForFunction((s) => deepAll(s).some((e) => e.getAttribute("data-picture") === "shown"), { timeout: 8000 }, sel).then(() => true, () => false);
    const upload = async (sel: string, file: string) => {
      const input = await page.$(`>>> ${sel} input.picture-input`);
      if (input === null) throw new Error(`no picture input in ${sel}`);
      await input.uploadFile(file);
    };
    const changed = (sel: string, was: string | null) => page.waitForFunction((s, w) => deepAll(s).some((e) => { const img = e.querySelector("img"); return img !== null && img.getAttribute("src") !== w && e.getAttribute("data-picture") === "shown"; }), { timeout: 10000 }, sel, was).then(() => true, () => false);

    // Quipline: a profile's banner and avatar, and Edit profile's pickers with X's crop dialog.
    await address(page, "quipline.social");
    await clickDeep(page, '.site-nav-item[data-page="profile"]');
    await waitDeep(page, ".profile .profile-banner");
    await settledMotion(page);
    await check("a Quipline profile draws its banner picture", await shown(".profile .profile-banner"));
    await check("and its avatar picture", await shown(".profile .profile-head .avatar"));
    {
      const box = await page.evaluate(() => { const r = deepAll(".profile .profile-head .avatar")[0]?.getBoundingClientRect(); return r === undefined ? null : [r.width, r.height]; });
      await check(`the avatar keeps its size with its picture (${JSON.stringify(box)})`, box !== null && box[0] === 142 && box[1] === 142);
    }
    await shot(page, "89-quipline-profile-pictures");
    await clickDeep(page, ".profile-edit");
    await waitDeep(page, '.profile-editor .picture-chooser[data-prop="bannerImage"] .picture-choose');
    await check("Edit profile offers removing the banner but not the avatar, as X does", (await deepCount(page, '.profile-editor .picture-chooser[data-prop="bannerImage"] .picture-remove')) === 1 && (await deepCount(page, '.profile-editor .picture-chooser[data-prop="avatar"] .picture-remove')) === 0);
    const bannerWas = (await src('.profile-editor .profile-banner'))[0] ?? null;
    await upload('.profile-editor .picture-chooser[data-prop="bannerImage"]', pondPngFile);
    await waitDeep(page, ".crop-dialog .crop-image");
    await page.waitForFunction(() => deepAll(".crop-apply").some((b) => !(b as HTMLButtonElement).disabled), { timeout: 6000 });
    await clickDeep(page, ".crop-zoom-in");
    await shot(page, "89b-quipline-crop");
    await clickDeep(page, ".crop-apply");
    await check("the cropped banner is uploaded and drawn in Edit profile", await changed(".profile-editor .profile-banner", bannerWas));
    await shot(page, "89c-quipline-edit-profile-pickers");
    await page.keyboard.press("Escape");
    await check("and on the profile behind it", await changed(".profile > .profile-banner", bannerWas));

    // Roomful: server icons in the rail, avatars in messages and the member list, a per-server avatar.
    await address(page, "roomful.chat");
    await page.waitForFunction(() => deepAll(".spaces-item").length > 1);
    await page.evaluate(() => { deepAll(".spaces-item").find((e) => e.getAttribute("title")?.includes("pond") === true)?.click(); });
    await expectText(page, "welcome to the pond", "the server opens for its pictures");
    await settledMotion(page);
    await check("the rail draws the server's icon", await shown(".spaces-item:not([data-home]) .avatar"));
    await check("messages draw their authors' avatars", await shown(".item-side .avatar"));
    await check("the member list draws avatars", await shown(".members .member .avatar"));
    {
      const devices = (await (await fetch(`${base}/api/devices`)).json()) as { devices: { beings: { name: string; avatar?: { scope: string } }[] }[] };
      const own = devices.devices.flatMap((d) => d.beings).find((b) => b.name === "tomek")?.avatar?.scope ?? "?";
      const [listed] = await src('.members .member[data-member="tomek"] .avatar');
      // A chat opens at its newest message; the one looked at is among its oldest.
      await page.evaluate(() => { const s = deepAll(".items-scroll")[0]; if (s) s.scrollTop = 0; });
      await page.waitForFunction(() => deepAll("article.item").some((a) => a.textContent.includes("it's beautiful")), { timeout: 6000 }).catch(() => undefined);
      const byline = await page.evaluate(() => deepAll("article.item").find((a) => a.textContent.includes("it's beautiful"))?.querySelector(".avatar img")?.getAttribute("src") ?? null);
      await check("tomek's avatar for this server shows here in place of his own, in messages and the member list alike", typeof listed === "string" && listed === byline && !listed.includes(own));
    }
    await shot(page, "90-roomful-pictures");
    await clickDeep(page, ".space-menu-open");
    await clickDeep(page, '[data-menu="settings"]');
    await waitDeep(page, '.space-picture[data-field="icon"] .picture-choose');
    const iconWas = (await src('.space-picture[data-field="icon"] .avatar'))[0] ?? null;
    await upload('.space-picture[data-field="icon"]', pondPngFile);
    await waitDeep(page, ".crop-dialog .crop-apply");
    await page.waitForFunction(() => deepAll(".crop-apply").some((b) => !(b as HTMLButtonElement).disabled), { timeout: 6000 });
    await clickDeep(page, ".crop-apply");
    await check("a server's new icon is uploaded from Server settings → Overview", await changed('.space-picture[data-field="icon"] .avatar', iconWas));
    await check("and the rail draws it", await changed(".spaces-item[aria-current] .avatar", iconWas));
    await shot(page, "90b-roomful-server-icon");
    await page.keyboard.press("Escape");
    // One's own avatar for this server only, from the server's menu.
    const mineWas = await page.evaluate(() => deepAll(".user-panel .avatar img")[0]?.getAttribute("src") ?? null);
    await clickDeep(page, ".space-menu-open");
    await clickDeep(page, '[data-menu="profile"]');
    await waitDeep(page, '.space-profile-avatar .picture-choose');
    await upload(".space-profile-avatar", frogSvg);
    await waitDeep(page, ".crop-dialog .crop-apply");
    await page.waitForFunction(() => deepAll(".crop-apply").some((b) => !(b as HTMLButtonElement).disabled), { timeout: 6000 });
    await clickDeep(page, ".crop-apply");
    await check("a server avatar is uploaded from the server profile", await changed(".space-profile-avatar .avatar", mineWas));
    await shot(page, "90c-roomful-server-avatar");
    await page.keyboard.press("Escape");
    await check("and draws for its member in this server's messages", await changed(".item-side .avatar", mineWas));
    await clickDeep(page, '.user-panel-tool[data-tool="settings"]');
    await clickDeep(page, '.settings-nav [data-section="profiles"]');
    await waitDeep(page, ".settings-profile-preview .picture-choose");
    await shot(page, "90d-roomful-user-profiles");
    await page.keyboard.press("Escape");

    // Threadhouse: a community's icon and banner, and Mod tools where they're changed.
    await address(page, "threadhouse.forum");
    await waitDeep(page, ".community-banner");
    await settledMotion(page);
    await check("a community's header draws its banner and icon", (await shown(".community-banner")) && (await shown(".community-icon .avatar")));
    await shot(page, "91-threadhouse-community-pictures");
    await clickDeep(page, '[data-open="mod-tools"]');
    await waitDeep(page, '.space-picture[data-field="bannerImage"] .picture-choose');
    await shot(page, "91b-threadhouse-mod-tools-appearance");
    await page.keyboard.press("Escape");

    // Photoloop: avatars over the feed and its stories, a profile's photo, Edit profile's photo alone.
    await address(page, "photoloop.pics");
    await waitDeep(page, ".byline .avatar");
    await settledMotion(page);
    await check("Photoloop's stories and bylines draw avatars", (await shown(".story .avatar")) && (await shown(".byline .avatar")));
    await shot(page, "92-photoloop-feed-avatars");
    await page.evaluate(() => { deepAll(".byline-name").find((e) => e.textContent.includes("dae"))?.click(); });
    await waitDeep(page, ".gallery-tile");
    await settledMotion(page);
    await check("a Photoloop profile draws its photo", await shown(".profile-head .avatar"));
    await shot(page, "92b-photoloop-profile");
  }
  // Round 20, the sites: Explore under X's tabs; Threadhouse's bell beside Join, Follow post on a post's own page, flair in colours; Photoloop's notifications panel, a post opened from the home feed, and dae's profile as nobody styled it.
  await address(page, "quipline.social");
  await clickDeep(page, '.site-nav-item[data-page="explore"]');
  await waitDeep(page, '.tabs [role="tab"]');
  await check("Explore has X's tabs under its search box", JSON.stringify(await page.evaluate(() => deepAll('.tabs [role="tab"]').map((t) => t.textContent))) === JSON.stringify(["For You", "Trending", "News", "Sports", "Entertainment"]));
  await waitDeep(page, '[data-region="for-you"] article.item');
  await check("For You shows trends and posts, and the other tabs are hidden", (await deepCount(page, '[data-region="for-you"] .trend')) > 0 && (await deepCount(page, '[role="tabpanel"][data-shown="false"]')) === 4);
  await settledMotion(page);
  await shot(page, "63-quipline-explore-tabs");
  await clickDeep(page, '.tabs [role="tab"]:nth-child(2)');
  await check("Trending shows its own list once chosen", (await deepCount(page, '[data-region="trending"][data-shown="true"] .trend')) > 0 && (await deepCount(page, '[data-region="for-you"][data-shown="false"]')) === 1);

  await address(page, "threadhouse.forum");
  await waitDeep(page, ".community-join");
  const row = await page.evaluate(() => {
    const box = (s: string) => deepAll(s)[0]?.getBoundingClientRect();
    const bell = box(".space-actions .notify-settings-open");
    const join = box(".community-join");
    const name = box(".community-name");
    return bell && join && name ? { across: Math.abs(bell.top + bell.height / 2 - (join.top + join.height / 2)), before: bell.right <= join.left, withName: bell.top < name.bottom } : null;
  });
  await check("the community's bell is in the header's row, just before Join", row !== null && row.across < 4 && row.before && row.withName);
  await settledMotion(page);
  await shot(page, "64-threadhouse-header");
  await check("a post in the list has no Follow post", (await deepCount(page, "article.item")) >= 3 && (await deepCount(page, ".item-foot .notify-settings")) === 0);
  await shot(page, "65a-threadhouse-list-without-follow");
  await clickText(page, "h2.heading a", "pond etiquette");
  await waitDeep(page, 'article.item[data-state="focused"] .item-follow .notify-settings');
  await check("the post's own page has Follow post, its comments don't", (await deepCount(page, ".item-follow .notify-settings")) === 1);
  await settledMotion(page);
  await shot(page, "65b-threadhouse-post-follow");

  await address(page, "threadhouse.forum");
  await clickDeep(page, ".community-mod");
  await clickText(page, '[data-section="more"]', "Post flair");
  await waitDeep(page, '.labels-row[data-label="PSA"]');
  await clickDeep(page, '.labels-row[data-label="PSA"] .label-swatch[aria-label="#c2255c"]');
  await waitDeep(page, '.labels-row[data-label="PSA"] .label-pill[data-coloured]');
  await check("a moderator gives a flair its colours", true);
  await shot(page, "66a-threadhouse-flair-editor");
  await page.keyboard.press("Escape");
  await Bun.sleep(300);
  await page.evaluate(() => { deepAll("article.item").find((a) => a.textContent.includes("pond etiquette"))?.querySelector<HTMLElement>(".labels-open")?.click(); });
  await Bun.sleep(300);
  await clickText(page, '.labels-menu [role="radio"]', "PSA");
  await clickDeep(page, ".space-profile-open");
  await waitDeep(page, '.space-profile .label-swatch[aria-label="#099268"]');
  await clickDeep(page, '.space-profile .label-swatch[aria-label="#099268"]');
  await waitDeep(page, ".space-profile-flair-preview[data-coloured]");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => deepAll(".label-pill[data-coloured]").some((p) => p.textContent === "PSA") && deepAll(".byline-flair[data-coloured]").length > 0, { timeout: 8000 }).then(() => check("the post chosen again takes its flair's colours, and the member's flair is in theirs", true), () => check("the post chosen again takes its flair's colours, and the member's flair is in theirs", false));
  await settledMotion(page);
  await shot(page, "66-threadhouse-flair-colours");

  await asDevice(page, "tomek's laptop");
  await address(page, "photoloop.pics");
  await waitDeep(page, ".item-photo .media-image");
  await page.evaluate(() => {
    const post = deepAll("article.item").find((a) => a.textContent.includes("daedraws365") && a.querySelector(".media-image") !== null);
    post?.querySelector<HTMLElement>('.item-foot .reaction[data-prop="like"]')?.click();
    post?.querySelector<HTMLElement>(".item-comments .composer .cm-content")?.focus();
  });
  await page.keyboard.type("the light in this one");
  await page.keyboard.press("Enter");
  await Bun.sleep(800);
  await asDevice(page, "dae's tablet");
  await address(page, "photoloop.pics");
  await waitDeep(page, '.site-nav-item[data-page="notifications"]');
  await clickDeep(page, '.site-nav-item[data-page="notifications"]');
  await waitDeep(page, '.space-notices[data-shown="true"] .notification');
  await check("Notifications opens as a panel beside the nav, by age, with each post's picture", (await deepCount(page, ".space-notices .notifications-section-title")) > 0 && (await deepCount(page, ".space-notices .notification-picture")) > 0 && (await deepCount(page, '.space-nav .site-nav-label')) > 0);
  await shot(page, "67-photoloop-notifications-panel");
  await clickDeep(page, '.site-nav-item[data-page="notifications"]');
  await waitDeep(page, ".item-more .thread-link");
  await check("the home feed offers \"View all\" comments", (await page.evaluate(() => deepAll(".item-more .thread-count").map((e) => e.textContent))).some((t) => /^View (all \d+ comments|1 comment)$/.test(t)));
  const feedUrl = await activeUrl(page);
  await clickDeep(page, ".item-more .thread-link");
  await waitDeep(page, ".post-modal .item-replies article.item");
  await check("the post opens over the feed with its picture and comments", (await deepCount(page, ".post-modal .item-photo .media-image")) >= 1 && (await page.evaluate(() => deepAll(".post-modal .item-replies").some((r) => r.textContent.includes("the light in this one")))));
  await check("and the feed stays where it was", (await activeUrl(page)) === feedUrl);
  await shot(page, "68-photoloop-home-post-modal");
  await page.keyboard.press("Escape");

  await asDevice(page, "tomek's laptop");
  await address(page, "photoloop.pics");
  await waitDeep(page, ".byline-name");
  await page.evaluate(() => { deepAll(".byline-name").find((e) => e.textContent.includes("dae"))?.click(); });
  await waitDeep(page, ".gallery-tile");
  await settledMotion(page);
  const dae = await page.evaluate(() => {
    const space = deepAll(".space")[0];
    const frame = document.querySelector(".space-frame");
    return space && frame ? { bg: getComputedStyle(space).backgroundColor, offset: space.getBoundingClientRect().top - frame.getBoundingClientRect().top, scrolled: document.querySelector(".viewport")?.scrollTop ?? -1 } : null;
  });
  await check(`dae's style for her Quipline profile isn't drawn on her Photoloop profile (${JSON.stringify(dae)})`, dae !== null && dae.bg !== "rgb(255, 0, 0)" && dae.offset === 0 && dae.scrolled === 0);
  await check("Photoloop names her by her bare username", (await page.evaluate(() => deepAll(".profile-handle")[0]?.textContent)) === "daedraws365");
  await shot(page, "69-photoloop-dae-profile");
  await asDevice(page, "priya's phone");
  // --- Read state, typing and presence (70-72): others write, type and come online through the same API any program uses. ---
  {
    const devices = (await (await fetch(`${base}/api/devices?api=${String(UI_API.speaks)}`)).json()) as { devices: { device: string; beings: { id: string; name: string }[] }[] };
    const being = (name: string) => {
      for (const d of devices.devices) for (const b of d.beings) if (b.name.startsWith(name)) return { device: d.device, as: b.id };
      throw new Error(`no demo device holds ${name}`);
    };
    const [tomek, dae, priya] = [being("tomek"), being("dae"), being("priya")];
    const q = (who: { device: string; as: string }, extra: Record<string, string> = {}) => new URLSearchParams({ device: who.device, as: who.as, api: String(UI_API.speaks), ...extra }).toString();
    const post = async (path: string, who: { device: string; as: string }, body: object) => (await (await fetch(`${base}${path}?${q(who)}`, { method: "POST", body: JSON.stringify(body) })).json()) as { ok: boolean; reason?: string };
    const say = async (who: { device: string; as: string }, into: string, text: string) => {
      const out = await post("/api/act", who, { do: "make", kind: "message", in: into, props: { text }, relations: [], readers: [`read@${into}`], writers: [], admins: [], until: null });
      if (!out.ok) throw new Error(`posting as a demo being failed: ${out.reason ?? ""}`);
    };
    const servers = (await (await fetch(`${base}/api/project?${q(priya, { fn: "held", kind: "place.server", depth: "1" })}`)).json()) as { things: { id: string; name?: string; contains?: { id: string; kind?: string; name?: string }[] }[] };
    const pets = servers.things.find((s) => s.name?.includes("pond") === true)?.contains?.find((c) => c.name === "pets")?.id;
    if (pets === undefined) throw new Error("the demo's pond server has no #pets");
    const chats = (await (await fetch(`${base}/api/project?${q(priya, { fn: "held", kind: "place.chat", depth: "2" })}`)).json()) as { things: { id: string; roles?: { principal: { id: string } }[] }[] };
    const group = chats.things.find((c) => [tomek.as, dae.as].every((b) => c.roles?.some((r) => r.principal.id === b) === true))?.id;
    if (group === undefined) throw new Error("the demo has no group chat with tomek and dae");

    await address(page, "roomful.chat");
    await waitDeep(page, ".spaces-item[data-home]");
    const lines = ["newt spotted by the reeds", "two more under the lily pads", "one of them is enormous", "are they the same newts as last year?"];
    for (let i = 0; i < 23; i++) await say(i % 3 === 2 ? dae : tomek, group, lines[i % 4] ?? "");
    await say(dae, pets, "@pri.ya the newts are back, come look");
    await page.waitForFunction(() => deepAll(".spaces-item[data-unread] .spaces-mentions").length > 0, { timeout: 8000 }).then(
      () => check("a server with unread messages has the pill and its mention count", true),
      () => check("a server with unread messages has the pill and its mention count", false),
    );
    await check("the mention count on the server says one", (await page.evaluate(() => deepAll(".spaces-item[data-unread] .spaces-mentions")[0]?.textContent)) === "1");
    await page.waitForFunction((g) => deepAll(`.channel[data-unread][href*="${g}"]`).length === 1, { timeout: 8000 }, group).then(
      () => check("a conversation with unread messages is bright in the list", true),
      () => check("a conversation with unread messages is bright in the list", false),
    );
    await settledMotion(page);
    await shot(page, "70-roomful-unread");

    await clickDeep(page, '.toggle[data-setting="roomful.inbox"]');
    await page.evaluate(() => { deepAll(".notifications-tab").find((t) => t.textContent === "Unreads")?.click(); });
    await page.waitForFunction(() => deepAll(".space-inbox .unreads-place-name").some((e) => e.textContent.includes("#pets")), { timeout: 8000 }).then(
      () => check("the inbox's Unreads lists the places with unread messages", true),
      () => check("the inbox's Unreads lists the places with unread messages", false),
    );
    await shot(page, "70c-roomful-inbox-unreads");
    await clickDeep(page, '.toggle[data-setting="roomful.inbox"]');

    await clickDeep(page, `.channel[href*="${group}"]`);
    await waitDeep(page, ".unread-line");
    await waitDeep(page, ".unreads-bar");
    await check("the bar says how many came since when", /^23 new messages since \d/.test(await page.evaluate(() => deepAll(".unreads-bar-text")[0]?.textContent ?? "")));
    await check("the conversation opens at the first unread message, under its New line", await page.evaluate(() => {
      const line = deepAll(".unread-line")[0]?.getBoundingClientRect();
      const box = deepAll(".items-scroll")[0]?.getBoundingClientRect();
      return line !== undefined && box !== undefined && line.top >= box.top && line.top < box.top + box.height / 2;
    }));
    if ((await deepCount(page, ".members")) === 0) await clickDeep(page, '.toggle[data-setting="roomful.members"]');
    await settledMotion(page);
    await shot(page, "70b-roomful-new-line");
    await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); });
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => deepAll(".unreads-bar").length === 0, { timeout: 8000 }).then(
      () => check("Escape marks the conversation read", true),
      () => check("Escape marks the conversation read", false),
    );
    await check("the New line stays while the conversation is open", (await deepCount(page, ".unread-line")) === 1);

    await post("/api/signal", tomek, { scope: group, payload: { typing: true } });
    await post("/api/signal", dae, { scope: group, payload: { typing: true } });
    await page.waitForFunction(() => deepAll(".typing .typing-name").length === 2, { timeout: 8000 }).then(
      () => check("two people typing are named under the composer", true),
      () => check("two people typing are named under the composer", false),
    );
    const typed = await page.evaluate(() => deepAll(".typing-text")[0]?.textContent ?? "");
    await check(`the typing words are Discord's (${typed})`, / and .* are typing…$/.test(typed) && typed.includes("tomek") && typed.includes("dae"));
    await shot(page, "71-roomful-typing");
    await post("/api/signal", tomek, { scope: group, payload: { typing: false } });
    await post("/api/signal", dae, { scope: group, payload: { typing: false } });

    await post("/api/signal", tomek, { scope: tomek.as, payload: { presence: "online" } });
    await post("/api/signal", dae, { scope: dae.as, payload: { presence: "dnd" } });
    await page.waitForFunction(() => deepAll('.members-group[data-role="online"] .member').length >= 2 && deepAll('.member[data-presence="dnd"]').length === 1, { timeout: 8000 }).then(
      () => check("members are grouped by status, each with their dot", true),
      () => check("members are grouped by status, each with their dot", false),
    );
    await clickDeep(page, ".user-panel-who");
    await waitDeep(page, ".user-panel-status:popover-open .user-panel-choice");
    await shot(page, "72-roomful-presence");
    await clickDeep(page, '.user-panel-choice[data-status="idle"]');
    await page.waitForFunction(() => deepAll('.user-panel .avatar[data-presence="idle"]').length === 1, { timeout: 8000 }).then(
      () => check("the status chosen shows on the viewer's own picture", true),
      () => check("the status chosen shows on the viewer's own picture", false),
    );

    await page.evaluate(() => { deepAll(".spaces-item").find((e) => e.getAttribute("title")?.includes("pond") === true)?.click(); });
    await page.waitForFunction(() => deepAll(".channel[data-unread]").find((c) => c.textContent.includes("pets"))?.querySelector(".channel-mentions")?.textContent === "1", { timeout: 8000 }).then(
      () => check("an unread channel is bright with its mention count", true),
      () => check("an unread channel is bright with its mention count", false),
    );
  }

  // A kick from the server's menu, beside "Invite people": priya, its admin, removes tomek.
  await address(page, "roomful.chat");
  await page.waitForFunction(() => deepAll(".spaces-item").length > 1);
  await page.evaluate(() => { deepAll(".spaces-item").find((e) => e.getAttribute("title")?.includes("pond") === true)?.click(); });
  await expectText(page, "welcome to the pond", "the server opens again for a kick");
  await check("tomek is in the members list beside the server before the kick", await page.evaluate(() => deepAll(".members .member-name").some((e) => e.textContent === "tomek")));
  await clickDeep(page, ".space-menu-open");
  await clickDeep(page, '[data-menu="remove-people"]');
  await waitDeep(page, '.remove-people-list [data-member="tomek"] button');
  await check("Remove people doesn't offer removing yourself", (await deepCount(page, '.remove-people-list [data-member="priya ✿"]')) === 0);
  await clickDeep(page, '.remove-people-list [data-member="tomek"] button[data-does="revoke-membership"]');
  await waitDeep(page, ".confirm .confirm-yes");
  await check("a kick asks first, naming who", (await page.evaluate(() => deepAll(".confirm-title")[0]?.textContent)) === "Kick tomek?");
  await clickDeep(page, ".confirm .confirm-yes");
  await expectText(page, "Kicked tomek", "a kick from the server's menu says it's done");
  await page.waitForFunction(() => deepAll('.remove-people-list [data-member="tomek"]').length === 0, { timeout: 8000 }).then(
    () => check("a kicked member leaves the list, the core having revoked their membership", true),
    () => check("a kicked member leaves the list, the core having revoked their membership", false),
  );
  await check("a kicked member leaves the members list beside the server", !(await page.evaluate(() => deepAll(".members .member-name").some((e) => e.textContent === "tomek"))));
  await shot(page, "41-kicked");
  await page.keyboard.press("Escape");

  // Round 20, the server: Forward with search, several places and a note, carrying the picture; pins; the server's emoji, invites and audit log.
  const itemWith = (text: string) => page.evaluate((t) => deepAll("article.item").find((a) => a.textContent.includes(t))?.dataset.id ?? "", text);
  const hoverItem = async (id: string) => {
    const box = await page.evaluate((i) => {
      const a = deepAll(`article.item[data-id="${i}"]`)[0];
      if (a === undefined) return null;
      a.scrollIntoView({ block: "center" });
      const r = a.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + Math.min(r.height / 2, 20) };
    }, id);
    if (box !== null) await page.mouse.move(box.x, box.y);
  };
  await page.evaluate(() => { deepAll(".channel").find((e) => e.textContent.includes("general"))?.click(); });
  await expectItem(page, "drew a heron", "the heron's picture is in #general");
  const heron = await itemWith("drew a heron");
  await page.evaluate((i) => { deepAll(`article.item[data-id="${i}"] [data-tool="share"]`)[0]?.click(); }, heron);
  await waitDeep(page, ".share-to-place");
  // The frame a dialog centres in is taller than the window here (a defect of the frame, not of Forward), so the dialog is scrolled to.
  await page.evaluate(() => { deepAll(".share-to-dialog")[0]?.scrollIntoView({ block: "center" }); });
  await page.evaluate(() => { deepAll(".share-to-search input")[0]?.focus({ preventScroll: true }); });
  await page.keyboard.type("pe");
  await page.waitForFunction(() => deepAll(".share-to-place").length > 0 && deepAll(".share-to-place").every((p) => /pe/i.test(p.textContent)), { timeout: 6000 }).then(() => check("Forward's search narrows the places to those matching", true), () => check("Forward's search narrows the places to those matching", false));
  await page.evaluate(() => { deepAll(".share-to-place").find((e) => e.textContent.includes("pets"))?.querySelector("input")?.click(); });
  for (let i = 0; i < 2; i++) await page.keyboard.press("Backspace");
  await page.keyboard.type("gam");
  await page.evaluate(() => { deepAll(".share-to-place").find((e) => e.textContent.includes("games-n-stuff"))?.querySelector("input")?.click(); });
  for (let i = 0; i < 3; i++) await page.keyboard.press("Backspace");
  await check("Forward keeps several places chosen across searches", (await deepCount(page, ".share-to-place[data-chosen]")) === 2);
  await page.evaluate(() => { deepAll(".share-to-note")[0]?.focus({ preventScroll: true }); });
  await page.keyboard.type("look at this heron");
  await settledMotion(page);
  await shot(page, "73-roomful-forward-dialog");
  await clickDeep(page, ".share-to-send");
  await expectText(page, "Sent to #games-n-stuff · pond people 🐸 and #pets · pond people 🐸.", "Forward says every place it went");
  await page.keyboard.press("Escape");
  await page.evaluate(() => { deepAll(".channel").find((e) => e.textContent.includes("games-n-stuff"))?.click(); });
  await waitDeep(page, ".provenance");
  await page.waitForFunction(() => deepAll("article.item").some((a) => a.querySelector(".provenance") !== null && a.querySelector('.attachments img, .attachment img, img[src*="file%3A0"], img[src*="file:0"]') !== null), { timeout: 8000 }).then(() => check("the forwarded copy carries the picture, attached to it again", true), () => check("the forwarded copy carries the picture, attached to it again", false));
  await expectText(page, "look at this heron", "the note is sent with the forward");
  await page.evaluate(() => { [...deepAll("article.item")].reverse().find((a) => a.querySelector(".provenance") !== null && a.textContent.includes("drew a heron"))?.scrollIntoView({ block: "center" }); });
  await settledMotion(page);
  await shot(page, "74-roomful-forwarded-attachment");

  // Pins: from a message's More menu, a line in the conversation, the header's list newest first.
  const rematch = await itemWith("rematch. now.");
  await hoverItem(rematch);
  await page.evaluate((i) => { deepAll(`article.item[data-id="${i}"] .person-actions-open`)[0]?.click(); }, rematch);
  await clickText(page, ".person-action", "Pin Message");
  await expectText(page, "pinned a message to this channel", "a pin leaves its line in the conversation");
  const copy = await page.evaluate(() => deepAll("article.item").find((a) => a.querySelector(".provenance") !== null)?.dataset.id ?? "");
  await hoverItem(copy);
  await page.evaluate((i) => { deepAll(`article.item[data-id="${i}"] .person-actions-open`)[0]?.click(); }, copy);
  await clickText(page, ".person-action", "Pin Message");
  await page.waitForFunction(() => deepAll(".pin-notice").length >= 2, { timeout: 8000 }).then(() => check("each pin leaves its own line", true), () => check("each pin leaves its own line", false));
  await page.evaluate(() => { deepAll(".pin-notice").at(-1)?.scrollIntoView({ block: "center" }); });
  await page.mouse.move(5, 5);
  await clickDeep(page, ".pins-open");
  await waitDeep(page, ".pins-popout:popover-open .pins-entry");
  await check("the pinned list shows the newest pinned first", (await page.evaluate(() => deepAll(".pins-entry")[0]?.textContent ?? "")).includes("drew a heron"));
  await check("the pinned list shows both pins", (await deepCount(page, ".pins-entry")) === 2);
  await settledMotion(page);
  await shot(page, "75-roomful-pinned-messages");
  await page.keyboard.press("Escape");

  // The bell: the channel's default worded as the server's, its mute with durations.
  await clickDeep(page, ".notify-settings-open");
  await waitDeep(page, ".notify-settings-panel:popover-open .notify-level");
  await check("the channel's default level is worded as Discord's", (await page.evaluate(() => deepAll('.notify-settings-target[data-target="shown"] .notify-level[data-default]')[0]?.textContent ?? "")).includes("Use Server Default"));
  await clickDeep(page, '.notify-settings-target[data-target="shown"] .notify-mute-open');
  await waitDeep(page, ".notify-mute-duration");
  await shot(page, "76c-roomful-bell-mute");
  await clickText(page, ".notify-mute-duration", "For 1 Hour");
  await page.waitForFunction(() => deepAll(".notify-unmute").length > 0, { timeout: 8000 }).then(() => check("a timed mute shows when it ends", true), () => check("a timed mute shows when it ends", false));
  await clickDeep(page, ".notify-unmute");
  await page.keyboard.press("Escape");

  // A new invite, then Server Settings: the audit log over the server's history, its invites, its emoji.
  await clickDeep(page, ".space-menu-open");
  await clickDeep(page, '[data-menu="invite"]');
  await page.waitForFunction(() => (deepAll(".space-invite-link")[0] as HTMLInputElement | undefined)?.value.includes("#invite=") === true, { timeout: 8000 });
  await page.keyboard.press("Escape");
  await Bun.sleep(300);
  await clickDeep(page, ".space-menu-open");
  await clickDeep(page, '[data-menu="settings"]');
  await waitDeep(page, ".settings-layer");
  await clickDeep(page, '.settings-nav [data-section="Audit Log"]');
  await waitDeep(page, ".audit-log-entry");
  await expectText(page, "kicked tomek", "the audit log words the kick from the server's history");
  await expectText(page, "pinned a message in #games-n-stuff", "the audit log words a pin");
  await expectText(page, "created the emoji :frogwave:", "the audit log words a new emoji");
  await settledMotion(page);
  await shot(page, "76-roomful-audit-log");
  await page.evaluate(() => {
    const s = deepAll(".audit-log-filter select")[1] as unknown as HTMLSelectElement | undefined;
    if (s === undefined) return;
    s.value = "message-pin";
    s.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await page.waitForFunction(() => deepAll(".audit-log-entry").length > 0 && deepAll(".audit-log-entry").every((e) => e.dataset.action === "message-pin"), { timeout: 6000 }).then(() => check("the audit log filters by action", true), () => check("the audit log filters by action", false));
  await clickDeep(page, '.settings-nav [data-section="Invites"]');
  await waitDeep(page, ".space-invite");
  await check("the server's invites list the live one with its inviter", (await page.evaluate(() => deepAll(".space-invite-by")[0]?.textContent ?? "")).includes("priya"));
  await settledMotion(page);
  await shot(page, "76a-roomful-invites");
  await clickDeep(page, ".space-invites-pause");
  await clickText(page, ".space-invites-pauses button", "For 1 hour");
  await waitDeep(page, ".space-invites-paused");
  await check("pausing invites says until when", (await deepCount(page, ".space-invites-paused")) === 1);
  await clickDeep(page, ".space-invites-pause[data-paused]");
  await page.waitForFunction(() => deepAll(".space-invites-paused").length === 0, { timeout: 6000 }).then(() => check("invites resume", true), () => check("invites resume", false));
  await clickDeep(page, ".space-invite-revoke");
  await page.waitForFunction(() => deepAll(".space-invite").length === 0, { timeout: 6000 }).then(() => check("a revoked invite leaves the list", true), () => check("a revoked invite leaves the list", false));
  await clickDeep(page, '.settings-nav [data-section="Emoji"]');
  await waitDeep(page, ".emoji-row");
  await check("the emoji page says who uploaded each", (await page.evaluate(() => deepAll(".emoji-by")[0]?.textContent ?? "")).includes("priya"));
  await settledMotion(page);
  await shot(page, "76b-roomful-emoji");
  await page.keyboard.press("Escape");
  await graphSteps(page);

  // --- Round 21, community (r21-community-*): roles, events and onboarding. Each step takes back what it made. ---
  {
    const onDevice = async (device: string) => {
      await page.click("[data-profile-button]");
      const other = await page.$(`[data-device="${device}"]`);
      if (other === null) await page.keyboard.press("Escape");
      else await other.click();
      await Bun.sleep(800);
    };
    const pond = async () => {
      await address(page, "roomful.chat");
      await page.waitForFunction(() => deepAll(".spaces-item").length > 1);
      await page.evaluate(() => { deepAll(".spaces-item").find((e) => e.getAttribute("title")?.includes("pond") === true)?.click(); });
      await waitDeep(page, ".channel");
    };
    /** Shows the channel named `name`, unless it's the one shown. */
    const channel = async (name: string) => {
      await page.evaluate((n) => { const c = deepAll(".channel").find((e) => e.querySelector(".channel-name")?.textContent === n); if (c?.getAttribute("aria-current") === null) c.click(); }, name);
      await Bun.sleep(400);
    };
    const devices = (await (await fetch(`${base}/api/devices?api=${String(UI_API.speaks)}`)).json()) as { devices: { device: string; beings: { id: string; name: string }[] }[] };
    const being = (name: string) => {
      for (const d of devices.devices) for (const b of d.beings) if (b.name.startsWith(name)) return { device: d.device, as: b.id };
      throw new Error(`no demo device holds ${name}`);
    };
    // Tomek was kicked from pond people earlier; Dae, a moderator but not an admin, is the member here.
    const [priya, dae] = [being("priya"), being("dae")];
    const q = (who: { device: string; as: string }, extra: Record<string, string> = {}) => new URLSearchParams({ device: who.device, as: who.as, api: String(UI_API.speaks), ...extra }).toString();
    const post = async (path: string, who: { device: string; as: string }, body: object) => (await (await fetch(`${base}${path}?${q(who)}`, { method: "POST", body: JSON.stringify(body) })).json()) as { ok: boolean; made?: string; link?: string; reason?: string };
    const must = async (who: { device: string; as: string }, body: object): Promise<string> => {
      const out = await post("/api/act", who, body);
      if (!out.ok) throw new Error(`acting as a demo being failed: ${out.reason ?? ""}`);
      return out.made ?? "";
    };
    const servers = (await (await fetch(`${base}/api/project?${q(priya, { fn: "held", kind: "place.server", depth: "1" })}`)).json()) as { things: { id: string; name?: string; contains?: { id: string; kind?: string; name?: string }[] }[] };
    const server = servers.things.find((s) => s.name?.includes("pond") === true);
    if (server === undefined) throw new Error("the demo has no pond server");
    const channelId = (name: string) => server.contains?.find((c) => c.name === name)?.id ?? "";
    const rolesHeld = async (who: string) => (((await (await fetch(`${base}/api/view?${q(priya, { scope: server.id, depth: "2" })}`)).json()) as { roles?: { principal: { id: string }; roles: string[] }[] }).roles ?? []).find((r) => r.principal.id === who)?.roles ?? [];

    // Roles: names in their colours, the member list by the roles shown apart, Server Settings → Roles.
    await onDevice("priya's phone");
    await pond();
    await channel("general");
    await page.waitForFunction(() => deepAll(".byline-name[data-coloured]").length > 0, { timeout: 8000 }).then(() => check("names take the colour of their highest coloured role", true), () => check("names take the colour of their highest coloured role", false));
    // Discord lists offline members under Offline whatever their roles, so Dae, the moderator, comes online first.
    await post("/api/signal", dae, { scope: dae.as, payload: { presence: "online" } });
    await page.waitForFunction(() => deepAll(".members-group .members-label").some((e) => e.textContent.startsWith("Moderators")), { timeout: 8000 }).then(() => check("the member list groups by the role shown apart", true), () => check("the member list groups by the role shown apart", false));
    await settledMotion(page);
    await page.waitForFunction(() => deepAll("article.item .byline-name[data-coloured]").length > 0, { timeout: 8000 });
    await page.evaluate(() => { deepAll("article.item .byline-name[data-coloured]").at(-1)?.closest("article")?.scrollIntoView({ block: "center" }); });
    await settledMotion(page);
    await shot(page, "r21-community-01-role-colours");
    await clickDeep(page, ".space-menu-open");
    await clickDeep(page, '[data-menu="settings"]');
    await waitDeep(page, ".settings-layer");
    await clickDeep(page, '.settings-nav [data-section="Roles"]');
    await waitDeep(page, ".roles-row");
    await check("Roles lists the server's roles", (await page.evaluate(() => deepAll(".roles-row .role-name").map((e) => e.textContent))).join(",") === "Moderators,frog spotters");
    await settledMotion(page);
    await shot(page, "r21-community-02-roles");
    await clickDeep(page, ".roles-create");
    await waitDeep(page, ".role-name-input");
    await page.evaluate(() => {
      const f = deepAll(".role-name-input")[0] as unknown as HTMLInputElement | undefined;
      if (f === undefined) return;
      f.value = "heron watchers";
      f.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await page.waitForFunction(() => deepAll(".role-edit-title")[0]?.textContent === "Edit Role — heron watchers", { timeout: 8000 }).then(() => check("a new role is renamed on its thing", true), () => check("a new role is renamed on its thing", false));
    await clickDeep(page, '.role-swatch[aria-label="#3d8fd9"]');
    await page.waitForFunction(() => deepAll('.role-swatch[aria-label="#3d8fd9"]')[0]?.getAttribute("aria-checked") === "true", { timeout: 8000 });
    await page.evaluate(() => { for (const t of deepAll(".role-toggle input")) if (!(t as unknown as HTMLInputElement).checked) t.click(); });
    await page.waitForFunction(() => deepAll(".role-toggle input").every((t) => (t as unknown as HTMLInputElement).checked), { timeout: 8000 }).then(() => check("a role is shown apart and mentionable", true), () => check("a role is shown apart and mentionable", false));
    await settledMotion(page);
    await shot(page, "r21-community-03-role-display");
    await page.evaluate(() => { deepAll(".role-tab")[1]?.click(); });
    await clickDeep(page, ".role-members-add");
    await page.evaluate(() => { for (const e of deepAll(".role-add-choice")) if (e.textContent.includes("dae") || e.textContent.includes("pondmother")) e.querySelector("input")?.click(); });
    await clickDeep(page, ".role-add-done");
    await page.waitForFunction(() => deepAll(".role-member").some((e) => e.textContent.includes("dae")), { timeout: 8000 }).then(() => check("a member given a role is listed under it", true), () => check("a member given a role is listed under it", false));
    await settledMotion(page);
    await shot(page, "r21-community-04-role-members");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => deepAll(".members-group .members-label").some((e) => e.textContent.startsWith("heron watchers")), { timeout: 8000 }).then(() => check("a role shown apart is a group of the member list", true), () => check("a role shown apart is a group of the member list", false));
    await page.evaluate(() => { deepAll(".composer .cm-content")[0]?.focus(); });
    await page.keyboard.type("@heron");
    await page.waitForFunction(() => deepAll(".cm-tooltip-autocomplete li").some((li) => li.textContent.includes("@heron watchers")), { timeout: 8000 }).then(() => check("a mentionable role is suggested by its name", true), () => check("a mentionable role is suggested by its name", false));
    await settledMotion(page);
    await shot(page, "r21-community-05-role-hoisted-mention");
    await page.keyboard.press("Escape");
    for (let i = 0; i < 6; i++) await page.keyboard.press("Backspace");
    await clickDeep(page, ".space-menu-open");
    await clickDeep(page, '[data-menu="settings"]');
    await waitDeep(page, ".settings-layer");
    await clickDeep(page, '.settings-nav [data-section="Roles"]');
    await page.waitForFunction(() => deepAll(".roles-row .role-name").some((e) => e.textContent === "heron watchers"), { timeout: 8000 });
    await page.evaluate(() => { deepAll(".roles-row").find((r) => r.textContent.includes("heron watchers"))?.querySelector<HTMLElement>(".roles-edit")?.click(); });
    await clickDeep(page, ".role-delete");
    await page.waitForFunction(() => deepAll(".roles-row").length === 2, { timeout: 8000 }).then(() => check("a deleted role leaves the list", true), () => check("a deleted role leaves the list", false));
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !deepAll(".members-group .members-label").some((e) => e.textContent.startsWith("heron watchers")), { timeout: 8000 }).then(() => check("a deleted role is taken from its members", true), () => check("a deleted role is taken from its members", false));

    // Events: an event's own page with who's interested, one that repeats, shared into a channel, then cancelled.
    await clickDeep(page, ".events-open");
    await waitDeep(page, ".event-card .event-name-open");
    await page.evaluate(() => { deepAll(".event-card .event-name-open").find((e) => e.textContent.includes("reservoir"))?.click(); });
    await waitDeep(page, ".event-page .event-info");
    await settledMotion(page);
    await shot(page, "r21-community-06-event-page");
    await clickDeep(page, '.event-page .event-tab[data-answer="1"]');
    await page.waitForFunction(() => deepAll(".event-page .event-who-person").length === 2, { timeout: 8000 }).then(() => check("an event's page lists who's interested", true), () => check("an event's page lists who's interested", false));
    await shot(page, "r21-community-07-event-interested");
    await page.keyboard.press("Escape");
    await Bun.sleep(300);
    await clickDeep(page, ".events-create");
    await clickDeep(page, ".event-make .event-field input");
    await page.keyboard.type("the reeds");
    await clickDeep(page, ".event-make-next");
    await clickDeep(page, ".event-name-input");
    await page.keyboard.type("heron watch 🪶");
    await page.evaluate(() => {
      const s = deepAll(".event-repeat")[0] as unknown as HTMLSelectElement | undefined;
      if (s === undefined) return;
      s.value = "weekly";
      s.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await clickDeep(page, ".event-make-next");
    await waitDeep(page, ".event-make .event-repeats");
    await check("the preview says how it repeats", (await page.evaluate(() => deepAll(".event-make .event-repeats")[0]?.textContent ?? "")).startsWith("Weekly on"));
    await shot(page, "r21-community-08-event-repeats");
    await clickDeep(page, ".event-make-create");
    await page.waitForFunction(() => deepAll(".event-card").some((c) => c.textContent.includes("heron watch")), { timeout: 8000 });
    await page.evaluate(() => { deepAll(".event-card").find((c) => c.textContent.includes("heron watch"))?.querySelector<HTMLElement>(".event-share-open")?.click(); });
    await page.evaluate(() => { deepAll(".event-share-to").find((b) => b.textContent.includes("music"))?.click(); });
    await page.waitForFunction(() => deepAll(".event-copied").some((e) => e.textContent.includes("music")), { timeout: 8000 }).then(() => check("an event is shared into a channel", true), () => check("an event is shared into a channel", false));
    await page.keyboard.press("Escape");
    await channel("🎶-music");
    await page.waitForFunction(() => deepAll(".event-shared .event-name").some((e) => e.textContent.includes("heron watch")), { timeout: 8000 }).then(() => check("a shared event is drawn in the channel as its card", true), () => check("a shared event is drawn in the channel as its card", false));
    await page.evaluate(() => { deepAll(".event-shared").find((e) => e.textContent.includes("heron watch"))?.scrollIntoView({ block: "center" }); });
    await settledMotion(page);
    await shot(page, "r21-community-09-event-shared");
    await page.evaluate(() => { deepAll(".event-shared .event-name-open").find((e) => e.textContent.includes("heron watch"))?.click(); });
    await clickDeep(page, ".event-page .event-cancel");
    await page.waitForFunction(() => deepAll(".event-shared .closed").some((e) => e.textContent === "This event was cancelled."), { timeout: 8000 }).then(() => check("a cancelled event says so where it was shared", true), () => check("a cancelled event says so where it was shared", false));
    await page.waitForFunction(() => deepAll(".events-count")[0]?.textContent === "1 Event", { timeout: 8000 }).then(() => check("a cancelled event leaves the count", true), () => check("a cancelled event leaves the count", false));

    // A community's events, as a card in its side column.
    await address(page, "threadhouse.forum");
    await waitDeep(page, ".events-card");
    await clickDeep(page, ".events-card .events-create");
    await clickDeep(page, ".event-make .event-field input");
    await page.keyboard.type("the big pond");
    await clickDeep(page, ".event-make-next");
    await clickDeep(page, ".event-name-input");
    await page.keyboard.type("frog census");
    await clickDeep(page, ".event-make-next");
    await clickDeep(page, ".event-make-create");
    await page.waitForFunction(() => deepAll(".events-upcoming-name").some((e) => e.textContent === "frog census"), { timeout: 8000 }).then(() => check("a community's card lists its coming events", true), () => check("a community's card lists its coming events", false));
    await settledMotion(page);
    await shot(page, "r21-community-10-community-events");
    await page.evaluate(() => { deepAll(".events-upcoming-open").find((e) => e.textContent.includes("frog census"))?.click(); });
    await clickDeep(page, ".event-page .event-cancel");
    await page.waitForFunction(() => !deepAll(".events-upcoming-name").some((e) => e.textContent === "frog census"), { timeout: 8000 }).then(() => check("a cancelled event leaves the community's card", true), () => check("a cancelled event leaves the community's card", false));

    // Onboarding: a program Priya invites gives roles from answers; Dae meets the questions and the rules.
    const invite = await post("/api/invite", priya, { scope: server.id, roles: ["read", "admin"], lasts: 60_000 });
    if (!invite.ok || invite.link === undefined) throw new Error(`the onboarding program's invite: ${invite.reason ?? ""}`);
    const program = await startOnboarder({ base, invite: invite.link, refused: (where, reason) => { problems.push(`onboarding program refused in ${where}: ${reason}`); } });
    const newts = await must(priya, { do: "make", kind: "role", in: server.id, props: { name: "newt fans", role: "rnewt0c4f2a", colour: "#3fbf5f", position: 0, hoist: false, mentionable: true }, relations: [], readers: [`read@${server.id}`], writers: [`admin@${server.id}`], admins: [], until: null });
    const onboarding = await must(priya, {
      do: "make",
      kind: "onboarding",
      in: server.id,
      props: {
        enabled: true,
        welcome: "a server for pond people and the frogs they know",
        rules: ["be nice or be a frog", "no frog slander", "photos of pets go in #pets"],
        defaults: [channelId("general"), channelId("announcements"), channelId("pond-log")],
        prompts: [
          { id: "why", title: "What brings you to the pond?", single: false, required: true, options: [
            { id: "newts", title: "Newts", description: "the small ones by the reeds", emoji: "🦎", channels: [channelId("pets")], roles: ["rnewt0c4f2a"] },
            { id: "games", title: "Rematches", description: "noughts and crosses, mostly", emoji: "🎲", channels: [channelId("games-n-stuff")], roles: [] },
            { id: "music", title: "Music", description: "the roadtrip playlist", emoji: "🎶", channels: [channelId("🎶-music")], roles: [] },
          ] },
        ],
      },
      relations: [],
      readers: [`read@${server.id}`],
      writers: [`admin@${server.id}`],
      admins: [],
      until: null,
    });
    await onDevice("dae's tablet");
    await pond();
    await waitDeep(page, ".onboarding-flow .onboarding-option");
    await settledMotion(page);
    await shot(page, "r21-community-11-onboarding-question");
    await clickDeep(page, '.onboarding-option[data-option="newts"]');
    await clickDeep(page, '.onboarding-option[data-option="music"]');
    await clickDeep(page, ".onboarding-next");
    await waitDeep(page, ".onboarding-rules-list");
    await shot(page, "r21-community-12-onboarding-rules");
    await clickDeep(page, ".onboarding-agree input");
    await clickDeep(page, ".onboarding-next");
    await page.waitForFunction(() => deepAll(".onboarding-flow").length === 0, { timeout: 8000 }).then(() => check("finishing onboarding opens the server", true), () => check("finishing onboarding opens the server", false));
    await page.waitForFunction(() => { const names = deepAll(".channel .channel-name").map((e) => e.textContent); return names.includes("pets") && names.includes("🎶-music") && !names.includes("games-n-stuff"); }, { timeout: 8000 }).then(() => check("the channels a newcomer sees follow their own answers", true), () => check("the channels a newcomer sees follow their own answers", false));
    const granted = Date.now() + 8000;
    while (!(await rolesHeld(dae.as)).includes("rnewt0c4f2a") && Date.now() < granted) await Bun.sleep(200);
    await check("the program gives the role an answer names", (await rolesHeld(dae.as)).includes("rnewt0c4f2a"));
    await settledMotion(page);
    await shot(page, "r21-community-13-onboarding-done");
    await clickDeep(page, ".onboarding-open");
    await waitDeep(page, '.onboarding-option[data-option="newts"][aria-pressed="true"]');
    await shot(page, "r21-community-14-channels-and-roles");
    await page.keyboard.press("Escape");
    // Taken back: the onboarding and the role hidden, the role and the program's grants revoked.
    await must(priya, { do: "relate", scope: server.id, rel: "hides", to: onboarding });
    await must(priya, { do: "revoke", scope: server.id, principal: dae.as, role: "rnewt0c4f2a", deny: false });
    await must(priya, { do: "relate", scope: server.id, rel: "hides", to: newts });
    program.stop();
    for (const role of ["admin", "read"]) await must(priya, { do: "revoke", scope: server.id, principal: program.being, role, deny: false });
    await page.waitForFunction(() => deepAll(".channel .channel-name").some((e) => e.textContent === "games-n-stuff"), { timeout: 8000 }).then(() => check("without the onboarding every channel is listed again", true), () => check("without the onboarding every channel is listed again", false));
    await onDevice("priya's phone");
  }

  // --- Accessibility (r21-a11y): every site by keyboard alone, landmarks and names as a screen reader gets them, what arrives said. ---
  {
    await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
    const active = () => page.evaluate(() => {
      let at = document.activeElement;
      while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
      return at instanceof HTMLElement ? { cls: at.className, region: at.dataset.region ?? null, role: at.getAttribute("role"), text: at.textContent.trim().slice(0, 60), inSpace: at.getRootNode() instanceof ShadowRoot } : null;
    });
    const focusDeep = (sel: string) => page.evaluate((x) => { const el = deepAll(x).find((e) => e.getClientRects().length > 0); el?.focus(); return el !== undefined; }, sel);
    const sites = [
      { host: "quipline.social", name: "quipline", ready: ".item", skip: "Skip to main content" },
      { host: "roomful.chat", name: "roomful", ready: ".channel", skip: "Skip to content" },
      { host: "threadhouse.forum", name: "threadhouse", ready: ".item", skip: "Skip to main content" },
      { host: "photoloop.pics", name: "photoloop", ready: ".item", skip: null },
      { host: "jotter.notes", name: "jotter", ready: ".tree-link", skip: null },
    ];
    for (const [i, site] of sites.entries()) {
      await address(page, site.host);
      await waitDeep(page, site.ready);
      await settledMotion(page);
      await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); });
      const reached = await tabThrough(page, `${site.name} by Tab`, 40);
      const first = reached.find((r) => r.inSpace);
      if (site.skip !== null) {
        await check(`${site.name}: the first thing Tab reaches in the page is its skip link (${first?.name ?? "nothing"})`, first?.name === "button.skip-link");
        await focusDeep(".skip-link");
        await check(`${site.name}: the skip link shows once it has focus`, await page.evaluate(() => (deepAll(".skip-link")[0]?.getBoundingClientRect().width ?? 0) > 20));
        if (i === 0) await shot(page, "r21-a11y-01-quipline-skip-link");
        await page.keyboard.press("Enter");
        await Bun.sleep(200);
        await check(`${site.name}: the skip link moves focus to the main region`, (await active())?.region === "main");
      } else await check(`${site.name}: Tab reaches the page`, first !== undefined);
      await shot(page, `r21-a11y-1${String(i)}-${site.name}-focus`);
      const cdp = await page.createCDPSession();
      const { nodes } = (await cdp.send("Accessibility.getFullAXTree")) as { nodes: { role?: { value?: string }; name?: { value?: string }; ignored?: boolean }[] };
      await cdp.detach();
      const roles = nodes.filter((nd) => nd.ignored !== true).map((nd) => ({ role: nd.role?.value ?? "", name: nd.name?.value ?? "" }));
      await check(`${site.name}: the accessibility tree has one main landmark`, roles.filter((r) => r.role === "main").length === 1);
      const navs = roles.filter((r) => r.role === "navigation");
      await check(`${site.name}: every navigation landmark has a name (${navs.map((r) => r.name).join(", ")})`, navs.length > 0 && navs.every((r) => r.name !== ""));
      await check(`${site.name}: buttons and links all have names`, roles.filter((r) => ["button", "link"].includes(r.role) && r.name.trim() === "").length === 0);
    }

    // The browser's tabs, as a tab list: arrows move and select, Delete closes.
    await page.keyboard.down(mod);
    await page.keyboard.press("t");
    await page.keyboard.up(mod);
    await Bun.sleep(600);
    await page.keyboard.press("Escape");
    const tabs = await tabCount(page);
    await page.focus(".btab[aria-selected=true]");
    await page.keyboard.press("ArrowLeft");
    await Bun.sleep(300);
    const moved = await page.evaluate(() => [...document.querySelectorAll(".btab")].findIndex((t) => t.getAttribute("aria-selected") === "true" && t === document.activeElement));
    await check(`the browser's tabs: ArrowLeft selects the tab before and focuses it (${String(moved)} of ${String(tabs)})`, moved === tabs - 2);
    await page.keyboard.press("ArrowRight");
    await Bun.sleep(300);
    await page.keyboard.press("Delete");
    await Bun.sleep(600);
    await check("the browser's tabs: Delete closes the focused tab", (await tabCount(page)) === tabs - 1);

    // Roomful's server menu by keyboard: Enter opens it on its first item, arrows move, Escape closes it and gives focus back.
    await address(page, "roomful.chat");
    await page.waitForFunction(() => deepAll(".spaces-item").length > 1);
    await page.evaluate(() => { deepAll(".spaces-item").find((e) => e.getAttribute("title")?.includes("pond") === true)?.click(); });
    await waitDeep(page, ".space-menu-open");
    await focusDeep(".space-menu-open");
    await page.keyboard.press("Enter");
    await Bun.sleep(300);
    const firstItem = await active();
    await check(`the server menu opens on its first item (${firstItem?.text ?? ""})`, firstItem?.role === "menuitem");
    await page.keyboard.press("ArrowDown");
    await Bun.sleep(100);
    const second = await active();
    await check("ArrowDown moves to the next item", second?.role === "menuitem" && second.text !== firstItem?.text);
    await shot(page, "r21-a11y-02-roomful-menu-keyboard");
    await page.keyboard.press("End");
    await page.keyboard.press("Home");
    await check("Home goes back to the first item", (await active())?.text === firstItem?.text);
    await page.keyboard.press("Escape");
    await Bun.sleep(300);
    await check("Escape closes the server menu and gives focus back to its button", (await deepCount(page, ".space-menu-list")) === 0 && (await active())?.cls.includes("space-menu-open") === true);

    // A person's card from a byline, by keyboard; Escape closes it and focus goes back.
    await waitDeep(page, ".byline-name");
    await focusDeep(".byline-name");
    await page.keyboard.press("Enter");
    await waitDeep(page, ".person-card");
    await page.keyboard.press("Escape");
    await Bun.sleep(300);
    await check("Escape closes a person's card and gives focus back to the name", (await deepCount(page, ".person-card")) === 0 && (await active())?.cls.includes("byline-name") === true);

    // The reaction picker by keyboard: Enter opens it, Tab reaches the reactions, arrows move among them, Escape closes it.
    await page.evaluate(() => { const el = deepAll("article.item").at(-1); el?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })); });
    const opener = await page.evaluate(() => { const b = deepAll(".reaction-open, .item-tools [aria-haspopup=dialog]").find((e) => e.getClientRects().length > 0); b?.focus(); return b !== undefined; });
    if (opener) {
      await page.keyboard.press("Enter");
      await waitDeep(page, ".reaction-picker-search");
      await Bun.sleep(200);
      await check("the reaction picker opens on its search", (await active())?.cls.includes("reaction-picker-search") === true);
      await page.keyboard.press("Tab");
      const option = await active();
      await page.keyboard.press("ArrowRight");
      const next = await active();
      await check(`the reaction picker: Tab reaches its reactions and arrows move among them (${option?.text ?? ""} → ${next?.text ?? ""})`, option?.role === "option" && next?.role === "option" && next.text !== option.text);
      await shot(page, "r21-a11y-03-reaction-picker-keyboard");
      await page.keyboard.press("Escape");
      await Bun.sleep(300);
      await check("Escape closes the reaction picker", !(await page.evaluate(() => deepAll(".reaction-picker").some((e) => e.matches(":popover-open")))));
    } else await check("a message offers a way to react by keyboard", false);

    // What arrives is said: another being's message in the open channel, through the same API any program uses.
    const devices = (await (await fetch(`${base}/api/devices?api=${String(UI_API.speaks)}`)).json()) as { devices: { device: string; beings: { id: string; name: string }[] }[] };
    const dae = devices.devices.flatMap((d) => d.beings.filter((b) => b.name.startsWith("dae")).map((b) => ({ device: d.device, as: b.id })))[0];
    const channel = await page.evaluate(() => /\/channels\/[^/]+\/([^/?#]+)/.exec(deepAll(".channel[aria-current]")[0]?.getAttribute("href") ?? "")?.[1]);
    if (dae !== undefined && channel !== undefined) {
      const words = "a heron by the far bank, said aloud";
      const q = new URLSearchParams({ device: dae.device, as: dae.as, api: String(UI_API.speaks) }).toString();
      await fetch(`${base}/api/act?${q}`, { method: "POST", body: JSON.stringify({ do: "make", kind: "message", in: channel, props: { text: words }, relations: [], readers: [`read@${channel}`], writers: [], admins: [], until: null }) });
      await page.waitForFunction((w) => document.querySelector("[data-live=polite]")?.textContent.includes(w) === true, { timeout: 8000 }, words).then(
        () => check("a message from someone else is said as it arrives, with who wrote it", true),
        () => check("a message from someone else is said as it arrives, with who wrote it", false),
      );
    } else await check(`the open channel and dae are found (${channel ?? "no channel"})`, false);
    await check("who's typing is a live region", (await page.evaluate(() => deepAll(".typing").every((e) => e.getAttribute("aria-live") === "polite"))) && (await deepCount(page, ".typing")) > 0);
    await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "no-preference" }]);
  }

  // --- Media (r21-media-*): voice messages, video and albums, each a floor module lent to `attachments` and the composer. ---
  await media(page);
  await browser.close();
}


/**
 * Round 21's social graph (r21-graph-*): following as one floor capability on Photoloop and Quipline.
 * Every step that follows someone or changes a setting undoes it before the next.
 */
async function graphSteps(page: Page): Promise<void> {
  /** Looks through `device`, wherever the steps before left the page. */
  const toDevice = async (device: string) => {
    await page.click("[data-profile-button]");
    const there = await page.$(`[data-device="${device}"]`);
    if (there === null) {
      await page.keyboard.press("Escape");
      await Bun.sleep(200);
    } else {
      await there.click();
      await Bun.sleep(800);
    }
  };
  const answerYes = async () => {
    await waitDeep(page, ".confirm .confirm-yes");
    await clickDeep(page, ".confirm .confirm-yes");
  };
  /** Clicks `sel` once it's drawn: a list can be drawn again by an answer arriving between finding it and clicking. */
  const clickDrawn = async (sel: string) => {
    await page.waitForFunction((s) => deepAll(s).some((e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden"), { timeout: 8000, polling: 100 }, sel);
    await clickDeep(page, sel);
  };
  const waited = (what: string, fn: () => boolean) => page.waitForFunction(fn, { timeout: 8000 }).then(() => check(what, true), () => check(what, false));
  /** The demo's beings and their places, and an act as one of them through the same API any program uses, for undoing what a step's other side did. */
  const devices = (await (await fetch(`${base}/api/devices?api=${String(UI_API.speaks)}`)).json()) as { devices: { device: string; beings: { id: string; name: string }[] }[] };
  const who = (name: string) => {
    for (const d of devices.devices) for (const b of d.beings) if (b.name.startsWith(name)) return { device: d.device, as: b.id };
    throw new Error(`no demo device holds ${name}`);
  };
  const q = (w: { device: string; as: string }, extra: Record<string, string> = {}) => new URLSearchParams({ device: w.device, as: w.as, api: String(UI_API.speaks), ...extra }).toString();
  const act = async (w: { device: string; as: string }, body: object) => (await (await fetch(`${base}/api/act?${q(w)}`, { method: "POST", body: JSON.stringify(body) })).json()) as { ok: boolean; reason?: string };
  const placesOf = async (w: { device: string; as: string }, of: { device: string; as: string }) => ((await (await fetch(`${base}/api/view?${q(w, { scope: of.as, depth: "0" })}`)).json()) as { props?: Record<string, unknown> }).props ?? {};
  const [wren, tomek] = [who("wren"), who("tomek")];

  // Photoloop, as wren: dae and tomek followed her and she follows neither, so their rows say Follow Back.
  await toDevice("priya's phone");
  await asPersona(page, "wren 🕯️");
  await address(page, "photoloop.pics");
  await waitDeep(page, '.site-nav-item[data-page="notifications"]');
  await clickDeep(page, '.site-nav-item[data-page="notifications"]');
  await waitDeep(page, '.space-notices[data-shown="true"] .notification-follow .following-button');
  await check("Photoloop's notifications say who started following, each with Follow Back", (await page.evaluate(() => deepAll('.space-notices [data-cause="rel/follows"]').filter((r) => r.textContent.includes("started following you.") && r.textContent.includes("Follow Back")).length)) === 2);
  await shot(page, "r21-graph-01-photoloop-follow-back");
  // Dae's account is public: Follow Back follows at once.
  await page.evaluate(() => { deepAll('.space-notices [data-cause="rel/follows"]').find((r) => r.textContent.includes("dae"))?.querySelector<HTMLElement>(".following-button")?.click(); });
  await waited("Follow Back on a public account follows at once: the row says Following", () => deepAll('.space-notices [data-cause="rel/follows"]').some((r) => r.textContent.includes("dae") && r.querySelector('.following-button[data-state="following"]') !== null));
  // Tomek's is private: it's a request until he approves it.
  await page.evaluate(() => { deepAll('.space-notices [data-cause="rel/follows"]').find((r) => r.textContent.includes("tomek"))?.querySelector<HTMLElement>(".following-button")?.click(); });
  await waited("Follow Back on a private account asks: the row says Requested", () => deepAll('.space-notices [data-cause="rel/follows"]').some((r) => r.textContent.includes("tomek") && r.querySelector('.following-button[data-state="requested"]') !== null));
  await shot(page, "r21-graph-02-photoloop-followed-back-and-requested");
  await clickDeep(page, '.site-nav-item[data-page="notifications"]');
  await waited("Photoloop's home feed is from whom the viewer follows: dae's photos, not tomek's yet", () => deepAll("article.item").some((a) => a.textContent.includes("heron study")) && !deepAll("article.item").some((a) => a.textContent.includes("pond, 6am")));
  await check("Suggested for you offers whom she doesn't follow yet", (await deepCount(page, ".who-to-follow .following-button")) > 0);
  await shot(page, "r21-graph-03-photoloop-home-from-follows");

  // Tomek sees her request at the top of his notifications, and confirms it.
  await toDevice("tomek's laptop");
  await address(page, "photoloop.pics");
  await waitDeep(page, '.site-nav-item[data-page="notifications"]');
  await clickDeep(page, '.site-nav-item[data-page="notifications"]');
  await waitDeep(page, ".space-notices .follow-requests-open");
  await check("a private account's requests are a line above the notices, not a follow row", (await page.evaluate(() => deepAll(".space-notices .follow-requests-who")[0]?.textContent ?? "")).includes("wren") && !(await page.evaluate(() => deepAll('.space-notices [data-cause="rel/follows"]').some((r) => r.textContent.includes("wren")))));
  await clickDrawn(".space-notices .follow-requests-open");
  await waitDeep(page, ".space-notices .follow-request-confirm");
  await shot(page, "r21-graph-04-photoloop-follow-requests");
  await clickDrawn(".space-notices .follow-request-confirm");
  await waited("Confirm approves: the request leaves the list", () => deepAll(".space-notices .follow-request").length === 0);
  await clickDeep(page, '.site-nav-item[data-page="notifications"]');

  // Wren, approved, follows tomek: his photos are in her feed, and his profile says Following.
  await toDevice("priya's phone");
  await asPersona(page, "wren 🕯️");
  await address(page, "photoloop.pics");
  await waited("approved, tomek's photos are in her feed", () => deepAll("article.item").some((a) => a.textContent.includes("pond, 6am")));
  await page.evaluate(() => { deepAll(".byline-name").find((e) => e.textContent.includes("tomek"))?.click(); });
  await waitDeep(page, '.profile-head .following-button[data-state="following"]');
  await check("his profile counts followers and following, Instagram's way round", (await page.evaluate(() => deepAll(".profile-count").map((c) => c.dataset.count))).join() === "followers,following");
  await shot(page, "r21-graph-05-photoloop-profile-following");
  // Undo: unfollow both from their profiles (asked first), and tomek takes back the read his Confirm granted.
  await clickDrawn('.profile-head .following-button[data-state="following"]');
  await answerYes();
  await waited("Unfollow, asked first, takes the follow back; he still follows her, so it says Follow Back", () => deepAll('.profile-head .following-button[data-state="back"]').length > 0);
  const tomeks = await placesOf(tomek, tomek);
  for (const p of ["gallery", "stories"]) {
    const scope = tomeks[p];
    if (typeof scope === "string") await check(`tomek's ${p} is taken back from wren`, (await act(tomek, { do: "revoke", scope, principal: wren.as, role: "read", deny: false })).ok);
  }
  await page.evaluate(() => { deepAll(".site-nav-item").find((a) => a.dataset.page === "home")?.click(); });
  await page.waitForFunction(() => deepAll(".byline-name").some((e) => e.textContent.includes("dae")), { timeout: 8000 });
  await page.evaluate(() => { deepAll(".byline-name").find((e) => e.textContent.includes("dae"))?.click(); });
  await waitDeep(page, '.profile-head .following-button[data-state="following"]');
  await clickDrawn('.profile-head .following-button[data-state="following"]');
  await answerYes();
  await waited("and dae's, back to Follow Back", () => deepAll('.profile-head .following-button[data-state="back"]').length > 0);
  await asPersona(page, "priya ✿");

  // Quipline, as Gloria, who follows no one yet: Follow on wren's public profile makes her follows, and Following says Unfollow under the pointer.
  await toDevice("Gloria's computer");
  await address(page, "quipline.social");
  await waitDeep(page, ".who-to-follow .following-button");
  await page.evaluate(() => { deepAll(".who-to-follow-who").find((a) => a.textContent.includes("wren"))?.click(); });
  await waitDeep(page, '.profile-head .following-button[data-state="follow"]');
  const followersOf = () => page.evaluate(() => Number(deepAll('.profile-count[data-count="followers"] b')[0]?.textContent ?? "NaN"));
  const before = await followersOf();
  await clickDrawn('.profile-head .following-button[data-state="follow"]');
  await waitDeep(page, '.profile-head .following-button[data-state="following"]');
  const box = await page.evaluate(() => { const r = deepAll(".profile-head .following-button")[0]?.getBoundingClientRect(); return r === undefined ? null : { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  if (box !== null) await page.mouse.move(box.x, box.y);
  await Bun.sleep(300);
  await check("X's Following says Unfollow under the pointer", await page.evaluate(() => { const u = deepAll(".profile-head .following-unfollow")[0]; return u !== undefined && getComputedStyle(u).display !== "none"; }));
  await check("and her followers count went up by one", (await followersOf()) === before + 1);
  await shot(page, "r21-graph-06-quipline-following-unfollow");
  await clickDrawn('.profile-head .following-button[data-state="following"]');
  await answerYes();
  await waited("unfollowing on Quipline asks first, then says Follow", () => deepAll('.profile-head .following-button[data-state="follow"]').length > 0);
  await page.mouse.move(5, 5);
  // Quipline's Lists, as priya: More opens a menu with Lists and Settings and privacy.
  await toDevice("priya's phone");
  await asPersona(page, "priya ✿");
  await address(page, "quipline.social");
  await clickDrawn('.site-nav-item[data-page="more"]');
  await waitDeep(page, '.site-nav-more-item[data-page="lists"]');
  await check("More opens a menu of Lists and Settings and privacy", (await page.evaluate(() => deepAll(".site-nav-more-item").map((a) => a.textContent.trim()))).join("|") === "Lists|Settings and privacy");
  await shot(page, "r21-graph-07-quipline-more-menu");
  await clickDeep(page, '.site-nav-more-item[data-page="lists"]');
  await waitDeep(page, ".lists-item .lists-link");
  await check("Your Lists has her list, with its members counted", (await page.evaluate(() => deepAll(".lists-item")[0]?.textContent ?? "")).includes("pond people") && (await page.evaluate(() => deepAll(".lists-item")[0]?.textContent ?? "")).includes("2 Members"));
  await shot(page, "r21-graph-08-quipline-lists");
  await clickDeep(page, ".lists-new");
  await waitDeep(page, ".lists-make-form input");
  await shot(page, "r21-graph-09-quipline-list-create");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => deepAll(".lists-make-form").length === 0, { timeout: 6000 });
  await clickDeep(page, ".lists-item .lists-link");
  await waitDeep(page, ".list-header");
  await waited("a list's timeline is its members' posts, not hers", () => deepAll("article.item").some((a) => a.textContent.includes("ELEVEN frogs")) && !deepAll("article.item").some((a) => a.textContent.includes("deleted my last social media app")));
  await shot(page, "r21-graph-10-quipline-list-timeline");
  const listUrl = await activeUrl(page);
  // Adding wren from the menu on her profile puts her posts in the list; taking her off undoes it.
  await address(page, "quipline.social");
  await page.waitForFunction(() => deepAll(".who-to-follow-who").some((e) => e.textContent.includes("wren")), { timeout: 8000 });
  await page.evaluate(() => { deepAll(".who-to-follow-who").find((e) => e.textContent.includes("wren"))?.click(); });
  await waitDeep(page, ".space-header > .person-actions .person-actions-open");
  await clickDeep(page, ".space-header > .person-actions .person-actions-open");
  await clickText(page, ".person-actions-menu .person-action", "from Lists");
  await waitDeep(page, ".lists-dialog .lists-pick input");
  await clickDeep(page, ".lists-dialog .lists-pick input");
  await waited("checking a list adds her to it", () => (deepAll(".lists-dialog .lists-count")[0]?.textContent ?? "").includes("3 Members"));
  await shot(page, "r21-graph-11-quipline-add-to-list");
  await clickDeep(page, ".lists-dialog-done");
  await address(page, listUrl.replace(/^https:\/\//, ""));
  await waited("and her posts are in the list's timeline", () => deepAll("article.item").some((a) => a.textContent.includes("lamp went out")));
  await page.evaluate(() => { deepAll(".byline-name").find((e) => e.textContent.includes("wren"))?.click(); });
  await waitDeep(page, ".space-header > .person-actions .person-actions-open");
  await clickDeep(page, ".space-header > .person-actions .person-actions-open");
  await clickText(page, ".person-actions-menu .person-action", "from Lists");
  await waitDeep(page, ".lists-dialog .lists-pick input");
  await clickDeep(page, ".lists-dialog .lists-pick input");
  await waited("unchecking takes her off again", () => (deepAll(".lists-dialog .lists-count")[0]?.textContent ?? "").includes("2 Members"));
  await clickDeep(page, ".lists-dialog-done");

  // Settings and privacy, as wren, whose posts anyone may read: Protect your posts, and back.
  await asPersona(page, "wren 🕯️");
  await address(page, "quipline.social/settings");
  await waitDeep(page, ".following-privacy-switch");
  await check("her account starts public", !(await page.evaluate(() => (deepAll(".following-privacy-switch")[0] as HTMLInputElement | undefined)?.checked ?? true)));
  await clickDeep(page, ".following-privacy-switch");
  await waited("Protect your posts takes anyone's read away, keeping her followers'", () => (deepAll(".following-privacy-switch")[0] as HTMLInputElement | undefined)?.checked === true);
  await shot(page, "r21-graph-12-quipline-protect-posts");
  await clickDeep(page, ".following-privacy-switch");
  await waited("and unprotecting makes them public again", () => (deepAll(".following-privacy-switch")[0] as HTMLInputElement | undefined)?.checked === false);
  await asPersona(page, "priya ✿");

  // Gloria asks to follow tomek, whose posts only those he chose may read: Pending, a request in his settings, and taken back.
  await toDevice("Gloria's computer");
  await address(page, "quipline.social");
  await page.evaluate(() => { deepAll(".who-to-follow-who").find((a) => a.textContent.includes("tomek"))?.click(); });
  await waitDeep(page, '.profile-head .following-button[data-state="follow"]');
  await clickDrawn('.profile-head .following-button[data-state="follow"]');
  await waitDeep(page, '.profile-head .following-button[data-state="requested"]');
  await check("a protected account's follow says Pending", (await page.evaluate(() => deepAll(".profile-head .following-button")[0]?.textContent ?? "")) === "Pending");
  await shot(page, "r21-graph-13-quipline-pending");
  await toDevice("tomek's laptop");
  await address(page, "quipline.social/settings");
  await waitDeep(page, ".follow-requests-open");
  await clickDrawn(".follow-requests-open");
  await waitDeep(page, '.follow-request[data-who] .follow-request-confirm');
  await check("his settings list Gloria's request with Accept and Decline", (await page.evaluate(() => deepAll(".follow-request")[0]?.textContent ?? "")).includes("Gloria") && (await page.evaluate(() => deepAll(".follow-request-confirm")[0]?.textContent)) === "Accept");
  await shot(page, "r21-graph-14-quipline-follower-requests");
  await toDevice("Gloria's computer");
  await waitDeep(page, '.profile-head .following-button[data-state="requested"]');
  await clickDrawn('.profile-head .following-button[data-state="requested"]');
  await answerYes();
  await waited("taking the request back says Follow again", () => deepAll('.profile-head .following-button[data-state="follow"]').length > 0);

  // Photoloop's settings, as tomek: his account is private; likes from those he follows only, then from everyone again.
  await toDevice("tomek's laptop");
  await address(page, "photoloop.pics");
  await clickDrawn('.site-nav-item[data-page="more"]');
  await waitDeep(page, '.site-nav-more-item[data-page="settings"]');
  await clickDeep(page, '.site-nav-more-item[data-page="settings"]');
  await waitDeep(page, '.notify-from-row[data-cause="born/message/mark/like"] input[value="follows"]');
  await check("Account privacy shows his account is private", await page.evaluate(() => (deepAll(".following-privacy-switch")[0] as HTMLInputElement | undefined)?.checked === true));
  await clickDeep(page, '.notify-from-row[data-cause="born/message/mark/like"] input[value="follows"]');
  await waited("Likes: From profiles I follow is kept", () => (deepAll('.notify-from-row[data-cause="born/message/mark/like"] input[value="follows"]')[0] as HTMLInputElement | undefined)?.checked === true);
  await shot(page, "r21-graph-15-photoloop-settings");
  await clickDeep(page, '.notify-from-row[data-cause="born/message/mark/like"] input[value="everyone"]');
  await waited("and back to From everyone", () => (deepAll('.notify-from-row[data-cause="born/message/mark/like"] input[value="everyone"]')[0] as HTMLInputElement | undefined)?.checked === true);
  // Roomful's friends, as priya, where no conversation is open: tomek is a friend, dae's request waits.
  await toDevice("priya's phone");
  await asPersona(page, "priya ✿");
  await address(page, "roomful.chat/channels/@me");
  await waitDeep(page, ".friends .friend");
  await check("All lists her friends: tomek, both relating to each other", (await page.evaluate(() => deepAll(".friends .friend").map((f) => f.textContent))).some((t) => t.includes("tomek")));
  await shot(page, "r21-graph-16-roomful-friends");
  await clickText(page, ".friends-tab", "Pending");
  await waitDeep(page, ".friend .friend-accept");
  await check("Pending has dae's incoming request", (await page.evaluate(() => deepAll(".friend")[0]?.textContent ?? "")).includes("Incoming Friend Request"));
  await shot(page, "r21-graph-17-roomful-friend-requests");
  await clickDrawn(".friend .friend-accept");
  await clickText(page, ".friends-tab", "All");
  await waited("accepting relates back: dae is a friend", () => deepAll(".friends .friend").some((f) => f.textContent.includes("dae")));
  // Undo: remove dae again, which ignores her half; then take her off priya's ignored list, as before.
  await page.evaluate(() => { deepAll(".friends .friend").find((f) => f.textContent.includes("dae"))?.querySelector<HTMLElement>(".friend-remove")?.click(); });
  await waited("removing takes priya's half back", () => !deepAll(".friends .friend").some((f) => f.textContent.includes("dae")));
  {
    const priya = who("priya");
    const me = (await (await fetch(`${base}/api/view?${q(priya, { scope: priya.as, depth: "0" })}`)).json()) as { props?: Record<string, unknown> };
    const prefs = me.props?.prefs;
    if (typeof prefs === "string") {
      const p = (await (await fetch(`${base}/api/view?${q(priya, { scope: prefs, depth: "0" })}`)).json()) as { props?: { settings?: Record<string, unknown> } };
      const settings = { ...(p.props?.settings ?? {}) };
      delete settings["friends.declined"];
      await check("her ignored list is put back as it was", (await act(priya, { do: "set", scope: prefs, prop: "settings", value: settings })).ok);
    }
  }
  // Add Friend by username: a request, then cancelled from Pending.
  await clickText(page, ".friends-tab", "Add Friend");
  await waitDeep(page, ".friends-add input");
  await page.evaluate(() => { (deepAll(".friends-add input")[0] as HTMLInputElement | undefined)?.focus(); });
  await page.keyboard.type("lighthousegirl");
  await clickDrawn(".friends-add .primary");
  await waited("a friend request by username says it was sent", () => (deepAll(".friends-add-said")[0]?.textContent ?? "").startsWith("Success!"));
  await shot(page, "r21-graph-18-roomful-add-friend");
  await clickText(page, ".friends-tab", "Pending");
  await page.waitForFunction(() => deepAll(".friend").some((f) => f.textContent.includes("Outgoing Friend Request")), { timeout: 8000 });
  await page.evaluate(() => { deepAll(".friend").find((f) => f.textContent.includes("Outgoing Friend Request"))?.querySelector<HTMLElement>(".friend-cancel")?.click(); });
  await waited("cancelling takes the request back", () => !deepAll(".friend").some((f) => f.textContent.includes("Outgoing Friend Request")));
  await toDevice("priya's phone");
}



try {
  await main();
} catch (e) {
  problems.push(`click-through stopped: ${e instanceof Error ? e.message : String(e)}`);
  await stopped.page?.screenshot({ path: `${out}/99-stopped.png` });
} finally {
  server.kill();
  mailpit.kill();
  void fixture.stop(true);
}
// Every frame across a server switch, a channel switch and a post: never "Loading", never a navigation of another width.
const frames = Bun.spawn(["bun", "run", "scripts/frames.ts"], { env: { ...process.env, OUT: out }, stdout: "inherit", stderr: "inherit" });
if ((await frames.exited) !== 0) problems.push("a frame across a switch or a post was neither the old view nor the new one (scripts/frames.ts)");
else log.push("ok every frame across a switch and a post was the old view or the new one");
for (const { line, seen } of violations.values()) problems.push(`axe: ${line} [on ${seen.join(", ")}]`);
for (const l of log) console.log(l);
for (const p of problems) console.error(`PROBLEM ${p}`);
process.exit(problems.length > 0 ? 1 : 0);
