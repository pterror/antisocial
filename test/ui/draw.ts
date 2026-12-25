/** A document to draw modules in, and what every one of them is handed. Import it before anything that draws: Solid looks for a document as it loads. */
import { Window } from "happy-dom";
import type { JSX } from "solid-js";
import type { Answered } from "../../public/failure.tsx";

const window = new Window({ url: "http://localhost/" });
const scope = globalThis as unknown as Record<string, unknown>;
const from = window as unknown as Record<string, unknown>;
for (const name of Object.getOwnPropertyNames(window)) if (!(name in scope)) scope[name] = from[name];
scope.window = window;
const DomEvent = from.Event as typeof Event;
const DomKey = from.KeyboardEvent as typeof KeyboardEvent;

const { render } = await import("solid-js/web");

export const settled = async (): Promise<void> => { for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0)); };
export const draw = (node: () => JSX.Element): HTMLElement => {
  const host = document.createElement("div");
  document.body.append(host);
  render(node, host);
  return host;
};
export const icon = (meaning: string, label?: string): HTMLElement => {
  const i = document.createElement("i");
  i.dataset.icon = meaning;
  if (label !== undefined) i.setAttribute("aria-label", label);
  return i;
};
export const who = (id: string): { id: string; name: string; picture: null } => ({ id, name: id, picture: null });

/** An act that keeps what it was called with, and answers as told. */
export const calls = <A extends unknown[]>(answer: Answered = { ok: true }): { of: A[]; run: (...args: A) => Promise<Answered>; answer: (a: Answered) => void } => {
  let now = answer;
  const of: A[] = [];
  return { of, run: (...args) => { of.push(args); return Promise.resolve(now); }, answer: (a) => { now = a; } };
};

/** The one element there, as the kind the test knows it to be; fails where there's none. */
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
export const one = <E extends HTMLElement = HTMLElement>(at: ParentNode, selector: string, says?: string): E => {
  const found = [...at.querySelectorAll<E>(selector)].find((e) => says === undefined || (e.textContent.trim() === says));
  if (found === undefined) throw new Error(`nothing at ${selector}${says === undefined ? "" : ` saying ${says}`}`);
  return found;
};
export const press = async (at: ParentNode, selector: string, says?: string): Promise<void> => { one(at, selector, says).click(); await settled(); };
export const fill = async (at: ParentNode, selector: string, value: string, event: "input" | "change" = "input"): Promise<void> => {
  const field = one<HTMLInputElement>(at, selector);
  field.value = value;
  field.dispatchEvent(new DomEvent(event, { bubbles: true }));
  await settled();
};
export const enter = async (at: ParentNode, selector: string): Promise<void> => { one(at, selector).dispatchEvent(new DomKey("keydown", { key: "Enter", bubbles: true })); await settled(); };
export const submit = async (at: ParentNode, selector: string): Promise<void> => { one(at, selector).dispatchEvent(new DomEvent("submit", { bubbles: true, cancelable: true })); await settled(); };
export const texts = (at: ParentNode, selector: string): string[] => [...at.querySelectorAll(selector)].map((e) => e.textContent.trim());
