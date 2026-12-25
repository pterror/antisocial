/**
 * Drawing a space from its composition: each entry's module is made with what the app hands it, and
 * what they made is drawn where the composition places them. Modules never see each other or the
 * list of them (`plugin.ts`); only a module's own file in `wiring/` knows the app.
 */
import { createMemo, createRoot, createSignal, getOwner, onCleanup, runWithOwner, untrack, type Accessor, type JSX, type Owner } from "solid-js";
import type { Client, Json, Key, Row } from "../client/index.ts";
import type { Commands } from "../public/commands.ts";
import type { Answered } from "../public/failure.tsx";
import type { IconElementFn, IconFn } from "../public/icons/icons.tsx";
import { editorKeys } from "../public/keys.ts";
import { motion, type AppMotion } from "../public/motion/index.ts";
import type { Described } from "../public/space/catalog.ts";
import { Bad, type Obj } from "../public/space/options.ts";
import type { EditorCommands } from "../public/text/editor.tsx";
import { go } from "../public/urls.ts";
import { entriesOf, isRegion, type Composition, type Entry, type Region } from "../src/composition.ts";
import type { People } from "./people.ts";
import type { Links } from "./site.ts";
import { ItemView, Regions, type ItemTree, type Made } from "./space.tsx";
import { kindOf } from "./item.ts";

export type { IconFn, Made };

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

export interface Setting {
  /** Undefined until they've set it. */
  get: () => Json | undefined;
  /** Null forgets it. */
  set: (v: Json) => Promise<Answered>;
}

/** What's searched for in the view. */
export interface Query {
  text: string;
  /** Only what they said. */
  by: Key | null;
  /** In these places of the space only; null for all of them. */
  in: readonly Key[] | null;
}

/** What the app has for a space's wiring: the client as the viewer, the space, the route, and the view's own state. */
export interface App {
  client: Client;
  /** Does an act, and says in words what came of it. It's shown at once either way. */
  act: (act: string, args: Readonly<Record<string, Json | undefined>>) => Promise<Answered & { thing?: Key | null }>;
  people: People;
  provide: Commands["provide"];
  editor: EditorCommands;
  go: (url: string) => void;
  me: Key;
  /** The space: a community, or for pages that are the viewer's own, the viewer. */
  space: Row;
  /** What's shown of it: a channel, a conversation, or the space itself; null where nothing is chosen. */
  shown: Row | null;
  /** The item opened on its own, in place of the list. */
  focus: Key | null;
  /** The item the list goes to and marks. */
  at: Key | null;
  links: Links;
  /** The order chosen in this view, if one was. */
  order: Cell<string | null>;
  /** The thread open beside the list. */
  panel: Cell<Key | null>;
  /** The surface open over the space, if any. */
  open: Cell<Opened | null>;
  /** The message being answered by the next one sent. */
  replying: Cell<Key | null>;
  /** The item whose own words are being changed, if any. */
  editing: Cell<Key | null>;
  query: Cell<Query | null>;
  /** Which of a list's tabs is shown. */
  tab: Cell<string | null>;
  /** The viewer's own setting, about everything or about one thing. */
  setting: (key: string, about?: Key) => Setting;
  /** The people this account is, and being another of them. */
  here: { people: () => readonly { id: Key; name: string; picture: Key | null }[]; switchTo: (id: Key) => void };
  /** Opens the editor of the page's arrangement for everybody, for whoever may change that. */
  arrange: () => void;
  /** Opens the editor of how the space looks to everyone, for whoever may change that. */
  style: () => void;
  icon: IconFn;
  /** The site's mark, as an icon among others; with a size (px), in its own colors. */
  logo: (size?: number) => JSX.Element | null;
  /** Which of the site's named pages this is, if any. */
  page: string | null;
  /** Brings an item drawn in the space into view and marks it; false when it isn't drawn. */
  reveal: (item: Key) => boolean;
  drawItem: (row: Row, depth: number, opened?: boolean) => JSX.Element;
  motion: AppMotion;
  /** Where what's shared by several modules lives (`shared`). */
  root: Shared;
}

interface Shared {
  owner: Owner | null;
  made: Map<object, unknown>;
}

/**
 * Something several modules of a space use, made once for each space drawn, when it's first asked
 * for, and kept as long as the space is: a view, a count, a dialog.
 */
export function shared<T>(make: (app: App, of: Of) => T): (app: App, of: Of) => T {
  const id = {};
  return (app, of) => {
    if (!app.root.made.has(id)) app.root.made.set(id, untrack(() => runWithOwner(app.root.owner, () => make(app, of))));
    return app.root.made.get(id) as T;
  };
}

