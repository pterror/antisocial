/**
 * The app's edge for spaces: loading a stored composition through a table of modules, making each
 * module with the values the app hands it, and drawing what they made where the composition places
 * them. Modules never see the table or each other; only the wiring in the table does.
 */
import { createEffect, createMemo, createSignal, Show, untrack, useContext, type Accessor, type JSX } from "solid-js";
import type { Json } from "../../src/actions.ts";
import type { Answered } from "../failure.tsx";
import type { SearchFilters } from "../../src/search.ts";
import { decodeComposition, entriesOf, isRegion, PRESETS, withFlatPatch, withInner, type Composition, type Decoded, type Entry, type Place, type PresetName, type Region } from "../../src/composition.ts";
import { createThing, FirstReadsContext, world, type Loaded as Answer, type Session, type World } from "../api.ts";
import type { Commands } from "../commands.ts";
import { editorKeys } from "../keys.ts";
import type { EditorCommands } from "../text/editor.tsx";
import { inclusion, type Thing } from "../things.ts";
import { go } from "../urls.ts";
import { Closed, Ready } from "../common.tsx";
import { createRead } from "./read.ts";
import { Bad, type Obj } from "./options.ts";
import { ItemView, Regions, type ItemTree, type Made } from "./space.tsx";
import { motion, type AppMotion } from "../motion/index.ts";

export interface Me {
  id: string;
  name: string;
  posts: string | null;
  follows: string | null;
  notes: string | null;
}

/** Where a view of the space leads: another space on the same site, a space inside it, an item, a person, a named page of the site. */
export interface Links {
  space: (id: string) => string;
  sub: (sub: string) => string;
  focus: (item: string) => string;
  /** Back from a focused item to the list it's in. */
  up: () => string;
  /** A person's profile on this site, or null where the site has no profile page (its profile is a card). */
  person: (id: string) => string | null;
  /** A page of the site by name (`home`, `explore`, `notifications`, …), or null where it has none. */
  named: (name: string) => string | null;
}

type Order = "newest" | "oldest" | "hot" | "top" | "active";

/** A surface opened over the space: what it shows, about which thing, and the box it opened from (viewport px). */
export interface Opened {
  what: string;
  id: string;
  from: { x: number; y: number; w: number; h: number } | null;
}

/** A cell the app keeps and a module reads and sets. */
export interface Cell<T> {
  get: () => T;
  set: (v: T) => void;
}

/** The personas this device holds, and switching between them, as the browser's profile switcher does. */
export interface Here {
  beings: readonly { id: string; name: string }[];
  switchTo: (id: string) => void;
}

/** Page-level tools for a space's owner, opened beside the space. */
export interface Tools {
  editLook: (() => void) | null;
  editLayout: (() => void) | null;
}

export type { IconFn } from "../icons/icons.tsx";
import type { IconElementFn, IconFn } from "../icons/icons.tsx";

/**
 * What the app has for a space's modules: what can be read and done as the viewer, the space, the
 * route, the view's own state, the viewer's settings, and its commands.
 */
export interface App {
  world: World;
  provide: Commands["provide"];
  editor: EditorCommands;
  go: (url: string) => void;
  me: Me;
  space: Thing;
  /** The container whose items are shown: a chosen channel, a page, or the space itself. */
  shown: Thing | null;
  sub: string | null;
  focus: string | null;
  links: Links;
  /** The order chosen in this view, if one was. */
  order: { get: () => Order | undefined; set: (o: Order) => void };
  /** The item whose replies are open beside the list. */
  panel: Cell<string | null>;
  /** The surface open over the space, if any. */
  open: Cell<Opened | null>;
  /** The message being answered by the next one sent. */
  replying: Cell<string | null>;
  /** The item whose own words its author is changing, if any. */
  editing: Cell<string | null>;
  /** What the viewer searched for in this view, if anything. */
  query: Cell<{ text: string; filters: SearchFilters } | null>;
  /** The labels the viewer narrowed what's listed to (a forum's tags), by the prop holding them; null when nothing is narrowed. */
  filter: Cell<{ prop: string; values: readonly string[] } | null>;
  /** The viewer's own setting by key, kept in their prefs. */
  setting: (key: string) => { get: () => Json | undefined; set: (v: Json) => Promise<Answered> };
  /** Sets a prop of the viewer's own private data (their prefs thing, read by no one else), making it first if they have none. */
  keep: (prop: string, value: Json) => Promise<Answered>;
  here: Here;
  tools: Tools;
  icon: IconFn;
  /** The site's mark. */
  logo: () => JSX.Element | null;
  /** Which of the site's named pages this is, if any. */
  page: string | null;
  /** Which of a list's tabs is shown. */
  tab: Cell<string | null>;
  /** Brings an item drawn in the space into view and marks it; false when it isn't drawn. */
  reveal: (item: string) => boolean;
  /** An item as the space draws it; `opened`: it is the one item opened on its own (over the page), as the route's focus is. */
  drawItem: (item: Thing, depth: number, opened?: boolean) => JSX.Element;
  motion: AppMotion;
}

