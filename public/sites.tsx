/**
 * The sites at the made-up domains. A site is a preset composition hosted over spaces of some kind,
 * the URLs that lead into them, its named pages and its mark; it has no behaviour of its own.
 * Everything in a page is the space's modules, drawn in the space's frame. The tools for a space's
 * look and layout open beside it, from the space's own settings; the viewer's theme opens from the
 * browser.
 */
import { createEffect, createMemo, createSignal, Match, Show, Switch, type Accessor, type JSX } from "solid-js";
import type { Json, Outcome } from "../src/actions.ts";
import { encodeComposition, type Composition, type PresetName } from "../src/composition.ts";
import { sheetAttachments, sheetOf, stylePropOf, type Attach } from "../src/kinds.ts";
import { act, createProjection, createThing, type Session } from "./api.ts";
import type { Commands } from "./commands.ts";
import { editorKeys } from "./keys.ts";
import { Logo, type SiteMark } from "./logos.tsx";
import { beingsIn, titleOf, type Thing } from "./things.ts";
import { Closed, Empty, Ready, Skeleton } from "./common.tsx";
import { LookEditor } from "./style/index.ts";
import { compositionOf, Composed, createShown, load, type Here, type Links, type Me } from "./space/compose.tsx";
import type { IconElementFn, IconFn } from "./icons/icons.tsx";
import { Frame, setTheme } from "./space/frame.tsx";
import { FLAT_PLACES, MODULES } from "./space/modules.tsx";
import { CATALOG } from "./space/catalog.ts";
import { LayoutEditor } from "./layout/editor.tsx";
import { useTitle } from "./title.ts";
import { createSettled, readyValue } from "./space/read.ts";
import { href, siteOf, toUrl, type Route } from "./urls.ts";
import type { MotionSetting } from "./motion/motion.ts";

type SiteRoute = Exclude<Route, { app: "newtab" } | { app: "keys" } | { app: "unknown" } | { app: "search" } | { app: "account" } | { app: "node" }>;

/** Which space a route shows, before anything is loaded: an id, or one of the viewer's own places. */
type Where = { id: string | null } | { mine: "notes" | "self" } | { first: string };

interface Plan {
  preset: PresetName;
  mark: SiteMark;
  where: Where;
  sub: string | null;
  focus: string | null;
  /** Which of the site's named pages this is. */
  page: string | null;
  links: (space: string, me: string) => Links;
  title: (space: Thing, me: string) => string;
}

