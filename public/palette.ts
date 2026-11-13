/**
 * The command palette, as interact's design.md plans it: a combobox (its case 5) over the
 * app's commands, opened by a bound command. DOM focus stays in the field; the options are a
 * listbox it names through `aria-activedescendant`. Built from list's modules and a keybinds
 * instance on the palette itself, so while it is open the page's bindings don't hear its keys.
 *
 * Case 5's `textValue` and `filtered` aren't in list yet; they are the two small pieces below,
 * with the shapes design.md gives them (a Watched and Set over the field; an `arrayList` set from
 * the query).
 */
import { activeDescendant, arrayList, arrayStep, cell, dismiss, flowMount, focusWhen, ids, mark, move, pick, popover, render, reveal } from "@pterror/interact-list";
import { focusReturn, keybinds } from "@pterror/interact-keybinds";
import type { Commands } from "./commands.ts";
import { keysOf, overrides, shown } from "./keys.ts";

/** Watched and Set over a field's value. */
function textValue(field: HTMLInputElement) {
  const listeners = new Set<() => void>();
  const tell = () => {
    for (const l of listeners) l();
  };
  field.addEventListener("input", tell);
  return {
    get: () => field.value,
    set: (v: string) => {
      field.value = v;
      tell();
    },
    watch: (l: () => void) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
  };
}

/** The commands a query finds: every word of it in the label or category, ignoring case. */
export function matching(commands: Commands, query: string): string[] {
  const words = query.toLowerCase().split(/\s+/).filter((w) => w !== "");
  return commands.defs.filter((c) => {
    if (c.paletteHidden === true || !commands.applies(c.id)) return false;
    const text = `${c.label} ${c.category}`.toLowerCase();
    return words.every((w) => text.includes(w));
  }).map((c) => c.id);
}

const idOf = (id: string) => `palette-${id.replace(/\./g, "-")}`;

function option(commands: Commands, id: string): Element {
  const c = commands.schema[id] ?? { label: id, category: "" };
  const li = document.createElement("li");
  li.setAttribute("role", "option");
  li.className = "palette-option";
  li.dataset.command = id;
  const label = document.createElement("span");
  label.className = "palette-label";
  label.textContent = c.label;
  const category = document.createElement("span");
  category.className = "palette-category";
  category.textContent = c.category;
  li.append(label, category);
  const first = keysOf(commands, id)[0];
  if (first !== undefined) {
    const keys = document.createElement("span");
    keys.className = "palette-keys";
    for (const part of shown(first)) {
      const kbd = document.createElement("kbd");
      kbd.textContent = part;
      keys.append(kbd);
    }
    li.append(keys);
  }
  return li;
}

/** Builds the palette into `element` (a popover dialog the caller owns); gives its open cell and stopping. */
export function palette(element: HTMLElement, commands: Commands) {
  const open = cell(false);
  element.classList.add("palette");
  element.setAttribute("role", "dialog");
  element.setAttribute("aria-label", "Command palette");
  const field = document.createElement("input");
  field.className = "palette-input";
  field.type = "text";
  field.placeholder = "Type a command";
  field.setAttribute("role", "combobox");
  field.setAttribute("aria-autocomplete", "list");
  field.setAttribute("aria-controls", "palette-options");
  field.setAttribute("aria-expanded", "true");
  field.setAttribute("aria-label", "Command");
  const listbox = document.createElement("ul");
  listbox.id = "palette-options";
  listbox.className = "palette-options";
  listbox.setAttribute("role", "listbox");
  listbox.setAttribute("aria-label", "Commands");
  const empty = document.createElement("p");
  empty.className = "palette-empty";
  empty.textContent = "No command matches.";
  element.append(field, listbox, empty);

  const query = textValue(field);
  const list = arrayList<string>([]);
  const active = list.hold(undefined, "next");
  const refilter = () => {
    const found = matching(commands, query.get());
    list.set(found);
    active.set(found[0]);
    element.dataset.state = found.length === 0 ? "empty" : "results";
  };
  const moving = move({ from: active.get, step: arrayStep(list.keys), to: active.set });
  const rendered = render<string>({
    drawn: list,
    create: (id) => option(commands, id),
    mount: flowMount(listbox),
    facets: [ids(idOf), mark({ test: active, attribute: "aria-selected", on: "true", off: "false" }), activeDescendant({ element: field, active, idOf }), reveal(active)],
  });

  const choose = (id: string | undefined) => {
    if (id === undefined) return;
    open.set(false);
    // After focus has gone back where it was, so a command that moves focus keeps it.
    queueMicrotask(() => {
      commands.run(id);
    });
  };

  const viewport = { getBoundingClientRect: () => ({ top: 0, left: 0, right: innerWidth, bottom: innerHeight * 0.5 }) };
  const stops = [
    rendered.stop,
    query.watch(refilter),
    commands.watch(() => {
      if (open.get()) refilter();
    }),
    overrides.watch(refilter),
    open.watch(() => {
      if (open.get()) query.set("");
    }),
    pick({ element: listbox, itemOf: rendered.itemOf, to: choose }),
    focusReturn({ element, open }),
    popover({ element, anchor: viewport, open, side: "center" }),
    focusWhen({ element: field, when: open }),
    dismiss({ elements: [element], to: open.set }),
    keybinds(
      [
        { keys: ["ArrowDown"], typing: true, run: () => void moving.by(1) },
        { keys: ["ArrowUp"], typing: true, run: () => void moving.by(-1) },
        { keys: ["Enter"], typing: true, run: () => { choose(active.get()); } },
        { keys: ["Escape"], typing: true, run: () => { open.set(false); } },
      ],
      { target: element },
    ),
  ];
  return {
    open,
    stop: () => {
      for (const s of stops) s();
    },
  };
}
