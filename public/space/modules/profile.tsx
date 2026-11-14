/**
 * A being as a profile page: a bar with their name and post count, banner, picture, Edit profile or
 * Follow, names, bio, when they joined, following and follower counts, and tabs over their posts.
 */
import type { JSX } from "preact";
import type { Action, Outcome } from "../../../src/actions.ts";
import { messages, type Thing } from "../../things.ts";
import { useRead } from "../read.ts";
import { Avatar, handle } from "../../common.tsx";
import { Failed, useFailure } from "../../failure.tsx";
import { bannerColour, identityOf } from "../identity.tsx";

/** A profile shows the being's own posts. */
export const profileTarget = (_o: unknown, at: { space: Thing }): string | null => (at.space.typed?.kind === "being" ? at.space.typed.posts : null);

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
}

export function profile(_o: unknown, n: ProfileNeeds) {
  return { draw: () => <Profile n={n} /> };
}

const TABS: [string | null, string][] = [[null, "Posts"], ["media", "Media"]];

function Profile(props: { n: ProfileNeeds }) {
  const { n } = props;
  const b = n.space();
  const p = identityOf(b);
  const posts = b.typed?.kind === "being" ? b.typed.posts : null;
  const theirFollows = b.typed?.kind === "being" ? b.typed.follows : null;
  const following = useRead(n.changes, n.thing, theirFollows === null ? null : [theirFollows, 2]);
  const followers = useRead(n.changes, n.backlinks, posts === null ? null : [posts, "follows", 0]);
  if (p === null) return null;
  const follows = n.follows();
  const count = messages(n.shown() ?? b).length;
  const tab = n.tab.get();
  const back = n.back();
  return (
    <header class="profile">
      <div class="profile-bar">
        {back !== null && (
          <a class="profile-back" href={back}>
            {n.icon("back", "Back")}
          </a>
        )}
        <span class="profile-bar-names">
          <span class="profile-bar-name">{p.name}</span>
          <span class="profile-bar-count">{count} posts</span>
        </span>
      </div>
      <div class="profile-banner" style={{ "--banner": bannerColour(p) }} />
      <div class="profile-head">
        <Avatar id={b.id} name={p.name} size={134} />
        {b.id === n.me() ? (
          <button type="button" class="profile-edit" onClick={n.edit}>
            Edit profile
          </button>
        ) : (
          posts !== null && follows !== null && <Follow n={n} follows={follows} posts={posts} />
        )}
      </div>
      <h1 class="profile-name">{p.name}</h1>
      <p class="profile-handle">{handle({ id: b.id, handle: p.handle })}</p>
      {p.bio !== "" && <p class="profile-bio">{p.bio}</p>}
      <p class="profile-facts">
        {p.pronouns !== "" && <span class="profile-fact">{p.pronouns}</span>}
        {p.since > 0 && (
          <span class="profile-fact" data-fact="joined">
            {n.icon("calendar")} Joined {new Date(p.since).toLocaleDateString([], { month: "long", year: "numeric" })}
          </span>
        )}
      </p>
      <p class="profile-counts">
        <span class="profile-count">
          <b>{following.state === "ready" ? (following.value.relations ?? []).filter((r) => r.rel === "follows").length : "–"}</b> Following
        </span>
        <span class="profile-count">
          <b>{followers.state === "ready" ? followers.value.length : "–"}</b> Followers
        </span>
      </p>
      {(b.linkedTo ?? []).length > 0 && <p class="profile-linked">You can see this is also {(b.linkedTo ?? []).map((l) => l.name).join(", ")}.</p>}
      <nav class="profile-tabs" role="tablist" aria-label="Posts">
        {TABS.map(([k, label]) => (
          <button key={label} type="button" role="tab" aria-selected={tab === k} data-tab={k ?? "posts"} onClick={() => { n.tab.set(k); }}>
            {label}
          </button>
        ))}
      </nav>
    </header>
  );
}

function Follow(props: { n: ProfileNeeds; follows: string; posts: string }) {
  const { n } = props;
  const f = useRead(n.changes, n.thing, [props.follows, 2]);
  const following = f.state === "ready" && (f.value.relations ?? []).some((r) => r.rel === "follows" && r.to.id === props.posts);
  const changing = useFailure();
  const change = async () => {
    const out = await n.act({ do: following ? "unrelate" : "relate", scope: props.follows, rel: "follows", to: props.posts });
    return !out.ok || following ? out : n.act({ do: "fetch", scope: props.posts });
  };
  return (
    <>
      <button type="button" class="profile-follow" aria-pressed={following} onClick={() => void changing.attempt(change())}>
        <span class="profile-follow-label">{following ? "Following" : "Follow"}</span>
      </button>
      <Failed reason={changing.failed} />
    </>
  );
}
