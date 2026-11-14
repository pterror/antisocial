/**
 * A being as a profile page: a bar with their name and post count, banner, picture, Edit profile or
 * Follow, names, bio, when they joined, following and follower counts, and tabs over their posts.
 */
import { For, Show, type JSX } from "solid-js";
import type { Json } from "../../../src/actions.ts";
import { messages, type Thing } from "../../things.ts";
import { Avatar, Banner, handle, pictureUrl } from "../../common.tsx";
import type { Picture } from "../../../src/kinds.ts";
import { bannerColour, identityOf } from "../identity.tsx";
import { opt, options, type Obj } from "../options.ts";

export const profileOptions = options({
  /** Which of the being's own places the profile shows: `posts`, `gallery`, `stories`. */
  of: opt.choice(["posts", "gallery", "stories"] as const, "posts"),
  /** The tabs over it, each a label; the first shows everything, a second labelled "Media" only items with pictures. */
  tabs: opt.texts(["Posts", "Media"]),
  /** Written before the handle ("@"; none for a bare username, as Instagram writes it). */
  at: opt.text("@"),
  /** The counts shown, in order, each a label after its number. */
  counts: opt.json<Count[]>([{ count: "following", label: "Following" }, { count: "followers", label: "Followers" }], countsOf),
});

interface Count {
  count: "following" | "followers";
  label: string;
}

function countsOf(v: Json | undefined): Count[] {
  return Array.isArray(v) ? v.flatMap((c) => (typeof c === "object" && c !== null && !Array.isArray(c) && (c.count === "following" || c.count === "followers") && typeof c.label === "string" ? [{ count: c.count, label: c.label }] : [])) : [];
}

export type ProfileOptions = ReturnType<typeof profileOptions.decode>;
export const decodeProfile = (o: Obj): ProfileOptions => profileOptions.decode(o);

/** A profile shows the being's own place the options name. */
export const profileTarget = (o: ProfileOptions, at: { space: Thing }): string | null => (at.space.typed?.kind === "being" ? at.space.typed[o.of] : null);

export interface ProfileNeeds {
  /** The being the viewer acts as. */
  me: () => string;
  space: () => Thing;
  shown: () => Thing | null;
  /** The button following the person, where the site follows people. */
  follow: ((who: { id: string; name: string }) => JSX.Element) | null;
  /** How many the person follows and how many follow them; null until known. */
  counts: (who: () => string) => { following: () => number | null; followers: () => number | null };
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
  const counts = n.counts(() => b().id);
  const counted = (c: Count) => (c.count === "following" ? counts.following() : counts.followers()) ?? "–";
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
              <span class="profile-bar-count">{messages(n.shown() ?? b()).length} {messages(n.shown() ?? b()).length === 1 ? "post" : "posts"}</span>
            </span>
          </div>
          <Banner class="profile-banner" colour={bannerColour(p())} src={pictureUrl(n.picture, p().bannerImage)} />
          <div class="profile-head">
            <Avatar id={b().id} name={p().name} size={134} src={n.avatarOf(p())} />
            <Show
              when={b().id === n.me()}
              fallback={being() === null ? null : n.follow?.({ id: b().id, name: p().name })}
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
            <For each={props.o.counts}>
              {(c) => (
                <span class="profile-count" data-count={c.count}>
                  <b>{counted(c)}</b> {c.label}
                </span>
              )}
            </For>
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
