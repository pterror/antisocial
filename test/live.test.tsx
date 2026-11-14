/**
 * What's said to assistive technology: the two live regions made once in the document, words put
 * into them after they're there (the same words twice said twice), `Said` drawing an outcome and
 * saying each new one, and the skip link moving focus to the layout region it names, not an item's.
 */
import { expect, test } from "bun:test";
import { Window } from "happy-dom";

const window = new Window({ url: "http://localhost/" });
const scope = globalThis as unknown as Record<string, unknown>;
const from = window as unknown as Record<string, unknown>;
for (const name of Object.getOwnPropertyNames(window)) if (!(name in scope)) scope[name] = from[name];
scope.window = window;

const { render } = await import("solid-js/web");
const { createSignal } = await import("solid-js");
const { speak } = await import("../public/live.ts");
const { Said } = await import("../public/failure.tsx");
const { skipLink, decodeSkipLink } = await import("../public/space/modules/skip-link.tsx");

const frame = () => new Promise((r) => requestAnimationFrame(() => { r(undefined); }));
const region = (urgency: string) => document.querySelector(`[data-live="${urgency}"]`);

test("words are said through regions already in the page, politely or at once", async () => {
  speak("tomek: the newts are back");
  const polite = region("polite");
  expect(polite?.getAttribute("role")).toBe("status");
  expect(polite?.getAttribute("aria-live")).toBe("polite");
  expect(polite?.textContent).toBe("");
  await frame();
  expect(polite?.textContent).toBe("tomek: the newts are back");
  speak("tomek: the newts are back");
  expect(polite?.textContent).toBe("");
  await frame();
  expect(polite?.textContent).toBe("tomek: the newts are back");
  speak("This node isn't answering.", "assertive");
  await frame();
  expect(region("assertive")?.getAttribute("role")).toBe("alert");
  expect(region("assertive")?.textContent).toBe("This node isn't answering.");
  expect(document.querySelectorAll("[data-live]").length).toBe(2);
  speak("   ");
  await frame();
  expect(polite?.textContent).toBe("tomek: the newts are back");
});

test("an outcome is drawn while there is one and said each time it changes", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const [text, setText] = createSignal<string | null>(null);
  const dispose = render(() => <Said text={text()}>{(t) => <span class="said">{t}</span>}</Said>, host);
  expect(host.querySelector(".said")).toBeNull();
  setText("Kick…");
  await frame();
  expect(host.querySelector(".said")?.textContent).toBe("Kick…");
  expect(region("polite")?.textContent).toBe("Kick…");
  setText("Kicked dae.");
  await frame();
  expect(host.querySelector(".said")?.textContent).toBe("Kicked dae.");
  expect(region("polite")?.textContent).toBe("Kicked dae.");
  setText(null);
  expect(host.querySelector(".said")).toBeNull();
  dispose();
  host.remove();
});

test("a skip link focuses the layout region it names, not an item's region of that name", () => {
  const host = document.createElement("div");
  const space = document.createElement("div");
  host.innerHTML = `<article><div data-region="main" class="inside-item"></div></article><div data-region="main" class="space-main"></div>`;
  host.append(space);
  document.body.append(host);
  const made = skipLink(decodeSkipLink({ label: "Skip to content", to: "main" }));
  const dispose = render(() => made.draw(), space);
  const link = host.querySelector<HTMLButtonElement>("button.skip-link");
  expect(link?.textContent).toBe("Skip to content");
  link?.click();
  expect(document.activeElement?.className).toBe("space-main");
  expect(host.querySelector(".space-main")?.getAttribute("tabindex")).toBe("-1");
  dispose();
  host.remove();
});
