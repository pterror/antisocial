/**
 * The sites at the made-up domains. A site is a preset composition hosted over spaces of some kind,
 * the URLs that lead into them, its named pages and its mark; it has no behaviour of its own.
 * Everything in a page is the space's modules, drawn in the space's frame. The tools for a space's
 * look and layout open beside it, from the space's own settings; the viewer's theme opens from the
 * browser.
 */
import type { JSX } from "preact";
import { useState } from "preact/hooks";
import type { Json, Outcome } from "../src/actions.ts";
import { encodeComposition, type Composition, type PresetName } from "../src/composition.ts";
import { act, useProjection, useThing, type Session } from "./api.ts";
import type { Commands } from "./commands.ts";
import { editorKeys } from "./keys.ts";
import { Logo, type SiteMark } from "./logos.tsx";
import { beingsIn, titleOf, type Thing } from "./things.ts";
import { Closed, Empty, Show } from "./common.tsx";
import { LookEditor } from "./style/index.ts";
import { compositionOf, Composed, load, useShown, type Here, type Links, type Me } from "./space/compose.tsx";
import type { IconElementFn, IconFn } from "./icons/icons.tsx";
import { Frame, setTheme } from "./space/frame.tsx";
import { FLAT_PLACES, MODULES } from "./space/modules.tsx";
import { CATALOG } from "./space/catalog.ts";
import { LayoutEditor } from "./layout/editor.tsx";
import { useTitle } from "./title.ts";
import { useSettled } from "./space/read.ts";
import { href, siteOf, toUrl, type Route } from "./urls.ts";
import type { MotionSetting } from "./motion/motion.ts";

type SiteRoute = Exclude<Route, { app: "newtab" } | { app: "keys" } | { app: "unknown" } | { app: "search" } | { app: "account" } | { app: "node" }>;

