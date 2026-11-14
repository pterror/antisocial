/**
 * Following, one capability for every site: the viewer's follows place relates by `rel` to what they
 * follow, a person (their being) or a place. Whether the viewer follows, the button with its
 * Following and Follow back, the counts, the source of a feed of what's followed, and requests to
 * follow a private account all read that one relation.
 *
 * A follow tells the person followed of it by the core's invite: they're given read on the
 * follower's follows place, through their inbox, so their device can hold the relation and see it.
 *
 * A person is followed through some of their places (`places`, by the being's props naming them).
 * Where nobody may read those without a grant, the account is private: a follow is a request until
 * the person grants the follower read on their `grants` places (Confirm), which the core enforces;
 * Delete leaves the request out of their list, in their own setting. A private account's owner makes
 * it public by granting anyone read, and private again by granting each follower read and then
 * taking anyone's read back.
 */
import { createEffect, createMemo, createSignal, For, Show, type JSX } from "solid-js";
import type { Action, Json, Outcome } from "../../../src/actions.ts";
import type { Picture } from "../../../src/kinds.ts";
import { make } from "../../../src/inputs.ts";
import type { Question } from "../../confirm.tsx";
import { Avatar } from "../../common.tsx";
import { Failed, useFailure, type Answered } from "../../failure.tsx";
import type { Thing } from "../../things.ts";
import type { Named } from "../../../src/views.ts";
import { opt, options, type Obj } from "../options.ts";
import { createRead, readyValue } from "../read.ts";

export const followingOptions = options({
  /** The relation from the follower's follows place to what they follow. */
  rel: opt.text("follows"),
  /** A followed person's places, by the being's props naming them, that a feed of what's followed reads. */
  places: opt.texts(["posts"]),
  /** The places a private account grants an approved follower read on; none for `places`. */
  grants: opt.texts([]),
  /** What it draws placed in the layout: nothing (the entry says how the site follows, for the parts that follow), the button for the person shown, the viewer's follow requests, or whether their account is private. */
  part: opt.choice(["", "button", "requests", "privacy", "friends"] as const, ""),
  follow: opt.text("Follow"),
  following: opt.text("Following"),
  back: opt.text("Follow back"),
  requested: opt.text("Requested"),
  /** What a Following button says under the pointer (X's "Unfollow"); empty to keep saying Following. */
  unfollow: opt.text(""),
  /** Asked before unfollowing, `{name}` for who; empty asks nothing. */
  ask: opt.text(""),
  /** Asked before taking back a request, `{name}` for who; empty asks nothing. */
  cancel: opt.text(""),
  requests: opt.text("Follow requests"),
  confirm: opt.text("Confirm"),
  decline: opt.text("Delete"),
  /** No requests: empty draws nothing. */
  noRequests: opt.text(""),
  privacy: opt.text("Private account"),
  privacyNote: opt.text("When your account is private, only the followers you approve can see what you share."),
  /** Friends, where both relate to each other: the list's words. */
  friends: opt.text("Friends"),
  all: opt.text("All"),
  pending: opt.text("Pending"),
  /** Over each tab's list, `{n}` for how many. */
  allHeading: opt.text("All friends — {n}"),
  pendingHeading: opt.text("Pending — {n}"),
  add: opt.text("Add Friend"),
  addNote: opt.text("You can add friends with their username."),
  send: opt.text("Send Friend Request"),
  sent: opt.text("Success! Your friend request to {name} was sent."),
  notFound: opt.text("Hm, didn't work. Double check that the username is correct."),
  incoming: opt.text("Incoming Friend Request"),
  outgoing: opt.text("Outgoing Friend Request"),
  accept: opt.text("Accept"),
  ignore: opt.text("Ignore"),
  cancelRequest: opt.text("Cancel"),
  message: opt.text("Message"),
  remove: opt.text("Remove Friend"),
});

export type FollowingOptions = ReturnType<typeof followingOptions.decode>;
export const decodeFollowing = (o: Obj): FollowingOptions => followingOptions.decode(o);