/** Where the space is, before any module has chosen what it shows. */
export interface At {
  space: Thing;
  sub: string | null;
}

/** The decoded options of another entry in the same composition, by that entry's definition (the first, where it's placed more than once), and of every entry it has. */
export type Of = (<O>(def: Def<O>) => O | undefined) & { all: <O>(def: Def<O>) => O[] };

/**
 * How the app loads and makes one module. `target`, where a module has it, chooses the container the
 * space shows; the first module in a composition that has one decides.
 */
export interface Def<O> {
  decode: (options: Obj) => O;
  target?: (o: O, at: At) => string | null;
  make: (o: O, app: App, of: Of) => Made;
}

export interface Loaded {
  name: string;
  entry: Entry;
  def: object;
  options: unknown;
  target?: (at: At) => string | null;
  make: (app: App, of: Of) => Made;
}

/** A table entry: anything that loads stored options into a module the app can make. */
export interface Wired {
  load: (entry: Entry) => Loaded;
}

export type Table = Readonly<Record<string, Wired>>;

export function module<O>(def: Def<O>): Def<O> & Wired {
  const self: Def<O> & Wired = {
    ...def,
    load(entry) {
      const o = def.decode(entry.options);
      const { target } = def;
      return { name: entry.module, entry, def: self, options: o, ...(target === undefined ? {} : { target: (at: At) => target(o, at) }), make: (app, of) => def.make(o, app, of) };
    },
  };
  return self;
}

/** A problem with one entry of a composition, for the editor to show where it is. */
export interface Problem {
  entry: Entry | null;
  message: string;
}

/** A composition's entries through a table. An entry naming no module in it, or with options that don't decode, is a problem and left out. */
export function load(table: Table, c: Composition): { loaded: Loaded[]; problems: Problem[]; of: Of } {
  const problems: Problem[] = [];
  const loaded: Loaded[] = [];
  for (const e of entriesOf(c)) {
    const wired = Object.hasOwn(table, e.module) ? table[e.module] : undefined;
    if (wired === undefined) {
      problems.push({ entry: e, message: `no module ${e.module}` });
      continue;
    }
    try {
      loaded.push(wired.load(e));
    } catch (err) {
      if (!(err instanceof Bad)) throw err;
      problems.push({ entry: e, message: `${e.module}: ${err.message}` });
    }
  }
  // Loaded keeps `def` as the object it was loaded by, so an entry found by its def has that def's options.
  const all = <O,>(def: Def<O>): O[] => loaded.filter((l) => l.def === def).map((l) => l.options as O);
  const of: Of = Object.assign(<O,>(def: Def<O>) => all(def)[0], { all });
  return { loaded, problems, of };
}

export interface Resolved {
  composition: Composition;
  /** The space's own, before the viewer's: what an owner edits. */
  base: Composition;
  problems: Problem[];
}

const problemsOf = (d: Decoded<Composition>): Problem[] => d.problems.map((message) => ({ entry: null, message }));

/**
 * The composition a viewer sees for a space on a page drawn from `preset`: the viewer's own, else the
 * space's, else the preset. A stored composition is the space's for pages of the preset it was made
 * from, so a person's profile layout doesn't become the layout of their notifications or messages,
 * which are pages over the same being. Flat stored ones are placed by `place`.
 */
export function compositionOf(space: Thing, preset: PresetName, own: Json | undefined, place: Place): Resolved {
  const look = space.typed?.kind === "place" || space.typed?.kind === "being" ? space.typed.look : null;
  const decoded = decodeComposition(look?.composition ?? undefined, place);
  const stored = decoded !== null && (decoded.value.preset === preset || decoded.value.preset === "") ? decoded : null;
  const base = stored?.value ?? PRESETS[preset];
  const problems = stored === null ? [] : problemsOf(stored);
  if (own === undefined || own === null) return { composition: base, base, problems };
  const tree = typeof own === "object" && !Array.isArray(own) && "layout" in own ? decodeComposition(own, place) : null;
  const mine = tree === null ? withFlatPatch(base, own, place) : tree.value.preset === base.preset || tree.value.preset === "" ? tree : null;
  return { composition: mine?.value ?? base, base, problems: [...problems, ...(mine === null ? [] : problemsOf(mine))] };
}

/**
 * What a space drawn from `composition` shows: the target the first module with one chooses, or the
 * space itself; null when that module chooses nothing. Ready only once that thing has loaded, so the
 * caller can hold what it drew before until the whole next view can be drawn at once.
 */
