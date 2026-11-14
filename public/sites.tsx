/**
 * The sites at the made-up domains. A site is a preset composition hosted over spaces of some kind,
 * and the URLs that lead into them; it has no behaviour of its own. Everything in a page is the
 * space's modules, drawn in the space's frame, under a bar the page owns.
 */
import { useEffect, useState } from "preact/hooks";
import { useMenu } from "./menu.ts";
import type { Patch, PresetName } from "../src/composition.ts";
import { encodeComposition, encodePatch } from "../src/composition.ts";
import { act, inviteTo, useProjection, useThing, type Session } from "./api.ts";
import type { Commands } from "./commands.ts";
import { editorKeys } from "./keys.ts";
import { titleOf, type Thing } from "./things.ts";
import { Avatar, Closed, Empty, Show } from "./common.tsx";
import { LookEditor } from "./style/index.ts";
import { compositionOf, Composed, type Links, type Me } from "./space/compose.tsx";
import { Frame, setTheme } from "./space/frame.tsx";
import { MODULES } from "./space/modules.tsx";
import { peopleIn } from "./space/people.ts";
import { useTitle } from "./title.ts";
import { href, siteOf, toUrl, type Route } from "./urls.ts";
import { Parts } from "./style/parts.tsx";

type SiteRoute = Exclude<Route, { app: "newtab" } | { app: "keys" } | { app: "unknown" } | { app: "account" } | { app: "node" }>;

/** Which space a route shows, before anything is loaded: an id, or one of the viewer's own places. */
type Where = { id: string | null } | { mine: "follows" | "notes" | "self" } | { first: string };

interface Plan {
  preset: PresetName;
  where: Where;
  sub: string | null;
  focus: string | null;
  links: (space: string) => Links;
  title: (space: Thing, me: string) => string;
}

function plan(r: SiteRoute): Plan {
  const murmur: Plan["links"] = () => ({ space: (id) => href("profile", id), sub: (id) => href("profile", id), focus: (id) => href("post", id), up: () => href("home") });
  switch (r.app) {
    case "home":
      return { preset: "timeline", where: { mine: "follows" }, sub: null, focus: null, links: murmur, title: () => "Home / murmur" };
    case "post":
      return { preset: "timeline", where: { mine: "follows" }, sub: null, focus: r.id, links: murmur, title: () => "Post / murmur" };
    case "profile":
      return { preset: "profile", where: { id: r.id }, sub: null, focus: null, links: murmur, title: (t) => `${titleOf(t)} / murmur` };
    case "chat": {
      const porch: Plan["links"] = (space) => ({
        space: (id) => toUrl(id === "dm" ? { app: "chat", server: null, channel: null } : { app: "chat", server: id, channel: null }),
        sub: (id) => toUrl({ app: "chat", server: r.server === null ? null : space, channel: id }),
        focus: (id) => toUrl({ app: "chat", server: r.server === null ? null : space, channel: id }),
        up: () => toUrl({ app: "chat", server: r.server, channel: null }),
      });
      return r.server === null
        ? { preset: "dms", where: { mine: "self" }, sub: r.channel, focus: null, links: porch, title: () => "Direct messages | porch" }
        : { preset: "server", where: { id: r.server }, sub: r.channel, focus: null, links: porch, title: (t) => `${titleOf(t)} | porch` };
    }
    case "forum": {
      const thicket: Plan["links"] = (space) => ({
        space: (id) => toUrl({ app: "forum", forum: id, post: null }),
        sub: (id) => toUrl({ app: "forum", forum: id, post: null }),
        focus: (id) => toUrl({ app: "forum", forum: space, post: id }),
        up: () => toUrl({ app: "forum", forum: space, post: null }),
      });
      return { preset: "forum", where: r.forum === null ? { first: "community" } : { id: r.forum }, sub: null, focus: r.post, links: thicket, title: (t) => `${titleOf(t)} · thicket` };
    }
    case "photos":
      return { preset: "photos", where: { mine: "self" }, sub: null, focus: null, links: murmur, title: () => "glimpse" };
    case "notes": {
      const loam: Plan["links"] = () => ({ space: () => toUrl({ app: "notes", page: null }), sub: (id) => toUrl({ app: "notes", page: id }), focus: (id) => toUrl({ app: "notes", page: id }), up: () => toUrl({ app: "notes", page: null }) });
      return { preset: "notes", where: { mine: "notes" }, sub: r.page, focus: null, links: loam, title: () => "loam" };
    }
  }
}

function meOf(t: Thing | null, id: string): Me {
  const b = t?.typed?.kind === "being" ? t.typed : null;
  return { id, name: b?.name ?? "", posts: b?.posts ?? null, follows: b?.follows ?? null, notes: b?.notes ?? null };
}

/** The viewer's prefs thing: their theme and patches, kept in the core, read only by them. */
export interface Prefs {
  ready: boolean;
  id: string | null;
  theme: string;
  patches: Record<string, Patch>;
  /** The hosts of the sites where the viewer turned the owners' styles off. */
  plain: readonly string[];
}