export interface FollowingNeeds {
  changes: (listener: () => void) => () => void;
  /** A thing viewed `depth` levels down (relations and roles from 2). */
  thing: (id: string, depth: number) => Promise<Thing>;
  /** Things by their ids joined with spaces, each viewed `depth` levels down; the same function for as long as the parts live, so an answer is kept between them. */
  things: (joined: string, depth: number) => Promise<Thing[]>;
  /** What relates to a thing by `rel`, each with its owner. */
  backlinks: (scope: string, rel: string, depth: number) => Promise<Thing[]>;
  act: (action: Action) => Promise<Outcome>;
  me: () => string;
  /** The viewer's follows place, if they have one. */
  mine: () => string | null;
  /** The person shown, where a person's space is shown. */
  shown: () => { id: string; name: string } | null;
  /** Whether a place is open (a conversation), which the list of friends gives way to. */
  placeOpen: () => boolean;
  /** Asks before going ahead, where the composition asks. */
  confirm: ((q: Question) => Promise<boolean>) | null;
  /** The viewer's settings by key: `<rel>.declined` lists the people whose requests by that relation they deleted or ignored. */
  setting: (key: string) => { get: () => Json | undefined; set: (v: Json) => Promise<Answered> };
  /** A person's page, where the site has one. */
  person: (id: string) => string | null;
  /** The person a handle or a name finds, as the viewer may read them; null for no one. */
  find: (text: string) => Promise<{ id: string; name: string } | null>;
  /** Opens the conversation the viewer has with that person alone, making it first where there's none. */
  message: (who: string) => Promise<Outcome>;
  avatarOf: (who: { id: string; avatar?: Picture }) => string | null;
  icon: (meaning: string, label?: string) => JSX.Element;
}

/** A being's place named by its prop (`posts`, `gallery`), if it has one. */
export function placeOf(being: Thing | null, prop: string): string | null {
  const v = being?.props?.[prop];
  return typeof v === "string" ? v : null;
}

/** What a follows place relates to by `rel`. */
export const followedBy = (place: Thing | null, rel: string): string[] => (place?.relations ?? []).filter((r) => r.rel === rel).map((r) => r.to.id);

/** Who relates to something by `rel`, from what relates to it (each a follows place, with its owner), each once. */
export const followersIn = (links: readonly Thing[]): string[] => [...new Set(links.flatMap((t) => (t.owner === undefined ? [] : [t.owner.id])))];

/** Whether anyone may read a place, as its roles say. */
export const isPublic = (place: Thing): boolean => (place.roles ?? []).some((r) => r.principal.id === "*" && r.roles.includes("read"));

/** Whether `being` may read a place by a grant of its own, or because anyone may. */
export const mayRead = (place: Thing, being: string): boolean => isPublic(place) || (place.roles ?? []).some((r) => r.principal.id === being && (r.roles.includes("read") || r.roles.includes("admin")));

const grantsOf = (o: FollowingOptions) => (o.grants.length > 0 ? o.grants : o.places);

const listOf = (v: Json | undefined): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** Whose requests by the options' relation the viewer deleted or ignored, as their setting keeps it. */
const declinedOf = (o: FollowingOptions, n: Pick<FollowingNeeds, "setting">) => n.setting(`${o.rel}.declined`);

/** Each action in order; the first refusal stops the rest. */
async function inTurn(act: (a: Action) => Promise<Outcome>, actions: readonly Action[]): Promise<Outcome> {
  for (const a of actions) {
    const out = await act(a);
    if (!out.ok) return out;
  }
  return { ok: true };
}

/**
 * Follows `who`: the viewer's follows place made first where they have none (anyone may read it, as
 * a list of whom someone follows is), then the relation; for a person (`places` named), the invite
 * telling them of it and a fetch of their places, which a private account refuses until it approves;
 * for a place, a fetch of it.
 */
export async function follow(o: FollowingOptions, n: FollowingNeeds, who: string, places: readonly string[] | null): Promise<Outcome> {
  let into = n.mine();
  if (into === null) {
    const made = await n.act(make("follows", { readers: ["*"] }));
    if (!made.ok) return made;
    if (made.made === undefined) return { ok: false, reason: "The node made no place for your follows." };
    into = made.made;
    const kept = await n.act({ do: "set", scope: n.me(), prop: "follows", value: into });
    if (!kept.ok) return kept;
  }
  const related = await n.act({ do: "relate", scope: into, rel: o.rel, to: who });
  if (!related.ok) return related;
  if (places === null) return n.act({ do: "fetch", scope: who });
  const told = await n.act({ do: "invite", target: into, recipient: who, roles: ["read"] });
  if (!told.ok) return told;
  for (const p of places) await n.act({ do: "fetch", scope: p });
  return { ok: true };
}