export function createShown(table: Table, s: Accessor<Session>, space: Accessor<Thing | null>, composition: Accessor<Composition | null>, sub: Accessor<string | null>): Accessor<Answer<Thing | null>> {
  const targetId = createMemo(() => {
    const sp = space();
    const c = composition();
    if (sp === null) return null;
    const chooser = c === null ? undefined : load(table, c).loaded.find((l) => l.target !== undefined);
    return chooser?.target === undefined ? sp.id : chooser.target({ space: sp, sub: sub() });
  });
  const target = createThing(s, () => {
    const sp = space();
    const id = targetId();
    return sp === null || id === sp.id ? null : id;
  }, 3);
  return () => {
    const sp = space();
    if (sp === null) return { state: "loading" };
    const id = targetId();
    if (id === null) return { state: "ready", value: null };
    if (id === sp.id) return { state: "ready", value: sp };
    return target();
  };
}

/**
 * `composition` with the region that what's shown carries its own composition for drawn by that
 * one: a forum channel's own tree in its server's frame. As it is when what's shown is the space
 * itself, carries none, or names no region the outer one has.
 */
export function withShown(composition: Composition, space: Thing, shown: Thing | null): Composition {
  if (shown === null || shown.id === space.id || shown.typed?.kind !== "place") return composition;
  const inner = decodeComposition(shown.typed.look.composition ?? undefined);
  return inner === null ? composition : withInner(composition, inner.value);
}

/** For each entry, the item tree the items it draws are drawn with: its nearest region's own, else the composition's. */
function itemRoots(c: Composition): Map<Entry, Region> {
  const out = new Map<Entry, Region>();
  const walk = (r: Region, root: Region) => {
    const here = r.item ?? root;
    for (const n of r.children) {
      if (isRegion(n)) walk(n, here);
      else out.set(n, here);
    }
    if (r.item !== undefined) walk(r.item, r.item);
  };
  walk(c.layout, c.item);
  walk(c.item, c.item);
  return out;
}

const sameJson = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

export interface ComposedProps {
  table: Table;
  s: Session;
  commands: Commands;
  me: Me;
  space: Thing;
  composition: Composition;
  /** What the space shows, from `createShown`. */
  shown: Thing | null;
  sub: string | null;
  focus: string | null;
  links: Links;
  settings: Readonly<Record<string, Json>>;
  setSetting: (key: string, value: Json) => Promise<Answered>;
  keep: (prop: string, value: Json) => Promise<Answered>;
  here: Here;
  tools: Tools;
  icon: IconFn;
  iconElement: IconElementFn;
  logo: () => JSX.Element | null;
  page: string | null;
  /** Mark regions and entries for the layout editor. */
  marks?: boolean;
}

/**
 * A space drawn from its composition, with every module made from what the app hands it. Modules
 * are made once per composition; what they're handed reads the current props and the view's own
 * state, so a module asking for the space, what's shown or a cell when it draws sees the latest.
 */
