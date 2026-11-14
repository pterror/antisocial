/**
 * A space's invites, for its admins: the node's invite links that grant roles on the space, each with
 * who made it, how many times it's been used of how many, and when it expires, revoked one by one;
 * and pausing every invite to the space for a while. Read and revoked through the node's API as the
 * viewer, as any program holding their token would; the node answers only an admin of the space.
 *
 * A pause is the space's `invitesPaused` prop, the time it ends (ms since the epoch): whoever may
 * set the space's props may pause (rights per prop would narrow that to its admins), and the node
 * refuses to make or take an invite to the space until then. The links themselves can't be shown
 * again: the node keeps only a digest of each. The space's settings draw it (`spaceInvitesSection`).
 */
import { For, Show, type JSX } from "solid-js";
import type { Action, Json, Outcome } from "../../../src/actions.ts";
import { Avatar } from "../../common.tsx";
import { clock } from "../../things.ts";
import { Failed, Said, useFailure } from "../../failure.tsx";
import { createMenu } from "../../menu.ts";
import { opt, options, type Obj } from "../options.ts";
import { createRead, readyValue } from "../read.ts";

interface Pause {
  label: string;
  minutes: number;
}

const pausesOf = (v: Json | undefined): Pause[] =>
  Array.isArray(v) ? v.flatMap((p) => (typeof p === "object" && p !== null && !Array.isArray(p) && typeof p.label === "string" && typeof p.minutes === "number" && p.minutes > 0 ? [{ label: p.label, minutes: p.minutes }] : [])) : [];

export const spaceInvitesOptions = options({
  title: opt.text("Invites"),
  intro: opt.text("Here's a list of all active invite links. You can revoke any one."),
  pause: opt.text("Pause Invites"),
  resume: opt.text("Resume Invites"),
  /** Under the title while paused; `{time}` is when it ends. */
  paused: opt.text("Invites are paused until {time}. Nobody can join with an invite link until then."),
  pauses: opt.json(
    [
      { label: "For 1 hour", minutes: 60 },
      { label: "For 6 hours", minutes: 360 },
      { label: "For 12 hours", minutes: 720 },
      { label: "For 24 hours", minutes: 1440 },
    ],
    pausesOf,
  ),
  empty: opt.text("No invites yet. Make one from Invite People."),
});

export type SpaceInvitesOptions = ReturnType<typeof spaceInvitesOptions.decode>;
export const decodeSpaceInvites = (o: Obj): SpaceInvitesOptions => spaceInvitesOptions.decode(o);

export interface SpaceInvite {
  id: string;
  by: { id: string; name: string } | null;
  made: number;
  expires: number;
  uses: number;
  maxUses: number;
  state: string;
}

export interface SpaceInvitesNeeds {
  changes: (listener: () => void) => () => void;
  invites: (space: string) => Promise<{ ok: true; invites: SpaceInvite[]; paused: number | null } | { ok: false; reason: string }>;
  revoke: (space: string, id: string) => Promise<Outcome>;
  act: (action: Action) => Promise<Outcome>;
  space: () => string;
  now: () => number;
  icon: (meaning: string, label?: string) => JSX.Element;
}

/** How long until `at`, as a chat platform's invite list counts it down ("6d 23h", "4h 12m", "9m"). */
export function untilIn(at: number, now: number): string {
  const m = Math.max(0, Math.floor((at - now) / 60_000));
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  if (d > 0) return `${String(d)}d ${String(h)}h`;
  if (h > 0) return `${String(h)}h ${String(m % 60)}m`;
  return `${String(m)}m`;
}

/** Draws nothing of its own: its entry in a composition carries the options the space's settings draw it with. */
export function spaceInvites() {
  return {};
}

/** The space's invites, as its settings draw them. */
export function spaceInvitesSection(o: SpaceInvitesOptions, n: SpaceInvitesNeeds): () => JSX.Element {
  return () => <Invites o={o} n={n} />;
}

function Invites(props: { o: SpaceInvitesOptions; n: SpaceInvitesNeeds }) {
  const { o, n } = props;
  const loaded = createRead(n.changes, n.invites, () => [n.space()]);
  const answer = () => readyValue(loaded());
  const doing = useFailure();
  const menu = createMenu<HTMLButtonElement, HTMLDivElement>();
  const pause = (minutes: number | null) => {
    menu.set(false);
    void doing.attempt(n.act({ do: "set", scope: n.space(), prop: "invitesPaused", value: minutes === null ? null : n.now() + minutes * 60_000 }));
  };
  const live = () => {
    const a = answer();
    return a?.ok === true ? a.invites.filter((i) => i.state === "live") : [];
  };
  const refused = () => {
    const a = answer();
    return a !== null && !a.ok ? a.reason : null;
  };
  const paused = () => {
    const a = answer();
    return a?.ok === true ? a.paused : null;
  };
  return (
    <div class="space-invites">
      <header class="space-invites-head">
        <h1>{o.title}</h1>
        <Show
          when={paused() === null}
          fallback={
            <button type="button" class="space-invites-pause" data-paused="" onClick={() => { pause(null); }}>
              {o.resume}
            </button>
          }
        >
          <button ref={menu.button} type="button" class="space-invites-pause" aria-haspopup="menu" aria-expanded={menu.open()} onClick={() => { menu.toggle(); }}>
            {o.pause}
          </button>
          <div ref={menu.panel} class="space-invites-pauses" popover="manual" role="menu" aria-label={o.pause}>
            <Show when={menu.open()}>
              <For each={o.pauses}>
                {(p) => (
                  <button type="button" role="menuitem" onClick={() => { pause(p.minutes); }}>
                    {p.label}
                  </button>
                )}
              </For>
            </Show>
          </div>
        </Show>
      </header>
      <Said text={(() => { const until = paused(); return until === null ? null : o.paused.replace("{time}", clock(until)); })()}>{(t) => <p class="space-invites-paused">{t}</p>}</Said>
      <p class="settings-note">{o.intro}</p>
      <Failed reason={doing.failed()} />
      <Show when={answer() !== null} fallback={<span class="loading" />}>
          <Show when={refused()} fallback={
            <table class="space-invites-table">
              <thead>
                <tr>
                  <th scope="col">Inviter</th>
                  <th scope="col">Uses</th>
                  <th scope="col">Expires</th>
                  <th scope="col">
                    <span class="visually-hidden">Revoke</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                <For each={live()} fallback={<tr><td colSpan={4} class="empty">{o.empty}</td></tr>}>
                  {(i) => (
                    <tr class="space-invite" data-invite={i.id}>
                      <td class="space-invite-by">
                        <Show when={i.by} fallback="this node">
                          {(b) => (
                            <>
                              <Avatar id={b().id} name={b().name} size={24} /> {b().name}
                            </>
                          )}
                        </Show>
                      </td>
                      <td>
                        {i.uses} / {i.maxUses}
                      </td>
                      <td>
                        <time datetime={new Date(i.expires).toISOString()}>{untilIn(i.expires, n.now())}</time>
                      </td>
                      <td>
                        <button type="button" class="space-invite-revoke" aria-label="Revoke invite" onClick={() => { void doing.attempt(n.revoke(n.space(), i.id)); }}>
                          {n.icon("close")}
                        </button>
                      </td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          }>
            {(r) => <p class="problem">{r()}</p>}
          </Show>
      </Show>
    </div>
  );
}
