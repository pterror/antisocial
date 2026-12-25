/**
 * A person as a page: a bar with their name and post count, banner, picture, Edit profile or
 * Follow, names, bio, when they joined, following and follower counts, and tabs over their posts.
 */
import { For, Show, type JSX } from "solid-js";
import type { Json, Key } from "../../client/index.ts";
import { Avatar, Banner } from "../../public/common.tsx";
import { opt, options } from "../../public/space/options.ts";
import type { Profile } from "../parts/profiles.ts";

interface Count {
  count: "following" | "followers" | "posts";
  label: string;
}

const countsOf = (v: Json | undefined): Count[] =>
  Array.isArray(v) ? v.flatMap((c) => (typeof c === "object" && c !== null && !Array.isArray(c) && (c.count === "following" || c.count === "followers" || c.count === "posts") && typeof c.label === "string" ? [{ count: c.count, label: c.label }] : [])) : [];

export const profileOptions = options({
  /** The tabs over it, each a label; the first shows everything, a second labelled "Media" only items with pictures. */
  tabs: opt.texts(["Posts", "Media"]),
  /** Written before the handle ("@"; none for a bare username). */
  at: opt.text("@"),
  /** The counts shown, in order, each a label after its number. */
  counts: opt.json<Count[]>([{ count: "following", label: "Following" }, { count: "followers", label: "Followers" }], countsOf),
});

export type ProfileOptions = ReturnType<typeof profileOptions.decode>;

export interface ProfileNeeds {
  me: () => Key;
  /** The person shown; null while that isn't known, and where no person is shown. */
  profile: () => Profile | null;
  /** When they joined, in ms; null while it isn't known. */
  joined: () => number | null;
  /** How many posts are on the page, and whether there are more than that; null where the viewer doesn't see them. */
  posts: () => { n: number; more: boolean } | null;
  /** The button following a person, where the site follows people. */
  follow: ((who: Key) => JSX.Element) | null;
  /** Which of the tabs is shown; null for the first. */
  tab: { get: () => string | null; set: (t: string | null) => void };
  /** Opens editing one's own profile, where the composition does. */
  edit: (() => void) | null;
  back: () => string | null;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function profile(o: ProfileOptions, n: ProfileNeeds) {
  return { draw: () => <Show when={n.profile()}>{(p) => <Person o={o} n={n} p={p()} />}</Show> };
}

/** A tab's label as `tab` keeps it. */
export const tabKey = (label: string): string => label.toLowerCase();

function Person(props: { o: ProfileOptions; n: ProfileNeeds; p: Profile }) {
  const { o, n } = props;
  const tabs = o.tabs.map((label, i): [string | null, string] => [i === 0 ? null : tabKey(label), label]);
  return (
    <header class="profile">
      <div class="profile-bar">
        <Show when={n.back()}>
          {(back) => (
            <a class="profile-back" href={back()}>
              {n.icon("back", "Back")}
            </a>
          )}
        </Show>
        <span class="profile-bar-names">
          <span class="profile-bar-name">{props.p.name}</span>
          <Show when={n.posts()}>
            {(posts) => <span class="profile-bar-count">{posts().n}{posts().more ? "+" : ""} {posts().n === 1 && !posts().more ? "post" : "posts"}</span>}
          </Show>
        </span>
      </div>
      <Banner class="profile-banner" colour={props.p.bannerColor} src={props.p.banner} />
      <div class="profile-head">
        <Avatar id={props.p.id} name={props.p.name} size={134} src={props.p.avatar} />
        <Show when={props.p.id === n.me()} fallback={<Show when={props.p.id} keyed>{(who) => n.follow?.(who)}</Show>}>
          <Show when={n.edit}>
            {(edit) => (
              <button type="button" class="profile-edit" onClick={() => { edit()(); }}>
                Edit profile
              </button>
            )}
          </Show>
        </Show>
      </div>
      <h1 class="profile-name">{props.p.name}</h1>
      <Show when={props.p.handle !== ""}>
        <p class="profile-handle">{o.at}{props.p.handle}</p>
      </Show>
      <Show when={props.p.about !== ""}>
        <p class="profile-bio">{props.p.about}</p>
      </Show>
      <p class="profile-facts">
        <Show when={props.p.pronouns !== ""}>
          <span class="profile-fact">{props.p.pronouns}</span>
        </Show>
        <Show when={n.joined()}>
          {(at) => (
            <span class="profile-fact" data-fact="joined">
              {n.icon("calendar")} Joined {new Date(at()).toLocaleDateString([], { month: "long", year: "numeric" })}
            </span>
          )}
        </Show>
      </p>
      <p class="profile-counts">
        <For each={o.counts}>
          {(c) => {
            const { count } = c;
            if (count !== "posts") return <span class="profile-count" data-count={count}><b>{props.p[count]}</b> {c.label}</span>;
            return <Show when={n.posts()}>{(posts) => <span class="profile-count" data-count="posts"><b>{posts().n}{posts().more ? "+" : ""}</b> {posts().n === 1 && !posts().more ? c.label.replace(/s$/, "") : c.label}</span>}</Show>;
          }}
        </For>
      </p>
      <nav class="profile-tabs" role="tablist" aria-label="Posts">
        <For each={tabs}>
          {([k, label]) => (
            <button type="button" role="tab" aria-selected={n.tab.get() === k} data-tab={k ?? "posts"} onClick={() => { n.tab.set(k); }}>
              {label}
            </button>
          )}
        </For>
      </nav>
    </header>
  );
}
