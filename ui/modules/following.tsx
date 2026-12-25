/**
 * Following people, one capability for every site: the button with its Following and Follow back,
 * the requests to follow a private page, and whether the viewer's own page is private. A follow of a
 * private page is a request until its owner lets the follower in, or leaves it be.
 */
import { createSignal, For, Show, type JSX } from "solid-js";
import type { Key } from "../../client/index.ts";
import { Avatar } from "../../public/common.tsx";
import type { Question } from "../../public/confirm.tsx";
import { Failed, useFailure, type Answered } from "../../public/failure.tsx";
import { opt, options } from "../../public/space/options.ts";
import type { FollowState } from "../parts/profiles.ts";
import type { Shown } from "../people.ts";

export const followingOptions = options({
  /** What it draws placed in the layout: nothing (the entry says how the site follows, for the parts that follow), the button for the person shown, the viewer's follow requests, or whether their page is private. */
  part: opt.choice(["", "button", "requests", "privacy"] as const, ""),
  follow: opt.text("Follow"),
  following: opt.text("Following"),
  back: opt.text("Follow back"),
  requested: opt.text("Requested"),
  /** What a Following button says under the pointer ("Unfollow"); empty to keep saying Following. */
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
});

export type FollowingOptions = ReturnType<typeof followingOptions.decode>;

export interface FollowButtonNeeds {
  /** How the viewer stands to them; null while it isn't known, and for the viewer themselves. */
  state: () => FollowState | null;
  name: () => string;
  follow: (yes: boolean) => Promise<Answered>;
  /** Asks before going ahead, where the composition asks. */
  confirm: ((q: Question) => Promise<boolean>) | null;
}

export interface FollowingNeeds {
  /** The button for the person shown, where a person's page is shown. */
  button: () => JSX.Element;
  /** Who asked to follow the viewer and has no answer, latest first. */
  requests: () => readonly Shown[];
  /** Lets them in, or leaves them out of the requests. */
  answer: (who: Key, yes: boolean) => Promise<Answered>;
  /** A person's page, where the site has one. */
  person: (id: Key) => string | null;
  /** Whether the viewer's page is private; null while it isn't known. */
  isPrivate: () => boolean | null;
  setPrivate: (yes: boolean) => Promise<Answered>;
}

export function following(o: FollowingOptions, n: FollowingNeeds) {
  return { draw: () => (o.part === "requests" ? <FollowRequests o={o} n={n} /> : o.part === "privacy" ? <Privacy o={o} n={n} /> : o.part === "button" ? n.button() : null) };
}

/** Follow, Following, Follow back or Requested for one person, as the options word them, pressing each doing what it says. */
export function FollowButton(props: { o: FollowingOptions; n: FollowButtonNeeds }) {
  const { o, n } = props;
  const changing = useFailure();
  const asking = (text: string, yes: string): Promise<boolean> => (text === "" || n.confirm === null ? Promise.resolve(true) : n.confirm({ title: text.replaceAll("{name}", n.name()), body: "", yes, grave: false }));
  const press = async (): Promise<Answered> => {
    const s = n.state();
    if (s === "following") return (await asking(o.ask, o.unfollow === "" ? "Unfollow" : o.unfollow)) ? n.follow(false) : { ok: true };
    if (s === "requested") return (await asking(o.cancel, "Cancel request")) ? n.follow(false) : { ok: true };
    return n.follow(true);
  };
  const LABELS: Record<FollowState, string> = { follow: o.follow, back: o.back, following: o.following, requested: o.requested };
  return (
    <Show when={n.state()}>
      {(s) => (
        <span class="following">
          <button type="button" class="following-button" data-state={s()} aria-pressed={s() === "following" || s() === "requested"} onClick={() => void changing.attempt(press())}>
            <span class="following-label">{LABELS[s()]}</span>
            <Show when={s() === "following" && o.unfollow !== ""}>
              <span class="following-unfollow">{o.unfollow}</span>
            </Show>
          </button>
          <Failed reason={changing.failed()} />
        </span>
      )}
    </Show>
  );
}

/** The viewer's follow requests with Confirm and Delete, opened from a line naming who asked. */
export function FollowRequests(props: { o: FollowingOptions; n: Pick<FollowingNeeds, "requests" | "answer" | "person"> }) {
  const { o, n } = props;
  const [open, setOpen] = createSignal(false);
  const acting = useFailure();
  const others = () => n.requests().length - 1;
  return (
    <Show when={n.requests().length > 0} fallback={o.noRequests === "" ? null : <p class="empty follow-requests-empty">{o.noRequests}</p>}>
      <section class="follow-requests" aria-label={o.requests}>
        <button type="button" class="follow-requests-open" aria-expanded={open()} onClick={() => setOpen(!open())}>
          <span class="follow-requests-avatars">
            <For each={n.requests().slice(0, 2)}>{(p) => <Avatar id={p.id} name={p.name} size={32} src={p.picture} />}</For>
          </span>
          <span class="follow-requests-text">
            <strong>{o.requests}</strong>
            <span class="follow-requests-who">
              {n.requests()[0]?.name}
              <Show when={others() > 0}> + {others()} {others() === 1 ? "other" : "others"}</Show>
            </span>
          </span>
          <span class="follow-requests-count">{n.requests().length}</span>
        </button>
        <Show when={open()}>
          <ul class="follow-requests-list">
            <For each={n.requests()}>
              {(p) => (
                <li class="follow-request" data-who={p.id}>
                  <a class="follow-request-who" href={n.person(p.id) ?? undefined}>
                    <Avatar id={p.id} name={p.name} size={44} src={p.picture} />
                    <span class="follow-request-name">{p.name}</span>
                  </a>
                  <button type="button" class="follow-request-confirm primary" onClick={() => void acting.attempt(n.answer(p.id, true))}>
                    {o.confirm}
                  </button>
                  <button type="button" class="follow-request-decline secondary" onClick={() => void acting.attempt(n.answer(p.id, false))}>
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

function Privacy(props: { o: FollowingOptions; n: FollowingNeeds }) {
  const { o, n } = props;
  const changing = useFailure();
  return (
    <Show when={n.isPrivate() !== null}>
      <section class="following-privacy" aria-label={o.privacy}>
        <label class="following-privacy-row">
          <span class="following-privacy-label">{o.privacy}</span>
          <input type="checkbox" role="switch" class="following-privacy-switch" checked={n.isPrivate() === true} onChange={(e) => { const box = e.currentTarget; void changing.attempt(n.setPrivate(box.checked)).then((done) => { if (!done.ok) box.checked = n.isPrivate() === true; }); }} />
        </label>
        <p class="following-privacy-note">{o.privacyNote}</p>
        <Failed reason={changing.failed()} />
      </section>
    </Show>
  );
}
