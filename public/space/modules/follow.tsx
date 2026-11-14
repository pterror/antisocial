/**
 * Following a place into a place of one's own, as Discord's announcement follow: the shown place
 * names a container of follow records (its `followers`), and those it grants `role` post copies of
 * what it publishes (a program holding a being, `src/programs/announcer.ts`). Following is the
 * viewer's own acts: granting each of them read and write on the chosen place, and a record there
 * relating `into` it; unfollowing undoes both. The core decides whether the viewer may grant on the
 * place chosen; the dialog offers the places they manage.
 *
 * Who may see who follows is the readers of the records: the `readers` the composition names and
 * whoever posts the copies (who must read them to deliver), not the followers container's readers,
 * so anyone who may follow adds a record without seeing anyone else's. The count is shown to
 * whoever those readers name.
 */
import { createSignal, For, Show, type JSX } from "solid-js";
import type { Action, Outcome } from "../../../src/actions.ts";
import { make } from "../../../src/inputs.ts";
import type { Thing } from "../../things.ts";
import { Failed, Said, useFailure } from "../../failure.tsx";
import { opt, options, type Obj } from "../options.ts";
import { createRead, readyValue } from "../read.ts";
import { Modal } from "../surface.tsx";

export const followOptions = options({
  label: opt.text("Follow"),
  note: opt.text("Get what this channel publishes in a place of yours."),
  /** Kinds of the viewer's spaces offered, and of the places in them, with what each is called. */
  spaces: opt.text("place.server"),
  places: opt.text("place.channel"),
  space: opt.text("server"),
  place: opt.text("channel"),
  /** The role on the shown place naming who posts its copies. */
  role: opt.text("broadcast"),
  /** What a follow record relates to the place it follows into by. */
  rel: opt.text("into"),
  /** Principals reading each follow record besides its maker and the place's posters: who may see the place's followers. `{source}` is the place followed. */
  readers: opt.texts(["read@{source}"]),
  /** `{n}` is how many places follow. */
  count: opt.text("Following: {n}"),
});

export type FollowOptions = ReturnType<typeof followOptions.decode>;
export const decodeFollow = (o: Obj): FollowOptions => followOptions.decode(o);

export interface FollowNeeds {
  changes: (listener: () => void) => () => void;
  held: (kind: string, depth: number) => Promise<Thing[]>;
  things: (ids: readonly string[], depth: number) => Promise<Thing[]>;
  items: (scope: string, depth: number) => Promise<Thing[]>;
  act: (action: Action) => Promise<Outcome>;
  me: () => string;
  /** The place shown, viewed with its roles. */
  shown: () => Thing | null;
  /** The space the place shown lies in, viewed with its roles, for roles held through it (`mod@space`). */
  space: () => Thing | null;
  isOpen: () => boolean;
  open: () => void;
  close: () => void;
  icon: (meaning: string, label?: string) => JSX.Element;
}

/** The container of follow records a place names (an announcement channel's `followers`). */
const followersOf = (t: Thing | null): string | null => {
  const f = t?.props?.followers;
  return typeof f === "string" ? f : null;
};

/** Beings the place grants `role`: principals that are neither anyone, a role elsewhere, nor a bare key. */
export function holdersOf(place: Thing, role: string): string[] {
  return (place.roles ?? []).filter((r) => r.roles.includes(role) && r.principal.id !== "*" && !r.principal.id.includes("@") && !r.principal.id.startsWith("key:")).map((r) => r.principal.id);
}

/** Whether `me` holds `role` on `place`, directly or through a role it holds in `space` (`mod@space`), as far as the views show. */
export function holds(me: string, role: string, place: Thing, space: Thing | null): boolean {
  const mine = new Set((space?.roles ?? []).filter((r) => r.principal.id === me).flatMap((r) => r.roles));
  return (place.roles ?? []).some((r) => r.roles.includes(role) && (r.principal.id === me || (space !== null && [...mine].some((held) => r.principal.id === `${held}@${space.id}`))));
}

export const manages = (me: string, place: Thing, space: Thing | null): boolean => holds(me, "admin", place, space);

/** The readers of a follow record of `source`: whoever the composition names, and its posters. */
export const recordReaders = (o: Pick<FollowOptions, "readers" | "role">, source: string): string[] => [...new Set([...o.readers, `${o.role}@{source}`])].map((p) => p.replaceAll("{source}", source));

/** Whether `me` is among `principals` of `place`: anyone, itself, or a holder of a role on it. A principal the views can't resolve counts as not. */
export function among(me: string, principals: readonly string[], place: Thing, space: Thing | null): boolean {
  return principals.some((p) => {
    if (p === "*" || p === me) return true;
    const at = p.indexOf("@");
    return at > 0 && p.slice(at + 1) === place.id && holds(me, p.slice(0, at), place, space);
  });
}

export function follow(o: FollowOptions, n: FollowNeeds) {
  return {
    draw: () => (
      <>
        <Show when={followersOf(n.shown()) !== null}>
          <button type="button" class="follow" onClick={() => { n.open(); }}>
            {n.icon("announce")} <span class="follow-label">{o.label}</span>
          </button>
        </Show>
        <Show when={n.isOpen() ? n.shown() : null}>{(source) => <Dialog o={o} n={n} source={source()} />}</Show>
      </>
    ),
  };
}

