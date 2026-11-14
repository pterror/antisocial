/**
 * A being as a profile page: a bar with their name and post count, banner, picture, Edit profile or
 * Follow, names, bio, when they joined, following and follower counts, and tabs over their posts.
 */
import { For, Show, type JSX } from "solid-js";
import type { Action, Outcome } from "../../../src/actions.ts";
import { messages, type Thing } from "../../things.ts";
import { createRead, readyValue } from "../read.ts";
import { Avatar, Banner, handle, pictureUrl } from "../../common.tsx";
import type { Picture } from "../../../src/kinds.ts";
import { Failed, useFailure } from "../../failure.tsx";
import { bannerColour, identityOf } from "../identity.tsx";
import { opt, options, type Obj } from "../options.ts";

export const profileOptions = options({
  /** Which of the being's own places the profile shows: `posts`, `gallery`, `stories`. */
  of: opt.choice(["posts", "gallery", "stories"] as const, "posts"),
  /** The tabs over it, each a label; the first shows everything, a second labelled "Media" only items with pictures. */
  tabs: opt.texts(["Posts", "Media"]),
  /** Written before the handle ("@"; none for a bare username, as Instagram writes it). */
  at: opt.text("@"),
});

export type ProfileOptions = ReturnType<typeof profileOptions.decode>;
export const decodeProfile = (o: Obj): ProfileOptions => profileOptions.decode(o);

/** A profile shows the being's own place the options name. */
export const profileTarget = (o: ProfileOptions, at: { space: Thing }): string | null => (at.space.typed?.kind === "being" ? at.space.typed[o.of] : null);

export interface ProfileNeeds {
  /** Tells when answers already given may be out of date. */
  changes: (listener: () => void) => () => void;
  /** A thing with what it contains, `depth` levels down. */
  thing: (id: string, depth: number) => Promise<Thing>;
  /** What relates to a thing by `rel`. */
  backlinks: (scope: string, rel: string, depth: number) => Promise<Thing[]>;
  act: (action: Action) => Promise<Outcome>;
  /** The being the viewer acts as. */
  me: () => string;
  space: () => Thing;
  shown: () => Thing | null;
  /** The viewer's follows container, if they have one. */
  follows: () => string | null;
  /** Which of the being's lists is shown. */
  tab: { get: () => string | null; set: (t: string | null) => void };
  edit: () => void;
  back: () => string | null;
  icon: (meaning: string, label?: string) => JSX.Element;
  /** Where a person's picture is served as this space shows them, or null for none. */
  avatarOf: (who: { id: string; avatar?: Picture }) => string | null;
  /** Where a picture a view names is served. */
  picture: (p: Picture) => string;
}

export function profile(o: ProfileOptions, n: ProfileNeeds) {
  return { draw: () => <Profile o={o} n={n} /> };
}

function Profile(props: { o: ProfileOptions; n: ProfileNeeds }) {
  const { n } = props;
  const tabs = (): [string | null, string][] => props.o.tabs.map((label, i) => [i === 0 ? null : label.toLowerCase(), label]);
  const b = () => n.space();
  const being = () => {
    const t = b().typed;
    return t?.kind === "being" ? t : null;
  };
  const posts = () => being()?.posts ?? null;
  const following = createRead(n.changes, n.thing, () => {
    const f = being()?.follows ?? null;
    return f === null ? null : [f, 2];
  });
  const followers = createRead(n.changes, n.backlinks, () => {
    const p = posts();
    return p === null ? null : [p, "follows", 0];
  });
  const followingCount = () => {
    const v = readyValue(following());
    return v === null ? "–" : (v.relations ?? []).filter((r) => r.rel === "follows").length;
  };
  const followersCount = () => readyValue(followers())?.length ?? "–";
  const followTarget = () => {
    const f = n.follows();
    const p = posts();
    return f !== null && p !== null ? { follows: f, posts: p } : null;
  };
  return (
    <Show when={identityOf(b())}>
      {(p) => (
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
              <span class="profile-bar-name">{p().name}</span>
              <span class="profile-bar-count">{messages(n.shown() ?? b()).length} posts</span>
            </span>
          </div>
          <Banner class="profile-banner" colour={bannerColour(p())} src={pictureUrl(n.picture, p().bannerImage)} />
          <div class="profile-head">
            <Avatar id={b().id} name={p().name} size={134} src={n.avatarOf(p())} />
            <Show
              when={b().id === n.me()}
              fallback={
                <Show when={followTarget()} keyed>
                  {(f) => <Follow n={n} follows={f.follows} posts={f.posts} />}
                </Show>
              }
            >
              <button type="button" class="profile-edit" onClick={() => { n.edit(); }}>
                Edit profile
              </button>
            </Show>
          </div>
          <h1 class="profile-name">{p().name}</h1>
          <p class="profile-handle">{props.o.at + handle({ id: b().id, handle: p().handle }).slice(1)}</p>
          <Show when={p().bio !== ""}>
            <p class="profile-bio">{p().bio}</p>
          </Show>
          <p class="profile-facts">
            <Show when={p().pronouns !== ""}>
              <span class="profile-fact">{p().pronouns}</span>
            </Show>
            <Show when={p().since > 0}>
              <span class="profile-fact" data-fact="joined">
                {n.icon("calendar")} Joined {new Date(p().since).toLocaleDateString([], { month: "long", year: "numeric" })}
              </span>
            </Show>
          </p>
          <p class="profile-counts">
            <span class="profile-count">
              <b>{followingCount()}</b> Following
            </span>
            <span class="profile-count">
              <b>{followersCount()}</b> Followers
            </span>
          </p>
          <Show when={(b().linkedTo ?? []).length > 0}>
            <p class="profile-linked">You can see this is also {(b().linkedTo ?? []).map((l) => l.name).join(", ")}.</p>
          </Show>
          <nav class="profile-tabs" role="tablist" aria-label="Posts">
            <For each={tabs()}>
              {([k, label]) => (
                <button type="button" role="tab" aria-selected={n.tab.get() === k} data-tab={k ?? "posts"} onClick={() => { n.tab.set(k); }}>
                  {label}
                </button>
              )}
            </For>
          </nav>
        </header>
      )}
    </Show>
  );
}

function Follow(props: { n: ProfileNeeds; follows: string; posts: string }) {
  const { n } = props;
  const f = createRead(n.changes, n.thing, () => [props.follows, 2]);
  const following = () => (readyValue(f())?.relations ?? []).some((r) => r.rel === "follows" && r.to.id === props.posts);
  const changing = useFailure();
  const change = async () => {
    const was = following();
    const out = await n.act({ do: was ? "unrelate" : "relate", scope: props.follows, rel: "follows", to: props.posts });
    return !out.ok || was ? out : n.act({ do: "fetch", scope: props.posts });
  };
  return (
    <>
      <button type="button" class="profile-follow" aria-pressed={following()} onClick={() => void changing.attempt(change())}>
        <span class="profile-follow-label">{following() ? "Following" : "Follow"}</span>
      </button>
      <Failed reason={changing.failed()} />
    </>
  );
}