/** Which space a route shows, before anything is loaded: an id, or one of the viewer's own places. */
type Where = { id: string | null } | { mine: "follows" | "notes" | "self" } | { first: string };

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
    named: (name) => (name === "home" ? href("home") : name === "profile" ? href("profile", me) : null),
  });
  switch (r.app) {
    case "home":
      return { preset: "timeline", mark: "quipline", where: { mine: "follows" }, sub: null, focus: null, page: "home", links: quipline, title: () => "Home / Quipline" };
    case "post":
      return { preset: "timeline", mark: "quipline", where: { mine: "follows" }, sub: null, focus: r.id, page: null, links: quipline, title: () => "Post / Quipline" };
    case "profile":
      return { preset: "profile", mark: "quipline", where: { id: r.id }, sub: null, focus: null, page: "profile-of", links: quipline, title: (t) => `${titleOf(t)} / Quipline` };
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
      const photoloop: Plan["links"] = () => ({
        space: () => toUrl({ app: "photos" }),
        sub: () => toUrl({ app: "photos" }),
        focus: () => toUrl({ app: "photos" }),
        up: () => toUrl({ app: "photos" }),
        person: () => null,
        named: (name) => (name === "home" ? toUrl({ app: "photos" }) : null),
      });
      return { preset: "photos", mark: "photoloop", where: { mine: "self" }, sub: null, focus: null, page: "home", links: photoloop, title: () => "Photoloop" };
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
  return { id, name: b?.name ?? "", posts: b?.posts ?? null, follows: b?.follows ?? null, notes: b?.notes ?? null };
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

/** The viewer's prefs thing: their theme, icons, motion, their own compositions and their settings, kept in the core, read only by them. */
export function usePrefs(s: Session): Prefs {
  const me = useThing(s, s.as, 0);
  const id = me.state === "ready" && me.value.typed?.kind === "being" ? me.value.typed.prefs : null;
  const prefs = useThing(s, id, 0);
  const typed = prefs.state === "ready" && prefs.value.typed?.kind === "prefs" ? prefs.value.typed : null;
  // Not ready until both the being and its prefs (if it points at any) have loaded, so nothing reads "no theme" as the theme.
  const ready = me.state === "ready" && (id === null || prefs.state === "ready");
  return { ready, id, theme: typed?.theme ?? "", icons: typed?.icons ?? null, motion: typed?.motion ?? "system", patches: typed?.patches ?? {}, settings: typed?.settings ?? {}, plain: typed?.plain ?? [] };
}

/** Sets a prop on the viewer's prefs, making the prefs thing first if they have none. */
export async function setPref(s: Session, prefs: string | null, prop: "theme" | "icons" | "motion" | "patches" | "settings" | "plain", value: Json): Promise<Outcome> {
  let id = prefs;
  if (id === null) {
    const made = await act(s, { do: "make", kind: "prefs", in: null, props: {}, relations: [], readers: [], writers: [], admins: [], until: null });
    if (!made.ok) return made;
    if (made.made === undefined) return { ok: false, reason: "The node made no place for your preferences." };
    id = made.made;
    const linked = await act(s, { do: "set", scope: s.as, prop: "prefs", value: id });
    if (!linked.ok) return linked;
  }
  return act(s, { do: "set", scope: id, prop, value });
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
  /** The same icons as DOM elements, for the editor's toolbar (CodeMirror draws outside Preact). */
  iconElement: IconElementFn;
  /** The viewer is editing their own theme, opened from the browser. */
  editingTheme: boolean;
  onThemeClose: () => void;
  /** The viewer is arranging the page for themselves, opened from the browser's site information. */
  editingLayout: boolean;
  onLayoutClose: () => void;
}

export function SitePage(props: SitePageProps) {
  const { s } = props;
  const p = plan(props.route);
  const meThing = useThing(s, s.as, 0);
  const me = meOf(meThing.state === "ready" ? meThing.value : null, s.as);
  const prefs = usePrefs(s);
  const first = useProjection(s, "held", "first" in p.where ? { kind: p.where.first } : null, 0);
  const id = "id" in p.where ? p.where.id : "first" in p.where ? (first.state === "ready" ? (first.value.ids[0] ?? null) : null) : p.where.mine === "self" ? s.as : p.where.mine === "follows" ? me.follows : me.notes;
  const space = useThing(s, id, 2);
  const spaceValue = space.state === "ready" && space.value.held ? space.value : null;
  const composition = spaceValue === null || !prefs.ready ? null : compositionOf(spaceValue, p.preset, prefs.patches[spaceValue.id], FLAT_PLACES).composition;
  const target = useShown(MODULES, s, spaceValue, composition, p.sub);
  const ready = meThing.state === "ready" && spaceValue !== null && composition !== null && target.state === "ready" ? { plan: p, me, space: spaceValue, composition, shown: target.value } : null;
  // While the next view loads, the one drawn before stays, whole, so no frame shows a blank or partial page.
  const view = useSettled(ready);
  const loading = meThing.state === "loading" || !prefs.ready || (id === null && first.state === "loading") || (id !== null && space.state === "loading") || (spaceValue !== null && target.state === "loading");
  if (ready === null && !loading) {
    if (meThing.state !== "ready") return <Show load={meThing}>{() => null}</Show>;
    if (id === null) return <Empty>This persona has nothing here yet.</Empty>;
    if (space.state !== "ready" || !space.value.held) return <Show load={space}>{() => <Closed what="space" />}</Show>;
    return <Show load={target}>{() => null}</Show>;
  }
  if (view === null) return <Show load={{ state: "loading" }}>{() => null}</Show>;
  return <Hosted key={view.space.id} {...props} plan={view.plan} me={view.me} space={view.space} composition={view.composition} shown={view.shown} prefs={prefs} />;
}

function Hosted(props: SitePageProps & { plan: Plan; me: Me; space: Thing; composition: Composition; shown: Thing | null; prefs: Prefs }) {
  const { s, plan: p, space, prefs } = props;
  useTitle(p.title(space, s.as));
  const [editing, setEditing] = useState<"look" | "layout" | null>(null);
  const [root, setRoot] = useState<ShadowRoot | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [draft, setDraft] = useState<Composition | null>(null);
  const look = space.typed?.kind === "place" || space.typed?.kind === "being" ? space.typed.look : null;
  const resolved = compositionOf(space, p.preset, prefs.patches[space.id], FLAT_PLACES);
  const composition = draft ?? props.composition;
  const style = look?.style ?? "";
  const mine = space.owner?.id === s.as || space.id === s.as || beingsIn(space).some((b) => b.id === s.as && b.roles.includes("admin"));
  const arranging = editing === "layout" || props.editingLayout;
  const closeLayout = () => {
    setEditing(null);
    props.onLayoutClose();
  };
  // Whether owners' styles are off for this site is the viewer's, per site, set from the browser's site information.
  const plain = prefs.plain.includes(siteOf(props.route)?.host ?? "");
  const logo = (): JSX.Element => <Logo mark={p.mark} size={30} mono />;
  return (
    <div class="hosted" data-editing={editing ?? (props.editingTheme ? "theme" : undefined)}>
      <div class="hosted-body">
        <Frame style={preview ?? style} plain={plain && editing !== "look"} onRoot={setRoot}>
          <Composed
            table={MODULES}
            s={s}
            commands={props.commands}
            me={props.me}
            space={space}
            composition={composition}
            shown={props.shown}
            sub={p.sub}
            focus={p.focus}
            page={p.page === "profile-of" ? (space.id === s.as ? "profile" : null) : p.page}
            links={p.links(space.id, s.as)}
            settings={prefs.settings}
            setSetting={(key, value) => setPref(s, prefs.id, "settings", { ...prefs.settings, [key]: value })}
            here={props.here}
            tools={{ editLook: mine ? () => { setEditing("look"); } : null, editLayout: mine ? () => { setEditing("layout"); } : null }}
            icon={props.icon}
            logo={logo}
            iconElement={props.iconElement}
            marks={arranging}
          />
        </Frame>
        {editing === "look" && root !== null && (
          <LookEditor
            sheet="owner"
            commands={editorKeys(props.commands, props.iconElement)}
            root={root}
            published={style}
            draftKey={`space:${space.id}`}
            preview={setPreview}
            title={`${titleOf(space)}'s look`}
            publish={(css) => act(s, { do: "set", scope: space.id, prop: "style", value: css })}
            onClose={() => { setEditing(null); }}
          />
        )}
        {props.editingTheme && root !== null && (
          <LookEditor
            sheet="theme"
            commands={editorKeys(props.commands, props.iconElement)}
            root={root}
            published={prefs.theme}
            draftKey={`theme:${s.as}`}
            preview={(css) => { setTheme(css ?? prefs.theme); }}
            title="Your theme"
            publish={(css) => setPref(s, prefs.id, "theme", css)}
            onClose={props.onThemeClose}
          />
        )}
        {arranging && root !== null && (
          <LayoutEditor
            key={editing === "layout" ? "everyone" : "mine"}
            root={root}
            initial={editing === "layout" ? resolved.base : resolved.composition}
            check={(c) => [...resolved.problems, ...load(MODULES, c).problems]}
            catalog={CATALOG}
            modes={editing === "layout" ? ["everyone", "mine"] : mine ? ["mine", "everyone"] : ["mine"]}
            title={`Layout of ${titleOf(space) || "this page"}`}
            preview={setDraft}
            save={(mode, c) =>
              mode === "everyone"
                ? act(s, { do: "set", scope: space.id, prop: "composition", value: encodeComposition(c) })
                : setPref(s, prefs.id, "patches", { ...prefs.patches, [space.id]: encodeComposition(c) })
            }
            reset={prefs.patches[space.id] === undefined ? null : () => setPref(s, prefs.id, "patches", Object.fromEntries(Object.entries(prefs.patches).filter(([k]) => k !== space.id)))}
            icon={props.icon}
            onClose={closeLayout}
          />
        )}
      </div>
    </div>
  );
}