function Dialog(props: { o: FollowOptions; n: FollowNeeds; source: Thing }) {
  const { o, n } = props;
  const followers = () => followersOf(props.source);
  const spaces = createRead(n.changes, n.held, () => [o.spaces, 2]);
  const [space, setSpace] = createSignal<string>("");
  const [place, setPlace] = createSignal<string>("");
  const [done, setDone] = createSignal<string | null>(null);
  const acting = useFailure();
  const chosen = () => (readyValue(spaces()) ?? []).find((s) => s.id === space()) ?? null;
  const inside = createRead(n.changes, (ids: string, depth: number) => n.things(ids.split(" "), depth), () => {
    const s = chosen();
    const ids = (s?.contains ?? []).filter((c) => c.kind === o.places && c.id !== props.source.id).map((c) => c.id);
    return ids.length === 0 ? null : [ids.join(" "), 2];
  });
  const records = createRead(n.changes, n.items, () => {
    const f = followers();
    return f === null ? null : [f, 2];
  });
  const offered = () => (readyValue(inside()) ?? []).filter((p) => p.held && manages(n.me(), p, chosen()));
  const holders = () => holdersOf(props.source, o.role);
  const into = (r: Thing) => (r.relations ?? []).filter((x) => x.rel === o.rel).map((x) => x.to);
  const mine = () => (readyValue(records()) ?? []).filter((r) => r.owner?.id === n.me()).flatMap((r) => into(r).map((to) => ({ record: r.id, to })));
  const following = () => new Set((readyValue(records()) ?? []).flatMap((r) => into(r).map((t) => t.id))).size;
  const spaceOf = (id: string) => (readyValue(spaces()) ?? []).find((s) => (s.contains ?? []).some((c) => c.id === id)) ?? null;
  const sourceName = () => `#${props.source.typed?.kind === "place" ? props.source.typed.name : (props.source.name ?? "")}`;

  const all = async (actions: Action[]): Promise<Outcome> => {
    for (const a of actions) {
      const out = await n.act(a);
      if (!out.ok) return out;
    }
    return { ok: true };
  };
  const grants = (to: string, does: "grant" | "revoke"): Action[] =>
    holders().flatMap((being) => ["read", "write"].map((role): Action => (does === "grant" ? { do: "grant", scope: to, principal: being, role, until: null } : { do: "revoke", scope: to, principal: being, role, deny: false })));
  const start = async () => {
    const f = followers();
    const to = place();
    if (f === null || to === "") return;
    const out = await acting.attempt(all([...grants(to, "grant"), make("follow", { in: f, readers: recordReaders(o, props.source.id), containerReads: false, relations: [{ rel: o.rel, to }] })]));
    if (out.ok) setDone((readyValue(inside()) ?? []).find((p) => p.id === to)?.name ?? "");
  };
  const stop = (record: string, to: string) => acting.attempt(all([{ do: "unrelate", scope: record, rel: o.rel, to }, ...grants(to, "revoke")]));

  return (
    <Modal label={`${o.label} ${sourceName()}`} class="follow-dialog" onClose={n.close}>
      <div class="follow-body">
        <span class="follow-mark" aria-hidden="true">{n.icon("announce")}</span>
        <h2>
          {o.label} {sourceName()}
        </h2>
        <p class="follow-note">{o.note}</p>
        <Show when={holders().length > 0} fallback={<p class="follow-none">Nothing posts this {o.place}'s updates anywhere yet.</p>}>
          <label class="follow-field">
            <span class="follow-field-label">{o.space}</span>
            <select value={space()} onChange={(e) => { setSpace(e.currentTarget.value); setPlace(""); setDone(null); }}>
              <option value="">Select a {o.space}</option>
              <For each={(readyValue(spaces()) ?? []).filter((s) => s.held)}>{(s) => <option value={s.id}>{s.name}</option>}</For>
            </select>
          </label>
          <label class="follow-field">
            <span class="follow-field-label">{o.place}</span>
            <select value={place()} disabled={space() === ""} onChange={(e) => { setPlace(e.currentTarget.value); setDone(null); }}>
              <option value="">{space() !== "" && readyValue(inside()) !== null && offered().length === 0 ? `No ${o.place}s you manage` : `Select a ${o.place}`}</option>
              <For each={offered()}>{(p) => <option value={p.id}>#{p.name}</option>}</For>
            </select>
          </label>
        </Show>
        <Said text={done() === null ? null : `Following in #${done() ?? ""}. What this ${o.place} publishes shows up there.`}>{(t) => <p class="follow-done">{t}</p>}</Said>
        <Show when={mine().length > 0}>
          <section class="follow-mine" aria-label="Following in">
            <h3>Following in</h3>
            <ul>
              <For each={mine()}>
                {(m) => (
                  <li>
                    <span class="follow-mine-name">
                      #{m.to.name}
                      <Show when={spaceOf(m.to.id)}>{(s) => <span class="follow-mine-space"> · {s().name}</span>}</Show>
                    </span>
                    <button type="button" class="follow-stop" onClick={() => void stop(m.record, m.to.id)}>
                      Unfollow
                    </button>
                  </li>
                )}
              </For>
            </ul>
          </section>
        </Show>
        <Show when={among(n.me(), recordReaders(o, props.source.id), props.source, n.space())}>
          <p class="follow-count">{o.count.replaceAll("{n}", String(following()))}</p>
        </Show>
        <Failed reason={acting.failed()} />
        <footer>
          <button type="button" class="secondary" onClick={() => { n.close(); }}>
            Cancel
          </button>
          <button type="button" class="primary" disabled={place() === "" || holders().length === 0} onClick={() => void start()}>
            {o.label}
          </button>
        </footer>
      </div>
    </Modal>
  );
}
