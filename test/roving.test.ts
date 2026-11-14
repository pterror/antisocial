/**
 * The roving tabindex every composite widget shares (public/roving.ts), driven by keys as a person
 * would: one Tab stop, arrows moving and wrapping, Home and End, radio groups checking as they
 * move, menus out of the Tab order, nested widgets and fields keeping their own keys, and items
 * drawn later followed.
 */
import { expect, test } from "bun:test";
import { Window } from "happy-dom";

const window = new Window({ url: "http://localhost/" });
const scope = globalThis as unknown as Record<string, unknown>;
const from = window as unknown as Record<string, unknown>;
for (const name of Object.getOwnPropertyNames(window)) if (!(name in scope)) scope[name] = from[name];
scope.window = window;
const Key = from.KeyboardEvent as typeof KeyboardEvent;

const { roving } = await import("../public/roving.ts");

const settled = () => new Promise((r) => setTimeout(r, 0));
const press = (el: Element, key: string) => el.dispatchEvent(new Key("keydown", { key, bubbles: true, cancelable: true }));
/** The buttons in `box`, each one there. */
const buttons = (box: Element): HTMLButtonElement[] => [...box.querySelectorAll("button")];
const at = (list: HTMLElement[], i: number): HTMLElement => {
  const el = list[i];
  if (el === undefined) throw new Error(`no item ${String(i)}`);
  return el;
};
const stops = (box: Element) => [...box.querySelectorAll("[tabindex]")].map((e) => e.getAttribute("tabindex"));

function group(html: string, role: string): HTMLElement {
  const box = document.createElement("div");
  box.setAttribute("role", role);
  box.innerHTML = html;
  document.body.append(box);
  return box;
}

test("a toolbar is one Tab stop; arrows move and wrap, Home and End go to the ends", () => {
  const box = group(`<button>a</button><button>b</button><button disabled>x</button><button>c</button>`, "toolbar");
  const stop = roving(box, { items: "button", orientation: "horizontal" });
  expect(stops(box)).toEqual(["0", "-1", "-1"]);
  const all = buttons(box);
  const [a, b, c] = [at(all, 0), at(all, 1), at(all, 3)];
  a.focus();
  press(a, "ArrowRight");
  expect(document.activeElement).toBe(b);
  expect(b.getAttribute("tabindex")).toBe("0");
  expect(a.getAttribute("tabindex")).toBe("-1");
  press(b, "ArrowRight");
  expect(document.activeElement).toBe(c);
  press(c, "ArrowRight");
  expect(document.activeElement).toBe(a);
  press(a, "ArrowLeft");
  expect(document.activeElement).toBe(c);
  press(c, "Home");
  expect(document.activeElement).toBe(a);
  press(a, "End");
  expect(document.activeElement).toBe(c);
  press(c, "ArrowDown");
  expect(document.activeElement).toBe(c);
  stop();
  box.remove();
});

test("a radio group's Tab stop is the checked one, and moving checks", () => {
  const box = group(`<button role="radio" aria-checked="false">new</button><button role="radio" aria-checked="true">top</button><button role="radio" aria-checked="false">hot</button>`, "radiogroup");
  const radios = buttons(box);
  for (const r of radios) r.addEventListener("click", () => { for (const o of radios) o.setAttribute("aria-checked", String(o === r)); });
  const stop = roving(box, { items: '[role="radio"]', orientation: "both", select: true });
  expect(stops(box)).toEqual(["-1", "0", "-1"]);
  at(radios, 1).focus();
  press(at(radios, 1), "ArrowDown");
  expect(document.activeElement).toBe(at(radios, 2));
  expect(at(radios, 2).getAttribute("aria-checked")).toBe("true");
  expect(at(radios, 1).getAttribute("aria-checked")).toBe("false");
  stop();
  box.remove();
});

test("a menu keeps its items out of the Tab order, and enters at the first from the menu itself", () => {
  const box = group(`<button role="menuitem">one</button><button role="menuitem">two</button>`, "menu");
  box.tabIndex = -1;
  const stop = roving(box, { items: '[role^="menuitem"]', orientation: "vertical", untabbable: true });
  expect(stops(box).filter((t) => t === "0")).toEqual([]);
  box.focus();
  press(box, "ArrowDown");
  expect(document.activeElement).toBe(at(buttons(box), 0));
  stop();
  box.remove();
});

test("a widget inside another, and a field among the items, keep their own arrows", () => {
  const box = group(`<button>a</button><input class="f"><div role="radiogroup"><button role="radio">r</button></div><button>b</button>`, "toolbar");
  const stop = roving(box, { items: "button, input", orientation: "horizontal" });
  const field = box.querySelector("input");
  if (field === null) throw new Error("no field");
  field.focus();
  expect(press(field, "ArrowRight")).toBe(true);
  expect(document.activeElement).toBe(field);
  const inner = box.querySelector('[role="radio"]');
  expect(inner?.hasAttribute("tabindex")).toBe(false);
  stop();
  box.remove();
});

test("items drawn later join the group", async () => {
  const box = group(`<button>a</button>`, "toolbar");
  const stop = roving(box, { items: "button", orientation: "horizontal" });
  const later = document.createElement("button");
  box.append(later);
  await settled();
  expect(later.getAttribute("tabindex")).toBe("-1");
  const first = at(buttons(box), 0);
  first.focus();
  press(first, "ArrowRight");
  expect(document.activeElement).toBe(later);
  stop();
  box.remove();
});