export function unfollow(o: FollowingOptions, n: FollowingNeeds, who: string): Promise<Outcome> {
  const into = n.mine();
  return into === null ? Promise.resolve({ ok: true }) : n.act({ do: "unrelate", scope: into, rel: o.rel, to: who });
}

/** The state of following one person or place, for the viewer, and changing it. */
export type FollowState = "follow" | "back" | "following" | "requested";

/** Reads the viewer's follow of `who`: whether they follow, are followed back, and may read what they follow. */
export function createFollow(o: FollowingOptions, n: FollowingNeeds, who: () => string) {
  const mine = createRead(n.changes, n.thing, () => {
    const m = n.mine();
    return m === null ? null : [m, 2];
  });
  const toMe = createRead(n.changes, n.backlinks, () => [n.me(), o.rel, 0]);
  const them = createRead(n.changes, n.thing, () => [who(), 0]);
  const places = createMemo(() => o.places.map((p) => placeOf(readyValue(them()), p)).filter((x): x is string => x !== null), [], { equals: (a, b) => a.join() === b.join() });
  const held = createRead(n.changes, n.things, () => (places().length === 0 ? null : [places().join(" "), 0]));
  const follows = () => followedBy(readyValue(mine()), o.rel).includes(who());
  const readable = () => (readyValue(held()) ?? []).every((t) => t.held);
  const ready = () => (n.mine() === null || readyValue(mine()) !== null) && readyValue(toMe()) !== null && (places().length === 0 || readyValue(held()) !== null);
  const state = (): FollowState | null => {
    if (!ready() || who() === n.me()) return null;
    if (follows()) return readable() ? "following" : "requested";
    return followersIn(readyValue(toMe()) ?? []).includes(who()) ? "back" : "follow";
  };
  // A request is approved by a grant, which nothing tells the follower of: they ask for what they follow again when they look.
  const asked = new Set<string>();
  createEffect(() => {
    if (state() !== "requested") return;
    for (const p of places()) {
      if (asked.has(p)) continue;
      asked.add(p);
      void n.act({ do: "fetch", scope: p });
    }
  });
  const person = () => readyValue(them())?.typed?.kind === "being";
  return { state, places: () => (person() ? places() : null) };
}

/** Follow, Following, Follow back or Requested for one person, as the options word them, pressing each doing what it says. */
export function FollowButton(props: { o: FollowingOptions; n: FollowingNeeds; who: string; name: string }) {
  const { o, n } = props;
  const f = createFollow(o, n, () => props.who);
  const changing = useFailure(`follow:${props.who}`);
  const asking = (text: string, yes: string): Promise<boolean> => (text === "" || n.confirm === null ? Promise.resolve(true) : n.confirm({ title: text.replaceAll("{name}", props.name), body: "", yes, grave: false }));
  const press = async (): Promise<Outcome> => {
    const s = f.state();
    if (s === "following") return (await asking(o.ask, o.unfollow === "" ? "Unfollow" : o.unfollow)) ? unfollow(o, n, props.who) : { ok: true };
    if (s === "requested") return (await asking(o.cancel, "Cancel request")) ? unfollow(o, n, props.who) : { ok: true };
    return follow(o, n, props.who, f.places());
  };
  const label = (s: FollowState) => (s === "follow" ? o.follow : s === "back" ? o.back : s === "following" ? o.following : o.requested);
  return (
    <Show when={f.state()}>
      {(s) => (
        <span class="following">
          <button type="button" class="following-button" data-state={s()} aria-pressed={s() === "following" || s() === "requested"} onClick={() => void changing.attempt(press())}>
            <span class="following-label">{label(s())}</span>
            <Show when={s() === "following" && o.unfollow !== ""}>
              <span class="following-unfollow" aria-hidden="true">{o.unfollow}</span>
            </Show>
          </button>
          <Failed reason={changing.failed()} />
        </span>
      )}
    </Show>
  );
}