function plan(r: SiteRoute): Plan {
  const quipline: Plan["links"] = (_space, me) => ({
    space: (id) => href("profile", id),
    sub: (id) => href("profile", id),
    focus: (id) => href("post", id),
    up: () => href("home"),
    person: (id) => href("profile", id),
    named: (name) => (name === "home" ? href("home") : name === "profile" ? href("profile", me) : name === "explore" || name === "notifications" || name === "messages" || name === "bookmarks" || name === "lists" || name === "settings" ? toUrl({ app: "quipline", page: name, sub: null }) : null),
  });
  switch (r.app) {
    case "home":
      return { preset: "timeline", mark: "quipline", where: { mine: "self" }, sub: null, focus: null, page: "home", links: quipline, title: () => "Home / Quipline" };
    case "post":
      return { preset: "timeline", mark: "quipline", where: { mine: "self" }, sub: null, focus: r.id, page: null, links: quipline, title: () => "Post / Quipline" };
    case "profile":
      return { preset: "profile", mark: "quipline", where: { id: r.id }, sub: null, focus: null, page: "profile-of", links: quipline, title: (t) => `${titleOf(t)} / Quipline` };
    case "quipline": {
      const titles = { explore: "Explore", notifications: "Notifications", messages: "Messages", bookmarks: "Bookmarks", lists: "Lists", settings: "Settings" } as const;
      const page = r.page;
      // Messages lead to a conversation within the page, and Lists to a list; every other link leads where it does on Quipline.
      const links: Plan["links"] = (space, me) => ({ ...quipline(space, me), sub: (id) => (page === "messages" || page === "lists" ? toUrl({ app: "quipline", page, sub: id }) : href("profile", id)) });
      // A list is the space its page shows.
      if (page === "lists" && r.sub !== null) return { preset: page, mark: "quipline", where: { id: r.sub }, sub: null, focus: null, page, links, title: (t) => `${titleOf(t)} / Quipline` };
      return { preset: page, mark: "quipline", where: { mine: "self" }, sub: r.sub, focus: null, page, links, title: () => `${titles[page]} / Quipline` };
    }
    case "chat": {
      const roomful: Plan["links"] = (space) => ({
        space: (id) => toUrl(id === "dm" ? { app: "chat", server: null, channel: null } : { app: "chat", server: id, channel: null }),
        sub: (id) => toUrl({ app: "chat", server: r.server === null ? null : space, channel: id }),
        focus: (id) => toUrl({ app: "chat", server: r.server === null ? null : space, channel: id }),
        up: () => toUrl({ app: "chat", server: r.server, channel: null }),
        person: () => null,
        named: (name) => (name === "home" ? toUrl({ app: "chat", server: null, channel: null }) : null),
      });
      return r.server === null
        ? { preset: "dms", mark: "roomful", where: { mine: "self" }, sub: r.channel, focus: null, page: "home", links: roomful, title: () => "Direct messages | Roomful" }
        : { preset: "server", mark: "roomful", where: { id: r.server }, sub: r.channel, focus: null, page: null, links: roomful, title: (t) => `${titleOf(t)} | Roomful` };
    }
    case "forum": {
      const threadhouse: Plan["links"] = (space) => ({
        space: (id) => toUrl({ app: "forum", forum: id, post: null }),
        sub: (id) => toUrl({ app: "forum", forum: id, post: null }),
        focus: (id) => toUrl({ app: "forum", forum: space, post: id }),
        up: () => toUrl({ app: "forum", forum: space, post: null }),
        person: () => null,
        named: (name) => (name === "home" ? toUrl({ app: "forum", forum: null, post: null }) : null),
      });
      return { preset: "forum", mark: "threadhouse", where: r.forum === null ? { first: "community" } : { id: r.forum }, sub: null, focus: r.post, page: null, links: threadhouse, title: (t) => `${titleOf(t)} · Threadhouse` };
    }
    case "photos": {
      const photoloop: Plan["links"] = (_space, me) => ({
        space: () => toUrl({ app: "photos", who: null }),
        sub: () => toUrl({ app: "photos", who: null }),
        focus: () => toUrl({ app: "photos", who: null }),
        up: () => toUrl({ app: "photos", who: r.who }),
        person: (id) => toUrl({ app: "photos", who: id }),
        named: (name) => (name === "home" ? toUrl({ app: "photos", who: null }) : name === "profile" ? toUrl({ app: "photos", who: me }) : name === "settings" ? toUrl({ app: "photos", who: null, page: "settings" }) : null),
      });
      if (r.page === "settings") return { preset: "photo-settings", mark: "photoloop", where: { mine: "self" }, sub: null, focus: null, page: "settings", links: photoloop, title: () => "Settings • Photoloop" };
      return r.who === null
        ? { preset: "photos", mark: "photoloop", where: { mine: "self" }, sub: null, focus: null, page: "home", links: photoloop, title: () => "Photoloop" }
        : { preset: "photo-profile", mark: "photoloop", where: { id: r.who }, sub: null, focus: null, page: "profile-of", links: photoloop, title: (t) => `${titleOf(t)} • Photoloop photos` };
    }
    case "notes": {
      const jotter: Plan["links"] = () => ({
        space: () => toUrl({ app: "notes", page: null }),
        sub: (id) => toUrl({ app: "notes", page: id }),
        focus: (id) => toUrl({ app: "notes", page: id }),
        up: () => toUrl({ app: "notes", page: null }),
        person: () => null,
        named: (name) => (name === "home" ? toUrl({ app: "notes", page: null }) : null),
      });
      return { preset: "notes", mark: "jotter", where: { mine: "notes" }, sub: r.page, focus: null, page: null, links: jotter, title: () => "Jotter" };
    }
  }
}

function meOf(t: Thing | null, id: string): Me {
  const b = t?.typed?.kind === "being" ? t.typed : null;
  return { id, name: t?.name ?? b?.name ?? "", posts: b?.posts ?? null, follows: b?.follows ?? null, notes: b?.notes ?? null };
}

export interface Prefs {
  ready: boolean;
  id: string | null;
  theme: string;
  /** The icon sets the viewer chose, in fallback order; null for the default. */
  icons: readonly string[] | null;
  motion: MotionSetting;
  /** The viewer's own composition of each space they keep one for, undecoded. */
  patches: Readonly<Record<string, Json>>;
  settings: Readonly<Record<string, Json>>;
  /** The hosts of the sites where the viewer turned the owners' styles off. */
  plain: readonly string[];
}

