/**
 * Modules over what the app hands them: a module defined here brings a command, and the palette
 * offers it once the app's collected commands include it, with no existing file changed; and a
 * module drawn against fakes of the shapes it declares, with no Session or API client, applies
 * only the answer to its latest question and acts through the act it was handed.
 */
import { expect, test } from "bun:test";
import { Window } from "happy-dom";
import { render } from "preact";
import { act } from "preact/test-utils";

const window = new Window({ url: "http://localhost/" });
// Bun has no DOM: every name the window has and the global scope lacks comes from happy-dom.
const scope = globalThis as unknown as Record<string, unknown>;
const from = window as unknown as Record<string, unknown>;
for (const name of Object.getOwnPropertyNames(window)) if (!(name in scope)) scope[name] = from[name];
scope.window = window;

const { APP_COMMANDS } = await import("../public/app-commands.ts");
const { commandSet } = await import("../public/commands.ts");
const { palette } = await import("../public/palette.ts");
const { links } = await import("../public/space/modules/links.tsx");
type Thing = import("../public/things.ts").Thing;
type Action = import("../src/actions.ts").Action;

/** A module of its own, bringing a command. */
const shoutCommands = [{ id: "shout.loud", label: "Shout loudly", category: "Shouting", keys: ["$mod+shift+1"] }] as const;

test("a new module's command shows up in the palette once the app collects it", async () => {
  const commands = commandSet([...APP_COMMANDS, ...shoutCommands]);
  let shouted = 0;
  const stop = commands.provide("shout.loud", { run: () => { shouted++; } });
  const host = document.createElement("div");
  // happy-dom has no popover API; where the palette is placed isn't under test.
  Object.assign(host, { showPopover: () => undefined, hidePopover: () => undefined });
  document.body.append(host);
  const pal = palette(host, commands);
  pal.open.set(true);
  const field = host.querySelector("input");
  if (field === null) throw new Error("the palette has no field");
  field.value = "shout";
  field.dispatchEvent(new window.Event("input") as unknown as Event);
  const options = [...host.querySelectorAll(".palette-option")].map((o) => o.getAttribute("data-command"));
  expect(options).toEqual(["shout.loud"]);
  host.querySelector(".palette-option")?.dispatchEvent(new window.MouseEvent("click", { bubbles: true }) as unknown as Event);
  await Promise.resolve();
  expect(shouted).toBe(1);
  stop();
  pal.stop();
  host.remove();
});

test("two modules may declare the same command alike, never differently", () => {
  const close = { id: "panel.close", label: "Close panel", category: "General", keys: ["Escape"] };
  expect(commandSet([close, { ...close }]).defs.length).toBe(1);
  expect(() => commandSet([close, { ...close, keys: ["q"] }])).toThrow();
});

const page = (id: string, title: string): Thing => ({ id, held: true, typed: { kind: "page", title, body: "", day: null } });

/** An answer that arrives when the test says. */
function later<T>() {
  let give: (v: T) => void = () => undefined;
  const promise = new Promise<T>((resolve) => { give = resolve; });
  return { promise, give };
}

test("a module works against fakes of its declared shapes, applying only the answer to its latest question", async () => {
  const asked = new Map<string, ReturnType<typeof later<Thing[]>>>();
  const acted: Action[] = [];
  let shown = page("a", "A");
  const n = {
    changes: () => () => undefined,
    backlinks: (scope: string) => {
      const answer = later<Thing[]>();
      asked.set(scope, answer);
      return answer.promise;
    },
    held: () => Promise.resolve([page("a", "A"), page("b", "B"), page("c", "C")]),
    act: (a: Action) => {
      acted.push(a);
      return Promise.resolve({ ok: true as const });
    },
    shown: () => shown,
    linkTo: (sub: string) => `#${sub}`,
  };
  const made = links({ rel: "links" }, n);
  const draw = made.space[0]?.draw;
  if (draw === undefined) throw new Error("links draws nothing");
  const host = document.createElement("div");
  await act(() => { render(draw(), host); });
  shown = page("b", "B");
  await act(() => { render(draw(), host); });
  expect([...asked.keys()]).toEqual(["a", "b"]);
  await act(() => { asked.get("b")?.give([page("from-b", "Links to B")]); });
  await act(() => { asked.get("a")?.give([page("from-a", "Links to A")]); });
  expect([...host.querySelectorAll(".backlink-title")].map((e) => e.textContent)).toEqual(["Links to B"]);

  const select = host.querySelector("select");
  if (select === null) throw new Error("no link picker");
  select.value = "c";
  await act(() => { select.dispatchEvent(new window.Event("change", { bubbles: true }) as unknown as Event); });
  expect(acted).toEqual([{ do: "relate", scope: "b", rel: "links", to: "c" }]);
  render(null, host);
});
