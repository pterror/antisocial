/** One page of a site: its space found, its composition drawn in the space's frame, and the tools for a look and a layout beside it. */
import { createEffect, createMemo, createSignal, Match, Show, Switch, untrack, type JSX } from "solid-js";
import modules from "ui:modules";
import { NOBODY, type Client, type Json, type Key, type Row } from "../client/index.ts";
import type { Commands } from "../public/commands.ts";
import { Closed, Empty, Ready, Skeleton } from "../public/common.tsx";
import type { IconElementFn, IconFn } from "../public/icons/icons.tsx";
import { editorKeys } from "../public/keys.ts";
import { LayoutEditor, type Mode } from "../public/layout/editor.tsx";
import { Logo } from "../public/logos.tsx";
import type { Described } from "../public/space/catalog.ts";
import { Frame, setTheme } from "../public/space/frame.tsx";
import { createSettled } from "../public/space/read.ts";
import { LookEditor } from "../public/style/index.ts";
import { useTitle } from "../public/title.ts";
import { withInner, type Composition, type Decoded } from "../src/composition.ts";
import { answered, Composed, load, type App } from "./compose.tsx";
import { between, called } from "./item.ts";
import { changesBetween, changesIn, laidOut, partsOf, withChanges, type PartRow } from "./layout.ts";
import { createThing, createView, loadedOf } from "./live.ts";
import type { People } from "./people.ts";
import type { Settings } from "./settings.ts";
import { createUnheard } from "./parts/unheard.ts";
import type { Plan, Site } from "./site.ts";

export interface PageProps {
  client: Client;
  people: People;
  settings: Settings;
  commands: Commands;
  site: Site;
  plan: Plan;
  here: App["here"];
  /** Null for somebody who's signed in. */
  signIn: (() => void) | null;
  icon: IconFn;
  /** The same icons as DOM elements, for the editor's toolbar (CodeMirror draws outside Solid). */
  iconElement: IconElementFn;
  /** The viewer is editing their own theme, opened from the browser. */
  editingTheme: boolean;
  onThemeClose: () => void;
  /** The viewer is arranging the page for themselves, opened from the browser's site information. */
  editingLayout: boolean;
  onLayout: (editing: boolean) => void;
}

const CATALOG: Readonly<Record<string, Described>> = Object.fromEntries(Object.entries(modules).flatMap(([name, m]) => (m.about === undefined ? [] : [[name, m.about]])));

const sameJson = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

interface Drawing {
  plan: Plan;
  /** The page as the space's owner has it for everybody. */
  laid: Decoded<Composition>;
  space: Row;
  shown: Row | null;
}

/** What a visitor's page is of: somebody who isn't anybody. */
const VISITOR: Row = { thing: NOBODY, pos: 0, item: { author: null, made_at: "", is: { named: { name: "" } } } };