/** How many a person follows and how many follow them, as far as the viewer can tell; a private account's requests aren't counted where the viewer can see who was approved. */
export function createCounts(o: FollowingOptions, n: FollowingNeeds, who: () => string) {
  const them = createRead(n.changes, n.thing, () => [who(), 0]);
  const theirs = createRead(n.changes, n.thing, () => {
    const f = placeOf(readyValue(them()), "follows");
    return f === null ? null : [f, 2];
  });
  const links = createRead(n.changes, n.backlinks, () => [who(), o.rel, 0]);
  const granting = createRead(n.changes, n.things, () => {
    const ids = grantsOf(o).map((p) => placeOf(readyValue(them()), p)).filter((x): x is string => x !== null);
    return ids.length === 0 ? null : [ids.join(" "), 2];
  });
  const following = (): number | null => {
    if (readyValue(them()) === null) return null;
    return placeOf(readyValue(them()), "follows") === null ? 0 : (readyValue(theirs()) === null ? null : followedBy(readyValue(theirs()), o.rel).length);
  };
  const followers = (): number | null => {
    const l = readyValue(links());
    if (l === null) return null;
    const known = (readyValue(granting()) ?? []).filter((p) => p.held && p.roles !== undefined);
    return followersIn(l).filter((f) => known.length === 0 || known.every((p) => mayRead(p, f))).length;
  };
  return { following, followers };
}

/** People who asked to follow the viewer's private account and whom it hasn't approved or deleted, oldest first. */
export function createRequests(o: FollowingOptions, n: FollowingNeeds) {
  const me = createRead(n.changes, n.thing, () => [n.me(), 0]);
  const links = createRead(n.changes, n.backlinks, () => [n.me(), o.rel, 0]);
  const ids = createMemo(() => grantsOf(o).map((p) => placeOf(readyValue(me()), p)).filter((x): x is string => x !== null), [], { equals: (a, b) => a.join() === b.join() });
  const granting = createRead(n.changes, n.things, () => (ids().length === 0 ? null : [ids().join(" "), 2]));
  const list = createMemo((): Named[] => {
    const places = readyValue(granting()) ?? [];
    if (places.length === 0 || places.some(isPublic)) return [];
    const declined = new Set(listOf(declinedOf(o, n).get()));
    const owners = new Map((readyValue(links()) ?? []).flatMap((t) => (t.owner === undefined ? [] : [[t.owner.id, t.owner] as const])));
    return [...owners.values()].filter((o) => o.id !== n.me() && !declined.has(o.id) && !places.every((p) => mayRead(p, o.id)));
  });
  return { list, places: ids };
}

/** Approves a request: read on each of the viewer's `grants` places for the follower, and their name off the deleted list. */
export async function approve(o: FollowingOptions, n: FollowingNeeds, places: readonly string[], who: string): Promise<Outcome> {
  const out = await inTurn(n.act, places.map((p): Action => ({ do: "grant", scope: p, principal: who, role: "read", until: null })));
  if (!out.ok) return out;
  const declined = listOf(declinedOf(o, n).get());
  if (!declined.includes(who)) return out;
  const kept = await declinedOf(o, n).set(declined.filter((x) => x !== who));
  return kept.ok ? out : { ok: false, reason: kept.reason };
}

export async function decline(o: FollowingOptions, n: FollowingNeeds, who: string): Promise<Outcome> {
  const kept = await declinedOf(o, n).set([...listOf(declinedOf(o, n).get()).filter((x) => x !== who), who]);
  return kept.ok ? { ok: true } : { ok: false, reason: kept.reason };
}