/**
 * What a module may lend others, by where it's used. Whoever uses a kind of loan names it here, from
 * its own file: `declare module "../compose.tsx" { interface Loans { "settings": Section } }`.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- filled in by the wiring files
export interface Loans {}

/** The options of other entries of the same composition, by that entry's module, and what entries lend. */
export interface Of {
  <O>(def: Def<O>): O | undefined;
  all: <O>(def: Def<O>) => O[];
  /** What the composition's entries lend under this name, in their order. */
  lent: <K extends keyof Loans>(name: K, app: App) => Loans[K][];
}

/** How the app loads and makes one module. */
export interface Def<O> {
  decode: (options: Obj) => O;
  make: (o: O, app: App, of: Of) => Made;
  lends?: { [K in keyof Loans]?: (o: O, app: App, of: Of) => Loans[K] };
  /** What it is, for people arranging a page. */
  about?: Described;
  /** Commands it brings, which are there whether or not it's drawn. */
  commands?: Commands["defs"];
}

interface Entered {
  name: string;
  entry: Entry;
  def: object;
  options: unknown;
  make: (app: App, of: Of) => Made;
  lend: (name: keyof Loans, app: App, of: Of) => readonly unknown[];
}

export interface Wired {
  load: (entry: Entry) => Entered;
  commands?: Commands["defs"];
  about?: Described;
}

/** Every module there is, by the names compositions use: `ui:modules`. */
export type Table = Readonly<Record<string, Wired>>;

export function module<O>(def: Def<O>): Def<O> & Wired {
  const self: Def<O> & Wired = {
    ...def,
    load(entry) {
      const o = def.decode(entry.options);
      return {
        name: entry.module,
        entry,
        def: self,
        options: o,
        make: (app, of) => def.make(o, app, of),
        lend: (name, app, of) => {
          const lend = def.lends?.[name] as ((o: O, app: App, of: Of) => unknown) | undefined;
          return lend === undefined ? [] : [lend(o, app, of)];
        },
      };
    },
  };
  return self;
}

/** A module that takes no options. */
export const none = (): null => null;

/** A problem with one entry of a composition, for the editor to show where it is. */
export interface Problem {
  entry: Entry | null;
  message: string;
}

/** A composition's entries through the table. An entry naming no module in it, or with options that don't decode, is a problem and left out. */
export function load(table: Table, c: Composition): { entries: Entered[]; problems: Problem[]; of: Of } {
  const problems: Problem[] = [];
  const entries: Entered[] = [];
  for (const e of entriesOf(c)) {
    const wired = Object.hasOwn(table, e.module) ? table[e.module] : undefined;
    if (wired === undefined) {
      problems.push({ entry: e, message: `no module ${e.module}` });
      continue;
    }
    try {
      entries.push(wired.load(e));
    } catch (err) {
      if (!(err instanceof Bad)) throw err;
      problems.push({ entry: e, message: `${e.module}: ${err.message}` });
    }
  }
  const all = <O,>(def: Def<O>): O[] => entries.filter((l) => l.def === def).map((l) => l.options as O);
  const of: Of = Object.assign(<O,>(def: Def<O>) => all(def)[0], {
    all,
    lent: <K extends keyof Loans>(name: K, app: App) => entries.flatMap((l) => l.lend(name, app, of)) as Loans[K][],
  });
  return { entries, problems, of };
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
  client: Client;
  people: People;
  commands: Commands;
  space: Row;
  shown: Row | null;
  composition: Composition;
  focus: Key | null;
  at: Key | null;
  links: Links;
  setting: App["setting"];
  /** The settings with text values, for stylesheets to key on. */
  flags: Readonly<Record<string, string>>;
  here: App["here"];
  arrange: () => void;
  style: () => void;
  icon: IconFn;
  iconElement: IconElementFn;
  logo: (size?: number) => JSX.Element | null;
  page: string | null;
  muted: (row: Row) => boolean;
  /** Mark regions and entries for the layout editor. */
  marks?: boolean;
}

/** A sentence for what came of an act. */
export const answered = async (act: ReturnType<Client["act"]>): Promise<Answered & { thing?: Key | null }> => {
  const o = await act.done;
  return o.ok ? { ok: true, thing: o.thing } : { ok: false, reason: o.why };
};

/**
 * A space drawn from its composition. Modules are made once per composition; what they're handed
 * reads the current props and the view's own state, so a module that asks when it draws sees the latest.
 */