export function Page(props: PageProps) {
  const mine = createView<{ place: Key; kinds: readonly string[] }>(props.client, () => (typeof props.plan.space !== "string" && "first" in props.plan.space ? { view: "my_places" } : null));
  /** Null where there's none: the setting that would hold it hasn't, or they're in none. Undefined while it isn't known yet. */
  const spaceId = createMemo((): Key | null | undefined => {
    const { space } = props.plan;
    if (typeof space === "string") return space === "me" ? props.client.person : space;
    if ("first" in space) return mine.rows().find((p) => p.kinds.includes(space.first))?.place ?? (mine.current() || mine.refused() !== null ? null : undefined);
    const held = props.settings.of(space.setting).get();
    return typeof held === "string" ? held : null;
  });
  const own = () => props.plan.space === "me" || typeof props.plan.space !== "string";
  const visiting = () => props.plan.visitors === true && spaceId() === NOBODY;
  const asked = createThing(props.client, () => (visiting() ? null : (spaceId() ?? null)));
  const space = { live: asked.live, thing: () => (visiting() ? VISITOR : asked.thing()) };
  const first = createMemo(() => {
    const { first, shown } = props.plan;
    const space = spaceId();
    return shown !== null || first === undefined || space == null ? null : first(space, { client: props.client, setting: (key, about) => props.settings.of(key, about).get() });
  });
  /** Undefined while it isn't known yet. */
  const shownId = createMemo((): Key | null | undefined => props.plan.shown ?? (first() === null ? null : first()?.()));
  const shown = createThing(props.client, () => shownId() ?? null);
  /** A page of the viewer's own (`me`) nobody else sees, so there's nothing of it for everybody. */
  const layout = createView<PartRow>(props.client, () => { const place = spaceId(); return place == null || props.plan.space === "me" ? null : { view: "layout", args: { place } }; });
  const settled = (v: { refused: () => unknown; ready: () => boolean }) => v.ready() || v.refused() !== null;
  const next = createMemo<Drawing | null>(() => {
    const s = space.thing();
    const id = shownId();
    if (s?.item === undefined || id === undefined || !props.settings.ready() || (props.plan.space !== "me" && !settled(layout))) return null;
    const laid = laidOut(props.plan.composition, layout.rows());
    if (id === null) return { plan: props.plan, laid, space: s, shown: null };
    if (!settled(shown.live)) return null;
    // One that's refused, or that isn't there, is drawn around: its parts say it's closed.
    return { plan: props.plan, laid, space: s, shown: shown.thing() ?? { thing: id, pos: 0 } };
  });
  // While the next view loads, the one drawn before stays, whole, so no frame shows a blank or partial page.
  const drawn = createSettled(next);
  return (
    <Switch fallback={<Skeleton />}>
      <Match when={spaceId() === null && props.settings.ready()}>
        <Show when={props.signIn} fallback={<div class="unreachable"><Empty>This persona has nothing here yet.</Empty></div>}>{(signIn) => <SignIn signIn={signIn()} />}</Show>
      </Match>
      <Match when={next() === null && settled(space.live) && space.thing()?.item === undefined}>
        <Ready load={loadedOf(space.live, () => null)}>{() => (
          // What's a visitor's own is there once they're somebody.
          <Show when={own() ? props.signIn : null} fallback={<Closed what="space" />}>{(signIn) => <SignIn signIn={signIn()} />}</Show>
        )}</Ready>
      </Match>
      <Match when={drawn()?.space.thing} keyed>
        <Show when={untrack(drawn)}>{(first) => <Hosted {...props} drawing={first()} latest={() => drawn()} />}</Show>
      </Match>
    </Switch>
  );
}

function SignIn(props: { signIn: () => void }) {
  return <div class="unreachable"><p>Sign in to see this page.</p><button type="button" class="primary" onClick={() => { props.signIn(); }}>Sign in</button></div>;
}