/** The viewer's follow requests with Confirm and Delete, opened from a line naming who asked. */
export function FollowRequests(props: { o: FollowingOptions; n: FollowingNeeds }) {
  const { o, n } = props;
  const r = createRequests(o, n);
  const [open, setOpen] = createSignal(false);
  const acting = useFailure();
  const others = () => r.list().length - 1;
  return (
    <Show when={r.list().length > 0} fallback={o.noRequests === "" ? null : <p class="empty follow-requests-empty">{o.noRequests}</p>}>
      <section class="follow-requests" aria-label={o.requests}>
        <button type="button" class="follow-requests-open" aria-expanded={open()} onClick={() => setOpen(!open())}>
          <span class="follow-requests-avatars">
            <For each={r.list().slice(0, 2)}>{(p) => <Avatar id={p.id} name={p.name} size={32} src={n.avatarOf(p)} />}</For>
          </span>
          <span class="follow-requests-text">
            <strong>{o.requests}</strong>
            <span class="follow-requests-who">
              {r.list()[0]?.name}
              <Show when={others() > 0}> + {others()} {others() === 1 ? "other" : "others"}</Show>
            </span>
          </span>
          <span class="follow-requests-count">{r.list().length}</span>
        </button>
        <Show when={open()}>
          <ul class="follow-requests-list">
            <For each={r.list()}>
              {(p) => (
                <li class="follow-request" data-who={p.id}>
                  <a class="follow-request-who" href={n.person(p.id) ?? undefined}>
                    <Avatar id={p.id} name={p.name} size={44} src={n.avatarOf(p)} />
                    <span class="follow-request-name">{p.name}</span>
                  </a>
                  <button type="button" class="follow-request-confirm primary" onClick={() => void acting.attempt(approve(o, n, r.places(), p.id))}>
                    {o.confirm}
                  </button>
                  <button type="button" class="follow-request-decline secondary" onClick={() => void acting.attempt(decline(o, n, p.id))}>
                    {o.decline}
                  </button>
                </li>
              )}
            </For>
          </ul>
        </Show>
        <Failed reason={acting.failed()} />
      </section>
    </Show>
  );
}

/** Whether the viewer's account is private, as a switch: public grants anyone read on its places; private grants each follower read, then takes anyone's back. */
function Privacy(props: { o: FollowingOptions; n: FollowingNeeds }) {
  const { o, n } = props;
  const me = createRead(n.changes, n.thing, () => [n.me(), 0]);
  const ids = createMemo(() => grantsOf(o).map((p) => placeOf(readyValue(me()), p)).filter((x): x is string => x !== null), [], { equals: (a, b) => a.join() === b.join() });
  const places = createRead(n.changes, n.things, () => (ids().length === 0 ? null : [ids().join(" "), 2]));
  const links = createRead(n.changes, n.backlinks, () => [n.me(), o.rel, 0]);
  const known = () => readyValue(places());
  const isPrivate = () => (known() ?? []).every((p) => !isPublic(p));
  const changing = useFailure();
  const set = async (makePrivate: boolean): Promise<Outcome> => {
    const followers = followersIn(readyValue(links()) ?? []).filter((f) => f !== n.me());
    if (!makePrivate) return inTurn(n.act, ids().map((p): Action => ({ do: "grant", scope: p, principal: "*", role: "read", until: null })));
    const kept = (known() ?? []).flatMap((p) => followers.filter((f) => !p.roles?.some((r) => r.principal.id === f && r.roles.includes("read"))).map((f): Action => ({ do: "grant", scope: p.id, principal: f, role: "read", until: null })));
    return inTurn(n.act, [...kept, ...ids().map((p): Action => ({ do: "revoke", scope: p, principal: "*", role: "read", deny: false }))]);
  };
  return (
    <Show when={known() !== null && ids().length > 0}>
      <section class="following-privacy" aria-label={o.privacy}>
        <label class="following-privacy-row">
          <span class="following-privacy-label">{o.privacy}</span>
          <input type="checkbox" role="switch" class="following-privacy-switch" checked={isPrivate()} onChange={(e) => { const on = e.currentTarget.checked; void changing.attempt(set(on)); }} />
        </label>
        <p class="following-privacy-note">{o.privacyNote}</p>
        <Failed reason={changing.failed()} />
      </section>
    </Show>
  );
}

/**
 * Friends: people the viewer and they both relate to by the options' relation (two relations, each in
 * its maker's follows place, both needed; AG-21). One side alone is a request: theirs is Pending for
 * the viewer to accept (relating back) or ignore (their own setting), the viewer's is Pending for them,
 * cancelled by taking it back. Removing a friend takes back the viewer's half and ignores theirs, since
 * their half is theirs to take back. Adding is by handle.
 */