/** Sets a prop on the viewer's prefs, making the prefs thing first if they have none. */
export async function setPref(s: Session, prefs: string | null, prop: string, value: Json): Promise<Outcome & { prefs?: string }> {
  let id = prefs;
  if (id === null) {
    const made = await act(s, { do: "make", kind: "prefs", in: null, props: {}, relations: [], readers: [], writers: [], admins: [], until: null });
    if (!made.ok) return made;
    if (made.made === undefined) return { ok: false, reason: "The node made no place for your preferences." };
    id = made.made;
    const linked = await act(s, { do: "set", scope: s.as, prop: "prefs", value: id });
    if (!linked.ok) return linked;
  }
  const out = await act(s, { do: "set", scope: id, prop, value });
  return out.ok ? { ...out, prefs: id } : out;
}

/** Turns the owners' styles on every space of the site at `host` on or off for the viewer. */
export function setOwnerStyle(s: Session, prefs: Prefs, host: string, on: boolean): Promise<Outcome> {
  const rest = prefs.plain.filter((h) => h !== host);
  return setPref(s, prefs.id, "plain", on ? rest : [...rest, host]);
}

export interface SitePageProps {
  s: Session;
  commands: Commands;
  route: SiteRoute;
  here: Here;
  icon: IconFn;
  /** The same icons as DOM elements, for the editor's toolbar (CodeMirror draws outside Solid). */
  iconElement: IconElementFn;
  /** The viewer is editing their own theme, opened from the browser. */
  editingTheme: boolean;
  onThemeClose: () => void;
  /** The viewer is arranging the page for themselves, opened from the browser's site information. */
  editingLayout: boolean;
  onLayoutClose: () => void;
}

/** The viewer's prefs thing: their theme, icons, motion, their own compositions and their settings, kept in the core, read only by them. */
export function createPrefs(s: Accessor<Session>): Accessor<Prefs> {
  const me = createThing(s, () => s().as, 0);
  const id = () => {
    const m = me();
    return m.state === "ready" && m.value.typed?.kind === "being" ? m.value.typed.prefs : null;
  };
  const prefs = createThing(s, id, 0);
  return () => {
    const p = prefs();
    const typed = p.state === "ready" && p.value.typed?.kind === "prefs" ? p.value.typed : null;
    // Not ready until both the being and its prefs (if it points at any) have loaded, so nothing reads "no theme" as the theme.
    const ready = me().state === "ready" && (id() === null || p.state === "ready");
    return { ready, id: id(), theme: typed?.theme ?? "", icons: typed?.icons ?? null, motion: typed?.motion ?? "system", patches: typed?.patches ?? {}, settings: typed?.settings ?? {}, plain: typed?.plain ?? [] };
  };
}

/** Where a person's own composition of a space is kept, for pages of one preset: a profile and the notifications page over the same being are arranged apart. */
const patchKey = (space: string, preset: string) => `${space}#${preset}`;

/** A person's own composition of a space for pages of `preset`; one kept by the space alone is from before pages were told apart. */
const ownOf = (patches: Readonly<Record<string, Json>>, space: string, preset: string): Json | undefined => patches[patchKey(space, preset)] ?? patches[space];

/** Two values that are the same JSON: a composition decoded again from the same stored text is the same composition. */
const sameJson = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

interface View {
  plan: Plan;
  me: Me;
  space: Thing;
  composition: Composition;
  shown: Thing | null;
}