function Hosted(props: PageProps & { drawing: Drawing; latest: () => Drawing | null }) {
  const now = () => props.latest() ?? props.drawing;
  const plan = () => now().plan;
  const space = () => now().space;
  const links = createMemo(() => { const { links } = plan(); return typeof links === "function" ? links(space().thing) : links; });
  const shown = () => now().shown;
  const nameOf = (r: Row | null): string => {
    if (r === null) return "";
    const name = called(r.item);
    return name !== "" ? name : between(r.item).filter((p) => p !== props.client.person).map((p) => props.people.who(p).name).join(", ");
  };
  useTitle(() => plan().title(nameOf(space()), nameOf(shown())));
  const [root, setRoot] = createSignal<ShadowRoot | null>(null);
  const [draft, setDraft] = createSignal<Composition | null>(null);
  const own = () => props.settings.of(`layout.${plan().preset}`, space().thing);
  /** For everybody, and as the viewer has it. */
  const laid = createMemo(() => now().laid, undefined, { equals: sameJson });
  const resolved = createMemo(() => { const { value, problems } = withChanges(laid().value, changesIn(own().get(), plan().composition)); return { value, problems: [...laid().problems, ...problems] }; }, undefined, { equals: sameJson });
  const composition = createMemo(() => {
    const c = draft() ?? resolved().value;
    const s = shown();
    const inner = s === null ? null : (plan().inner?.(s) ?? null);
    return inner === null ? c : withInner(c, inner);
  }, undefined, { equals: sameJson });
  /** How the space's owner has everyone see it. */
  const sheets = createView<{ name: string; css: string }>(props.client, () => ({ view: "facts", args: { thing: space().thing, fact: "sheet" } }));
  const [styling, setStyling] = createSignal(false);
  const [tried, setTried] = createSignal<string | null>(null);
  const published = () => sheets.rows().find((s) => s.name === "")?.css ?? "";
  const styles = createMemo(() => { const css = tried(); return css === null ? sheets.rows().map((s) => s.css) : [css]; }, [], { equals: sameJson });
  const unheard = createUnheard(props.client);
  const plain = () => props.settings.plain().includes(props.site.host);
  const logo = (size?: number): JSX.Element => <Logo mark={props.site.mark} size={size ?? 30} mono={size === undefined} />;
  /** Whose arrangement the editor was opened for. */
  const [arranging, setArranging] = createSignal<Mode>("mine");
  createEffect(() => { if (!props.editingLayout) untrack(() => { setDraft(null); setArranging("mine"); }); });
  const styler = createView<{ act: string; yes: boolean }>(props.client, () => (props.editingLayout && plan().space !== "me" ? { view: "may", args: { thing: space().thing, acts: ["style"] } } : null));
  const modes = (): Mode[] => (arranging() === "everyone" ? ["everyone", "mine"] : styler.rows().some((r) => r.yes) ? ["mine", "everyone"] : ["mine"]);
  /**
   * The editor's work, kept for either: only what was changed in it since it was last kept there, so
   * what the owner has for themselves alone isn't given to everybody along with it.
   */
  const editing = () => {
    const opened = arranging() === "everyone" ? laid().value : resolved().value;
    const kept: Record<Mode, Composition> = { everyone: opened, mine: opened };
    return {
      opened,
      save: async (mode: Mode, c: Composition) => {
        const edits = changesBetween(kept[mode], c);
        const forAll = mode === "everyone" ? withChanges(laid().value, edits).value : laid().value;
        // What they just made for everybody they see too, over what they had for themselves.
        const theirs = mode === "mine" || own().get() !== undefined ? changesBetween(forAll, withChanges(resolved().value, edits).value) : [];
        if (mode === "everyone") {
          const done = await answered(props.client.act("set_layout", { place: space().thing, layout: plan().preset, parts: partsOf(forAll) }));
          if (!done.ok) return done;
        }
        const done = mode === "mine" || own().get() !== undefined ? await own().set(theirs.length === 0 ? null : (theirs as unknown as Json)) : { ok: true as const };
        if (done.ok) kept[mode] = c;
        return done;
      },
      reset: async () => {
        const done = await own().set(null);
        if (done.ok) kept.mine = laid().value;
        return done;
      },
    };
  };
  return (
    <div class="hosted" data-editing={props.editingTheme ? "theme" : styling() ? "look" : undefined}>
      <div class="hosted-body">
        <Frame site={props.site.mark} styles={styles()} plain={plain()} onRoot={setRoot}>
          <Composed
            table={modules}
            client={props.client}
            people={props.people}
            commands={props.commands}
            space={space()}
            shown={shown()}
            composition={composition()}
            focus={plan().focus}
            at={plan().at ?? null}
            links={links()}
            setting={props.settings.of}
            flags={props.settings.flags()}
            here={props.here}
            arrange={() => { setArranging("everyone"); props.onLayout(true); }}
            style={() => { setStyling(true); }}
            icon={props.icon}
            iconElement={props.iconElement}
            logo={logo}
            page={plan().page}
            muted={(r) => r.item?.author != null && unheard().has(r.item.author)}
            marks={props.editingLayout}
          />
        </Frame>
        <Show when={styling() ? root() : null}>
          {(r) => (
            <LookEditor
              sheet="owner"
              commands={editorKeys(props.commands, props.iconElement)}
              root={r()}
              published={published()}
              draftKey={`space:${space().thing}`}
              preview={setTried}
              title={`${nameOf(space())}'s look`}
              publish={async (css) => {
                const done = await props.client.act("set_sheet", { place: space().thing, css: css.trim() === "" ? null : css }).done;
                return done.ok ? { ok: true } : { ok: false, reason: done.why };
              }}
              onClose={() => { setStyling(false); }}
            />
          )}
        </Show>
        <Show when={props.editingTheme ? root() : null}>
          {(r) => (
            <LookEditor
              sheet="theme"
              commands={editorKeys(props.commands, props.iconElement)}
              root={r()}
              published={props.settings.theme()}
              draftKey={`theme:${props.client.person}`}
              preview={(css) => { setTheme(css ?? props.settings.theme()); }}
              title="Your theme"
              publish={(css) => props.settings.of("theme").set(css)}
              onClose={props.onThemeClose}
            />
          )}
        </Show>
        <Show when={props.editingLayout ? root() : null}>
          {(r) => { const edit = untrack(editing); return (
            <LayoutEditor
              root={r()}
              initial={edit.opened}
              check={(c) => [...resolved().problems.map((message) => ({ entry: null, message })), ...load(modules, c).problems]}
              catalog={CATALOG}
              modes={modes()}
              title={`Layout of ${nameOf(space()) || "this page"}`}
              preview={setDraft}
              save={edit.save}
              reset={own().get() === undefined ? null : edit.reset}
              icon={props.icon}
              onClose={() => { props.onLayout(false); }}
            />
          ); }}
        </Show>
      </div>
    </div>
  );
}