export function Composed(props: ComposedProps) {
  const [order, setOrder] = createSignal<Order | undefined>(undefined);
  const [panelState, setPanelState] = createSignal<{ in: string | null; item: string | null }>({ in: null, item: null });
  const [open, setOpen] = createSignal<Opened | null>(null);
  const [replying, setReplying] = createSignal<string | null>(null);
  const [editing, setEditing] = createSignal<string | null>(null);
  const [tab, setTab] = createSignal<string | null>(null);
  const [query, setQuery] = createSignal<{ text: string; filters: SearchFilters } | null>(null);
  const [filter, setFilter] = createSignal<{ prop: string; values: readonly string[] } | null>(null);
  const reads = useContext(FirstReadsContext);
  const data = createMemo(() => world({ device: props.s.device, as: props.s.as }, reads));
  const editor = createMemo(() => editorKeys(props.commands, props.iconElement));
  // An open panel belongs to what's shown; showing something else closes it.
  const panel = () => (panelState().in === (props.shown?.id ?? null) ? panelState().item : null);
  const setPanel = (item: string | null) => {
    setPanelState({ in: untrack(() => props.shown?.id ?? null), item });
  };
  const composition = createMemo(() => withShown(props.composition, props.space, props.shown), undefined, { equals: sameJson });
  const loaded = createMemo(() => load(props.table, composition()));

  const made = createMemo(() => {
    const { loaded: entries, of } = loaded();
    const c = composition();
    const roots = itemRoots(c);
    return untrack(() => {
      const byEntry = new Map<Entry, Made>();
      const trees = new Map<Region, ItemTree>();
      const tree = (root: Region): ItemTree => {
        let t = trees.get(root);
        if (t === undefined) {
          t = {
            root,
            made: byEntry,
            get me() {
              return props.me.id;
            },
            get overlays() {
              return [...byEntry.values()].flatMap((m) => (m.text === undefined ? [] : [m.text]));
            },
            get marks() {
              return props.marks === true;
            },
          };
          trees.set(root, t);
        }
        return t;
      };
      const drawWith = (root: Region) => (item: Thing, depth: number, opened = false) => <Drawn tree={tree(root)} item={item} depth={depth} opened={opened} focus={() => props.focus} read={(id) => data().thing(id, 2)} changes={(l) => data().changes(l)} />;
      const app: App = {
        get world() {
          return data();
        },
        get provide() {
          return props.commands.provide;
        },
        get editor() {
          return editor();
        },
        go,
        get me() {
          return props.me;
        },
        get space() {
          return props.space;
        },
        get shown() {
          return props.shown;
        },
        get sub() {
          return props.sub;
        },
        get focus() {
          return props.focus;
        },
        get links() {
          return props.links;
        },
        order: { get: order, set: setOrder },
        panel: { get: panel, set: setPanel },
        open: { get: open, set: setOpen },
        replying: { get: replying, set: setReplying },
        editing: { get: editing, set: setEditing },
        query: { get: query, set: setQuery },
        filter: { get: filter, set: setFilter },
        setting: (key) => ({ get: () => props.settings[key], set: (v) => props.setSetting(key, v) }),
        keep: (prop, value) => props.keep(prop, value),
        get here() {
          return props.here;
        },
        get tools() {
          return props.tools;
        },
        get icon() {
          return props.icon;
        },
        get logo() {
          return props.logo;
        },
        get page() {
          return props.page;
        },
        tab: { get: tab, set: setTab },
        reveal,
        motion,
        drawItem: drawWith(c.item),
      };
      const apps = new Map<Region, App>([[c.item, app]]);
      const appOf = (root: Region | undefined): App => {
        if (root === undefined) return app;
        let a = apps.get(root);
        if (a === undefined) {
          a = Object.create(app, { drawItem: { value: drawWith(root) } }) as App;
          apps.set(root, a);
        }
        return a;
      };
      for (const l of entries) byEntry.set(l.entry, l.make(appOf(roots.get(l.entry)), of));
      return byEntry;
    });
  });
  // What's shown and not held here is asked of the relay once, as a person visiting someone's profile for the first time asks for it; what the viewer may not read stays closed.
  const asked = new Set<string>();
  createEffect(() => {
    const s = props.shown;
    if (s === null || s.held || asked.has(s.id)) return;
    asked.add(s.id);
    void untrack(data).act({ do: "fetch", scope: s.id });
  });
  const flags = () => Object.fromEntries(Object.entries(props.settings).filter((e): e is [string, string] => typeof e[1] === "string"));
  // A shown place the viewer may not read is drawn around: the parts that show its items say it's closed (a private account's profile), the rest of the page stands.
  return <Regions layout={composition().layout} made={made()} shown={(key, hidden) => (props.settings[key] ?? !hidden) !== false} flags={flags()} preset={composition().preset} names={loaded().loaded.map((l) => l.name)} kind={props.space.kind} marks={props.marks === true} />;
}

/** Finds an item drawn in any space on the page, scrolls it into view and marks it for a moment. */
function reveal(item: string): boolean {
  for (const host of document.querySelectorAll(".space-host")) {
    const el = host.shadowRoot?.querySelector(`article.item[data-id="${CSS.escape(item)}"]`);
    if (!(el instanceof HTMLElement)) continue;
    el.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    el.dataset.flash = "";
    setTimeout(() => { delete el.dataset.flash; }, 1600);
    return true;
  }
  return false;
}

/** An item as the space draws it: an inclusion is drawn as what it includes, with the including item handed to the parts as `via`. */
function Drawn(props: { tree: ItemTree; item: Thing; depth: number; opened: boolean; focus: () => string | null; read: (id: string) => Promise<Thing>; changes: (listener: () => void) => () => void }) {
  const included = () => inclusion(props.item);
  const target = createRead(props.changes, props.read, () => {
    const id = included();
    return id === null ? null : [id];
  });
  return (
    <Show when={included() !== null} fallback={<ItemView tree={props.tree} item={props.item} depth={props.depth} focused={props.opened || props.focus() === props.item.id} via={null} />}>
      <Ready load={target()}>
        {(t) => (
          <Show when={t.held} fallback={<Closed what="post" />}>
            <ItemView tree={props.tree} item={t} depth={props.depth} focused={props.opened || props.focus() === t.id} via={props.item} />
          </Show>
        )}
      </Ready>
    </Show>
  );
}