export function SitePage(props: SitePageProps) {
  const s = () => props.s;
  const p = createMemo(() => plan(props.route));
  const meThing = createThing(s, () => props.s.as, 0);
  const me = () => meOf(readyValue(meThing()), props.s.as);
  const prefs = createPrefs(s);
  const first = createProjection(s, "held", () => {
    const w = p().where;
    return "first" in w ? { kind: w.first } : null;
  }, 0);
  const id = createMemo(() => {
    const w = p().where;
    if ("id" in w) return w.id;
    if ("first" in w) {
      const f = first();
      return f.state === "ready" ? (f.value.ids[0] ?? null) : null;
    }
    return w.mine === "self" ? props.s.as : me().notes;
  });
  const space = createThing(s, id, 2);
  const spaceValue = () => {
    const sp = space();
    return sp.state === "ready" && sp.value.held ? sp.value : null;
  };
  const composition = createMemo<Composition | null>(
    () => {
      const sv = spaceValue();
      const pr = prefs();
      return sv === null || !pr.ready ? null : compositionOf(sv, p().preset, ownOf(pr.patches, sv.id, p().preset), FLAT_PLACES).composition;
    },
    null,
    { equals: sameJson },
  );
  const target = createShown(MODULES, s, spaceValue, composition, () => p().sub);
  const ready = createMemo<View | null>(() => {
    const sv = spaceValue();
    const c = composition();
    const t = target();
    return meThing().state === "ready" && sv !== null && c !== null && t.state === "ready" ? { plan: p(), me: me(), space: sv, composition: c, shown: t.value } : null;
  });
  // While the next view loads, the one drawn before stays, whole, so no frame shows a blank or partial page.
  const view = createSettled(ready);
  const loading = () => meThing().state === "loading" || !prefs().ready || (id() === null && first().state === "loading") || (id() !== null && space().state === "loading") || (spaceValue() !== null && target().state === "loading");
  const failed = () => ready() === null && !loading();
  const v = (): View => {
    const held = view();
    if (held === null) throw new Error("a view is drawn only once there is one");
    return held;
  };
  return (
    <Switch
      fallback={
        <Show when={view()?.space.id} keyed>
          <Hosted {...props} plan={v().plan} me={v().me} space={v().space} composition={v().composition} shown={v().shown} prefs={prefs()} />
        </Show>
      }
    >
      <Match when={failed() && meThing().state !== "ready"}>
        <Ready load={meThing()}>{() => null}</Ready>
      </Match>
      <Match when={failed() && id() === null}>
        <Empty>This persona has nothing here yet.</Empty>
      </Match>
      <Match when={failed() && spaceValue() === null}>
        <Ready load={space()}>{() => <Closed what="space" />}</Ready>
      </Match>
      <Match when={failed()}>
        <Ready load={target()}>{() => null}</Ready>
      </Match>
      <Match when={view() === null}>
        <Skeleton />
      </Match>
    </Switch>
  );
}