function Friends(props: { o: FollowingOptions; n: FollowingNeeds }) {
  const { o, n } = props;
  const mine = createRead(n.changes, n.thing, () => {
    const m = n.mine();
    return m === null ? null : [m, 2];
  });
  const toMe = createRead(n.changes, n.backlinks, () => [n.me(), o.rel, 0]);
  const [tab, setTab] = createSignal<"all" | "pending" | "add">("all");
  const acting = useFailure();
  const theirs = createMemo(() => new Map((readyValue(toMe()) ?? []).flatMap((t) => (t.owner === undefined || t.owner.id === n.me() ? [] : [[t.owner.id, t.owner] as const]))));
  const outgoing = createMemo(() => (readyValue(mine())?.relations ?? []).filter((r) => r.rel === o.rel).map((r) => r.to));
  const friends = () => outgoing().filter((p) => theirs().has(p.id));
  const declined = () => new Set(listOf(declinedOf(o, n).get()));
  const incoming = () => [...theirs().values()].filter((p) => !outgoing().some((x) => x.id === p.id) && !declined().has(p.id));
  const asked = () => outgoing().filter((p) => !theirs().has(p.id));
  const remove = async (who: string): Promise<Outcome> => {
    const out = await unfollow(o, n, who);
    return out.ok ? decline(o, n, who) : out;
  };
  const Row = (p: { who: Named; note: string; children: JSX.Element }) => (
    <li class="friend" data-who={p.who.id}>
      <Avatar id={p.who.id} name={p.who.name} size={32} src={n.avatarOf(p.who)} />
      <span class="friend-names">
        <span class="friend-name">{p.who.name}</span>
        <span class="friend-note">{p.note}</span>
      </span>
      <span class="friend-actions">{p.children}</span>
    </li>
  );
  return (
    <section class="friends" aria-label={o.friends}>
      <header class="friends-head">
        <span class="friends-title">{n.icon("members")} {o.friends}</span>
        <div class="friends-tabs" role="tablist">
          <button type="button" role="tab" class="friends-tab" aria-selected={tab() === "all"} onClick={() => setTab("all")}>{o.all}</button>
          <button type="button" role="tab" class="friends-tab" aria-selected={tab() === "pending"} onClick={() => setTab("pending")}>
            {o.pending}
            <Show when={incoming().length > 0}><span class="friends-count">{incoming().length}</span></Show>
          </button>
          <button type="button" role="tab" class="friends-tab friends-add-tab" aria-selected={tab() === "add"} onClick={() => setTab("add")}>{o.add}</button>
        </div>
      </header>
      <Show when={tab() === "all"}>
        <h3 class="friends-heading">{o.allHeading.replaceAll("{n}", String(friends().length))}</h3>
        <ul class="friends-list">
          <For each={friends()}>
            {(f) => (
              <Row who={f} note={f.handle ?? ""}>
                <button type="button" class="friend-message" aria-label={o.message} onClick={() => void acting.attempt(n.message(f.id))}>{n.icon("messages")}</button>
                <button type="button" class="friend-remove" aria-label={o.remove} onClick={() => void acting.attempt(remove(f.id))}>{n.icon("close")}</button>
              </Row>
            )}
          </For>
        </ul>
      </Show>
      <Show when={tab() === "pending"}>
        <h3 class="friends-heading">{o.pendingHeading.replaceAll("{n}", String(incoming().length + asked().length))}</h3>
        <ul class="friends-list">
          <For each={incoming()}>
            {(f) => (
              <Row who={f} note={o.incoming}>
                <button type="button" class="friend-accept" aria-label={o.accept} onClick={() => void acting.attempt(follow(o, n, f.id, []))}>{n.icon("check")}</button>
                <button type="button" class="friend-ignore" aria-label={o.ignore} onClick={() => void acting.attempt(decline(o, n, f.id))}>{n.icon("close")}</button>
              </Row>
            )}
          </For>
          <For each={asked()}>
            {(f) => (
              <Row who={f} note={o.outgoing}>
                <button type="button" class="friend-cancel" aria-label={o.cancelRequest} onClick={() => void acting.attempt(unfollow(o, n, f.id))}>{n.icon("close")}</button>
              </Row>
            )}
          </For>
        </ul>
      </Show>
      <Show when={tab() === "add"}>
        <AddFriend o={o} n={n} />
      </Show>
      <Failed reason={acting.failed()} />
    </section>
  );
}