export function Composed(props: ComposedProps) {
  const cell = <T,>(v: T): Cell<T> => {
    const [get, set] = createSignal(v);
    return { get, set: (x) => { set(() => x); } };
  };
  /** One that belongs to what's shown: showing something else puts it back. */
  const here = <T,>(v: T): Cell<T> => {
    const [get, set] = createSignal<{ in: Key | null; v: T }>({ in: null, v });
    const at = () => props.shown?.thing ?? null;
    return { get: () => (get().in === at() ? get().v : v), set: (x) => { set({ in: untrack(at), v: x }); } };
  };
  const cells = { order: cell<string | null>(null), panel: here<Key | null>(null), open: cell<Opened | null>(null), replying: here<Key | null>(null), editing: here<Key | null>(null), query: cell<Query | null>(null), tab: cell<string | null>(null) };
  const editor = createMemo(() => editorKeys(props.commands, props.iconElement));
  const composition = createMemo(() => props.composition, undefined, { equals: sameJson });
  const loaded = createMemo(() => load(props.table, composition()));

  const [waits, setWaits] = createSignal(0);
  // What was on its way when the connection was lost can be taken back again.
  for (const on of [props.client.onWaiting(() => { setWaits((x) => x + 1); }), props.client.onStatus(() => { setWaits((x) => x + 1); })]) onCleanup(on);

  const made = createMemo(() => {
    const { entries, of } = loaded();
    const c = composition();
    const roots = itemRoots(c);
    const root: Shared = { owner: getOwner(), made: new Map() };
    return untrack(() => {
      const byEntry = new Map<Entry, Made>();
      const trees = new Map<Region, ItemTree>();
      const tree = (r: Region): ItemTree => {
        let t = trees.get(r);
        if (t === undefined) {
          t = {
            root: r,
            made: byEntry,
            get me() { return props.client.person; },
            get overlays() { return [...byEntry.values()].flatMap((m) => (m.text === undefined ? [] : [m.text])); },
            get marks() { return props.marks === true; },
            muted: (row) => props.muted(row),
            takeBack: (row) => {
              if (row.waiting === undefined) return null;
              waits();
              return props.client.isUnsent(row.thing) ? () => { props.client.discard(row.thing); } : null;
            },
          };
          trees.set(r, t);
        }
        return t;
      };
      const drawWith = (r: Region) => (row: Row, depth: number, opened = false) => <ItemView tree={tree(r)} row={row} depth={depth} focused={opened || props.focus === row.thing} />;
      const app: App = {
        client: props.client,
        act: (act, args) => answered(props.client.act(act, args)),
        get people() { return props.people; },
        get provide() { return props.commands.provide; },
        get editor() { return editor(); },
        go,
        me: props.client.person,
        get space() { return props.space; },
        get shown() { return props.shown; },
        get focus() { return props.focus; },
        get at() { return props.at; },
        get links() { return props.links; },
        ...cells,
        setting: (key, about) => props.setting(key, about),
        get here() { return props.here; },
        arrange: () => { props.arrange(); },
        style: () => { props.style(); },
        icon: (meaning, label) => props.icon(meaning, label),
        logo: (size) => props.logo(size),
        get page() { return props.page; },
        reveal,
        motion,
        drawItem: drawWith(c.item),
        root,
      };
      const apps = new Map<Region, App>([[c.item, app]]);
      const appOf = (r: Region | undefined): App => {
        if (r === undefined) return app;
        let a = apps.get(r);
        if (a === undefined) {
          a = Object.create(app, { drawItem: { value: drawWith(r) } }) as App;
          apps.set(r, a);
        }
        return a;
      };
      for (const l of entries) byEntry.set(l.entry, l.make(appOf(roots.get(l.entry)), of));
      return byEntry;
    });
  });
  return <Regions layout={composition().layout} made={made()} shown={(key, hidden) => (props.setting(key).get() ?? !hidden) !== false} flags={props.flags} preset={composition().preset} names={loaded().entries.map((l) => l.name)} kind={kindOf(props.space.item)} marks={props.marks === true} />;
}

/** Finds an item drawn in any space on the page, scrolls it into view and marks it for a moment. */
function reveal(item: Key): boolean {
  for (const host of document.querySelectorAll(".space-host")) {
    const el = host.shadowRoot?.querySelector(`article.item[data-id="${CSS.escape(item)}"]`);
    if (!(el instanceof HTMLElement)) continue;
    el.scrollIntoView({ block: "center", behavior: motion.reduced() ? "auto" : "smooth" });
    el.dataset.flash = "";
    setTimeout(() => { delete el.dataset.flash; }, 1600);
    return true;
  }
  return false;
}

/** Runs `make` as if once for a whole page: for what a test or a site makes outside any space. */
export const rooted = <T,>(make: () => T): { value: T; stop: () => void } => createRoot((stop) => ({ value: make(), stop }));
export type { Accessor };