function Hosted(props: SitePageProps & View & { prefs: Prefs }) {
  const s = () => props.s;
  useTitle(() => props.plan.title(props.space, props.s.as));
  const [editing, setEditing] = createSignal<"look" | "layout" | null>(null);
  const [root, setRoot] = createSignal<ShadowRoot | null>(null);
  const [preview, setPreview] = createSignal<string | null>(null);
  const [draft, setDraft] = createSignal<Composition | null>(null);
  const look = () => (props.space.typed?.kind === "place" || props.space.typed?.kind === "being" ? props.space.typed.look : null);
  const resolved = createMemo(() => compositionOf(props.space, props.plan.preset, ownOf(props.prefs.patches, props.space.id, props.plan.preset), FLAT_PLACES));
  const ownKey = () => patchKey(props.space.id, props.plan.preset);
  const composition = () => draft() ?? props.composition;
  const site = () => siteOf(props.route);
  const attachments = () => sheetAttachments(site()?.host ?? null, props.plan.preset);
  // What the owner's look editor edits, by what it's attached to, of the page shown now: the page, unless they choose the site or the whole space.
  const [attachTo, setAttachTo] = createSignal<Attach["to"]>("page");
  const attach = (): Attach => attachments().find((a) => a.to === attachTo()) ?? { to: "page", preset: props.plan.preset };
  const styles = () => {
    const l = look();
    const editing = stylePropOf(attach());
    const p = preview();
    return l === null ? [] : attachments().map((a) => (p !== null && stylePropOf(a) === editing ? p : sheetOf(l, a)));
  };
  const attached = () => {
    const l = look();
    return l === null ? "" : sheetOf(l, attach());
  };
  const attachLabel = (a: Attach) => (a.to === "space" ? "Everywhere" : a.to === "site" ? `All of ${site()?.name ?? "this site"}` : "This page");
  const mine = () => props.space.owner?.id === props.s.as || props.space.id === props.s.as || beingsIn(props.space).some((b) => b.id === props.s.as && b.roles.includes("admin"));
  const arranging = () => (editing() === "layout" ? "everyone" : props.editingLayout ? "mine" : null);
  const closeLayout = () => {
    setEditing(null);
    props.onLayoutClose();
  };
  // Whether owners' styles are off for this site is the viewer's, per site, set from the browser's site information.
  const plain = () => props.prefs.plain.includes(site()?.host ?? "");
  const logo = (): JSX.Element => <Logo mark={props.plan.mark} size={30} mono />;
  const links = createMemo(() => props.plan.links(props.space.id, props.s.as));
  // Writes to the prefs thing go one after another, so the first makes it and the rest use it; settings are one prop, so each write is over the ones before it.
  let pending: Record<string, Json> = {};
  let queue: Promise<unknown> = Promise.resolve();
  let madePrefs: string | null = null;
  createEffect(() => {
    const now = props.prefs.settings;
    pending = Object.fromEntries(Object.entries(pending).filter(([k, v]) => !sameJson(now[k], v)));
  });
  const write = (prop: string, value: () => Json): Promise<Outcome> => {
    const next = queue.then(async () => {
      const id = props.prefs.id ?? madePrefs;
      const out = await setPref(s(), id, prop, value());
      if (out.ok && id === null) madePrefs = out.prefs ?? null;
      return out;
    });
    queue = next;
    return next;
  };
  const setSetting = (key: string, value: Json): Promise<Outcome> => {
    pending = { ...pending, [key]: value };
    return write("settings", () => ({ ...props.prefs.settings, ...pending }));
  };
  const keep = (prop: string, value: Json): Promise<Outcome> => write(prop, () => value);
  return (
    <div class="hosted" data-editing={editing() ?? (props.editingTheme ? "theme" : undefined)}>
      <div class="hosted-body">
        <Frame site={props.plan.mark} styles={styles()} plain={plain() && editing() !== "look"} onRoot={setRoot}>
          <Composed
            table={MODULES}
            s={props.s}
            commands={props.commands}
            me={props.me}
            space={props.space}
            composition={composition()}
            shown={props.shown}
            sub={props.plan.sub}
            focus={props.plan.focus}
            page={props.plan.page === "profile-of" ? (props.space.id === props.s.as ? "profile" : null) : props.plan.page}
            links={links()}
            settings={props.prefs.settings}
            setSetting={setSetting}
            keep={keep}
            here={props.here}
            tools={{ editLook: mine() ? () => { setEditing("look"); } : null, editLayout: mine() ? () => { setEditing("layout"); } : null }}
            icon={props.icon}
            logo={logo}
            iconElement={props.iconElement}
            marks={arranging() !== null}
          />
        </Frame>
        <Show when={editing() === "look" ? root() : null}>
          {(r) => (
            <Show when={stylePropOf(attach())} keyed>
              {(prop) => (
                <LookEditor
                  sheet="owner"
                  commands={editorKeys(props.commands, props.iconElement)}
                  root={r()}
                  published={attached()}
                  draftKey={`space:${props.space.id}#${prop}`}
                  preview={setPreview}
                  title={`${titleOf(props.space)}'s look`}
                  attach={{ value: prop, options: attachments().map((a) => ({ key: stylePropOf(a), label: attachLabel(a) })), onChange: (k) => { const a = attachments().find((x) => stylePropOf(x) === k); if (a !== undefined) setAttachTo(a.to); } }}
                  publish={(css) => act(s(), { do: "set", scope: props.space.id, prop, value: css })}
                  onClose={() => { setEditing(null); }}
                />
              )}
            </Show>
          )}
        </Show>
        <Show when={props.editingTheme ? root() : null}>
          {(r) => (
            <LookEditor
              sheet="theme"
              commands={editorKeys(props.commands, props.iconElement)}
              root={r()}
              published={props.prefs.theme}
              draftKey={`theme:${props.s.as}`}
              preview={(css) => { setTheme(css ?? props.prefs.theme); }}
              title="Your theme"
              publish={(css) => setPref(s(), props.prefs.id, "theme", css)}
              onClose={props.onThemeClose}
            />
          )}
        </Show>
        <Show when={root()}>
          {(r) => (
            <Show when={arranging()} keyed>
              {(mode) => (
                <LayoutEditor
                  root={r()}
                  initial={mode === "everyone" ? resolved().base : resolved().composition}
                  check={(c) => [...resolved().problems, ...load(MODULES, c).problems]}
                  catalog={CATALOG}
                  modes={mode === "everyone" ? ["everyone", "mine"] : mine() ? ["mine", "everyone"] : ["mine"]}
                  title={`Layout of ${titleOf(props.space) || "this page"}`}
                  preview={setDraft}
                  save={(m, c) =>
                    m === "everyone"
                      ? act(s(), { do: "set", scope: props.space.id, prop: "composition", value: encodeComposition(c) })
                      : setPref(s(), props.prefs.id, "patches", { ...props.prefs.patches, [ownKey()]: encodeComposition(c) })
                  }
                  reset={ownOf(props.prefs.patches, props.space.id, props.plan.preset) === undefined ? null : () => setPref(s(), props.prefs.id, "patches", Object.fromEntries(Object.entries(props.prefs.patches).filter(([k]) => k !== props.space.id && k !== ownKey())))}
                  icon={props.icon}
                  onClose={closeLayout}
                />
              )}
            </Show>
          )}
        </Show>
      </div>
    </div>
  );
}