export function usePrefs(s: Session): Prefs {
  const me = useThing(s, s.as, 0);
  const id = me.state === "ready" && me.value.typed?.kind === "being" ? me.value.typed.prefs : null;
  const prefs = useThing(s, id, 0);
  const typed = prefs.state === "ready" && prefs.value.typed?.kind === "prefs" ? prefs.value.typed : null;
  const patches: Record<string, Patch> = {};
  for (const [space, p] of Object.entries(typed?.patches ?? {})) patches[space] = p.value;
  // Not ready until both the being and its prefs (if it points at any) have loaded, so nothing reads "no theme" as the theme.
  const ready = me.state === "ready" && (id === null || prefs.state === "ready");
  return { ready, id, theme: typed?.theme ?? "", patches, plain: typed?.plain ?? [] };
}

/** Sets a prop on the viewer's prefs, making the prefs thing first if they have none. */
export async function setPref(s: Session, prefs: string | null, prop: "theme" | "patches" | "plain", value: import("../src/actions.ts").Json): Promise<boolean> {
  let id = prefs;
  if (id === null) {
    const made = await act(s, { do: "make", kind: "prefs", in: null, props: {}, relations: [], readers: [], writers: [], admins: [], until: null });
    if (!made.ok || made.made === undefined) return false;
    id = made.made;
    if (!(await act(s, { do: "set", scope: s.as, prop: "prefs", value: id })).ok) return false;
  }
  return (await act(s, { do: "set", scope: id, prop, value })).ok;
}

/** Turns the owners' styles on every space of the site at `host` on or off for the viewer. */
export function setOwnerStyle(s: Session, prefs: Prefs, host: string, on: boolean): Promise<boolean> {
  const rest = prefs.plain.filter((h) => h !== host);
  return setPref(s, prefs.id, "plain", on ? rest : [...rest, host]);
}

export function SitePage(props: { s: Session; commands: Commands; route: SiteRoute }) {
  const { s } = props;
  const p = plan(props.route);
  const meThing = useThing(s, s.as, 0);
  const me = meOf(meThing.state === "ready" ? meThing.value : null, s.as);
  const prefs = usePrefs(s);
  const host = siteOf(props.route)?.host ?? "";
  const first = useProjection(s, "held", "first" in p.where ? { kind: p.where.first } : null, 0);
  const id = "id" in p.where ? p.where.id : "first" in p.where ? (first.state === "ready" ? (first.value.ids[0] ?? null) : null) : p.where.mine === "self" ? s.as : p.where.mine === "follows" ? me.follows : me.notes;
  const space = useThing(s, id, 2);
  if (meThing.state !== "ready") return <Show load={meThing}>{() => null}</Show>;
  if (id === null) return <Empty>This persona has nothing here yet.</Empty>;
  return (
    <Show load={space}>
      {(t) => (t.held ? <Hosted s={s} commands={props.commands} plan={p} me={me} space={t} patches={prefs.patches} prefsId={prefs.id} theme={prefs.theme} plain={prefs.plain.includes(host)} setPlain={(off) => void setOwnerStyle(s, prefs, host, !off)} /> : <Closed what="space" />)}
    </Show>
  );
}