function AddFriend(props: { o: FollowingOptions; n: FollowingNeeds }) {
  const { o, n } = props;
  const [text, setText] = createSignal("");
  const [said, setSaid] = createSignal<{ ok: boolean; text: string } | null>(null);
  const send = async () => {
    const who = await n.find(text().trim());
    if (who === null || who.id === n.me()) {
      setSaid({ ok: false, text: o.notFound });
      return;
    }
    const out = await follow(o, n, who.id, []);
    setSaid(out.ok ? { ok: true, text: o.sent.replaceAll("{name}", who.name) } : { ok: false, text: out.reason });
  };
  return (
    <form class="friends-add" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <h3 class="friends-heading">{o.add}</h3>
      <p class="friends-add-note">{o.addNote}</p>
      <div class="friends-add-row" data-state={said() === null ? undefined : said()?.ok === true ? "ok" : "bad"}>
        <input type="text" aria-label={o.addNote} placeholder={o.addNote} value={text()} onInput={(e) => { setText(e.currentTarget.value); setSaid(null); }} />
        <button type="submit" class="primary" disabled={text().trim() === ""}>{o.send}</button>
      </div>
      <Show when={said()}>{(s) => <p class="friends-add-said" role="status" data-ok={s().ok ? "" : undefined}>{s().text}</p>}</Show>
    </form>
  );
}

/**
 * Takes up what others invited the viewer to read, their follows places among them, so their
 * follows of the viewer are held here: the viewer's inbox is asked for once (and then heard live),
 * and each invitation not yet held is fetched. Draws nothing.
 */
export function TakeUp(props: { n: Pick<FollowingNeeds, "changes" | "thing" | "things" | "act" | "me"> }) {
  const { n } = props;
  const me = createRead(n.changes, n.thing, () => [n.me(), 2]);
  const invited = createMemo(() => (readyValue(me())?.invitations ?? []).map((t) => t.id), [], { equals: (a, b) => a.join() === b.join() });
  const held = createRead(n.changes, n.things, () => (invited().length === 0 ? null : [invited().join(" "), 0]));
  const asked = new Set<string>();
  const ask = (scope: string) => {
    if (asked.has(scope)) return;
    asked.add(scope);
    void n.act({ do: "fetch", scope });
  };
  createEffect(() => {
    const inbox = readyValue(me())?.inbox;
    if (inbox !== undefined) ask(inbox);
  });
  createEffect(() => {
    for (const t of readyValue(held()) ?? []) if (!t.held) ask(t.id);
  });
  return null;
}

export function following(o: FollowingOptions, n: FollowingNeeds) {
  return {
    draw: () => (
      <>
        <TakeUp n={n} />
        {o.part === "requests" ? <FollowRequests o={o} n={n} /> : o.part === "privacy" ? <Privacy o={o} n={n} /> : o.part === "friends" ? <Show when={!n.placeOpen()}><Friends o={o} n={n} /></Show> : o.part === "button" ? <Show when={n.shown()}>{(p) => <FollowButton o={o} n={n} who={p().id} name={p().name} />}</Show> : null}
      </>
    ),
  };
}


/** Whom the viewer follows by `rel`; null until known. */
export function createFollowed(o: FollowingOptions, n: Pick<FollowingNeeds, "changes" | "thing" | "mine">): () => readonly string[] | null {
  const mine = createRead(n.changes, n.thing, () => {
    const m = n.mine();
    return m === null ? null : [m, 2];
  });
  return () => (n.mine() === null ? [] : readyValue(mine()) === null ? null : followedBy(readyValue(mine()), o.rel));
}

/** What a feed of what the viewer follows asks for (`feed`'s source key): their follows place, the relation, each person's places, and their own. */
export const followedKey = (o: FollowingOptions, mine: string | null, me: string): string => JSON.stringify([mine ?? me, o.rel, o.places, [me]]);

/** The newest items across what a key from `followedKey` (or any key of that shape) names, read by `across`; null keys read nothing. */
export function readAcross(across: (scope: string, rel: string, places: readonly string[], also: readonly string[], n: number, depth: number) => Promise<Thing[]>): (key: string, depth: number) => Promise<Thing[]> {
  const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  return (key, depth) => {
    const v: unknown = JSON.parse(key);
    if (!Array.isArray(v) || typeof v[0] !== "string" || typeof v[1] !== "string") return Promise.resolve([]);
    return across(v[0], v[1], strs(v[2]), strs(v[3]), 50, depth);
  };
}