function Hosted(props: { s: Session; commands: Commands; plan: Plan; me: Me; space: Thing; patches: Record<string, Patch>; prefsId: string | null; theme: string; plain: boolean; setPlain: (off: boolean) => void }) {
  const { s, plan: p, space } = props;
  useTitle(p.title(space, s.as));
  const { plain, setPlain } = props;
  const [editing, setEditing] = useState<"look" | "theme" | "parts" | null>(null);
  const [root, setRoot] = useState<ShadowRoot | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const look = space.typed?.kind === "place" || space.typed?.kind === "being" ? space.typed.look : null;
  const patch = props.patches[space.id] ?? null;
  const composition = compositionOf(space, p.preset, patch);
  const style = look?.style ?? "";
  const mine = space.owner?.id === s.as || space.id === s.as;
  // The node checks again; this only keeps the button from those it would refuse (`holdsAdmin` in src/http.ts).
  const mayInvite = space.typed?.kind !== "being" && (space.roles ?? []).some((r) => r.principal.id === s.as && r.roles.includes("admin"));
  const styledBy = space.typed?.kind === "being" ? space.typed.name : (space.owner?.name ?? "");
  const savePatch = (next: Patch | null) => {
    const all: Record<string, import("../src/actions.ts").Json> = {};
    for (const [k, v] of Object.entries(props.patches)) if (k !== space.id) all[k] = encodePatch(v);
    if (next !== null) all[space.id] = encodePatch(next);
    void setPref(s, props.prefsId, "patches", all);
  };
  return (
    <div class="hosted" data-editing={editing ?? undefined}>
      <div class="space-bar" role="toolbar" aria-label="This space">
        <span class="space-bar-name">
          <Avatar id={space.id} name={titleOf(space) || peopleIn(space, s.as)} size={18} />
          {composition.preset}
          {patch !== null && <span class="space-bar-note"> · your parts</span>}
        </span>
        {style.trim() !== "" && (
          <span class="space-bar-styled">
            styled by <b>{styledBy}</b>
            <button type="button" class="space-bar-plain" aria-pressed={plain} onClick={() => { setPlain(!plain); }}>
              {plain ? "Show their style" : "Without their style"}
            </button>
          </span>
        )}
        <button type="button" class="space-bar-parts" data-tool="parts" aria-pressed={editing === "parts"} onClick={() => { setEditing(editing === "parts" ? null : "parts"); }}>
          Parts
        </button>
        <button type="button" class="space-bar-theme" data-tool="theme" aria-pressed={editing === "theme"} onClick={() => { setEditing(editing === "theme" ? null : "theme"); }}>
          My theme
        </button>
        {mayInvite && <InvitePeople s={s} space={space} name={titleOf(space) || peopleIn(space, s.as)} />}
        {mine && (
          <button type="button" class="space-bar-customise" data-tool="look" aria-pressed={editing === "look"} onClick={() => { setEditing(editing === "look" ? null : "look"); }}>
            Customise look
          </button>
        )}
      </div>
      <div class="hosted-body">
        <Frame style={preview ?? style} plain={plain && editing !== "look"} onRoot={setRoot}>
          <Composed table={MODULES} s={s} commands={props.commands} me={props.me} space={space} composition={composition} sub={p.sub} focus={p.focus} links={p.links(space.id)} />
        </Frame>
        {editing === "look" && root !== null && (
          <LookEditor
            sheet="owner"
            commands={editorKeys(props.commands)}
            root={root}
            published={style}
            draftKey={`space:${space.id}`}
            preview={setPreview}
            title={`${titleOf(space)}'s look`}
            publish={(css) => act(s, { do: "set", scope: space.id, prop: "style", value: css }).then((o) => o.ok)}
            onClose={() => { setEditing(null); }}
          />
        )}
        {editing === "theme" && root !== null && (
          <LookEditor
            sheet="theme"
            commands={editorKeys(props.commands)}
            root={root}
            published={props.theme}
            draftKey={`theme:${s.as}`}
            preview={(css) => { setTheme(css ?? props.theme); }}
            title="Your theme"
            publish={(css) => setPref(s, props.prefsId, "theme", css)}
            onClose={() => { setEditing(null); }}
          />
        )}
        {editing === "parts" && (
          <Parts
            names={Object.keys(MODULES)}
            base={compositionOf(space, p.preset, null)}
            composition={composition}
            patch={patch}
            canShare={mine}
            onPatch={savePatch}
            onShare={(c) => void act(s, { do: "set", scope: space.id, prop: "composition", value: encodeComposition(c) })}
            onClose={() => { setEditing(null); }}
          />
        )}
      </div>
    </div>
  );
}

/** "Invite people", as a server's or group's invite button is on chat platforms: a link to copy, with how long it lasts. */
function InvitePeople(props: { s: Session; space: Thing; name: string }) {
  const menu = useMenu<HTMLButtonElement, HTMLDivElement>();
  const [made, setMade] = useState<{ link: string; lasts: number } | { reason: string } | null>(null);
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  useEffect(() => {
    if (!menu.open) return;
    setCopied(null);
    if (made !== null) return;
    void inviteTo(props.s, props.space.id).then((r) => {
      setMade(r.ok ? { link: r.link, lasts: r.lasts } : { reason: r.reason });
    });
  }, [menu.open]);
  const days = made !== null && "lasts" in made ? Math.round(made.lasts / 86_400_000) : 0;
  return (
    <>
      <button ref={menu.button} type="button" class="space-bar-invite" data-tool="invite" aria-haspopup="dialog" aria-expanded={menu.open} onClick={menu.toggle}>
        Invite people
      </button>
      <div ref={menu.panel} class="space-invite" popover="manual" role="dialog" aria-label={`Invite people to ${props.name}`} tabIndex={-1}>
        {menu.open && (
          <>
            <b>Invite people to {props.name}</b>
            {made === null && <span class="loading">Making a link…</span>}
            {made !== null && "reason" in made && <span class="problem" role="alert">{made.reason}</span>}
            {made !== null && "link" in made && (
              <>
                <span class="space-invite-row">
                  <input class="space-invite-link" readOnly value={made.link} onFocus={(e) => { e.currentTarget.select(); }} />
                  <button type="button" onClick={() => { void navigator.clipboard.writeText(made.link).then(() => { setCopied("yes"); }, () => { setCopied("no"); }); }}>
                    {copied === "yes" ? "Copied" : "Copy"}
                  </button>
                </span>
                {copied === "no" && <span class="problem" role="alert">This browser didn't let the page copy. Select the link and copy it yourself.</span>}
                <p class="space-invite-note">
                  Works once and expires in {days} {days === 1 ? "day" : "days"}. Whoever opens it gets an account on this node if they need one, and joins {props.name}.
                </p>
              </>
            )}
          </>
        )}
      </div>
    </>
  );
}
