/**
 * A space's invitations, as a page of its settings: each that still works with who made it, how many
 * times it's been used of how many, and when it expires, ended one by one; and pausing all of them
 * for a while.
 */
import { For, Show, type JSX } from "solid-js";
import type { Json, Key } from "../../client/index.ts";
import { Avatar, Ready } from "../../public/common.tsx";
import { Failed, Said, useFailure, type Answered } from "../../public/failure.tsx";
import { createMenu } from "../../public/menu.ts";
import { opt, options } from "../../public/space/options.ts";
import type { Loaded } from "../../public/space/read.ts";
import { clock } from "../../public/things.ts";
import type { Shown } from "../people.ts";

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
  /** The same, where no time was said. */
  stopped: opt.text("Invites are paused. Nobody can join with an invite link until they're resumed."),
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

/** Times are in ms; null is never, or without end. */
export interface Invitation {
  code: string;
  by: Key;
  until: number | null;
  used: number;
  most: number | null;
}

export interface SpaceInvitesNeeds {
  /** Those that still work, newest first. */
  invites: () => Loaded<readonly Invitation[]>;
  who: (id: Key) => Shown;
  end: (code: string) => Promise<Answered>;
  /** Until when they're paused; undefined while they aren't. */
  paused: () => { until: number | null } | undefined;
  /** Pauses them until then; undefined opens them again. */
  pause: (until: number | undefined) => Promise<Answered>;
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

export function InvitesPage(props: { o: SpaceInvitesOptions; n: SpaceInvitesNeeds }) {
  const { o, n } = props;
  const doing = useFailure();
  const invites = () => { const l = n.invites(); return l.state === "ready" ? l.value : []; };
  const menu = createMenu<HTMLButtonElement, HTMLDivElement>();
  const pause = (minutes: number | null) => {
    menu.set(false);
    void doing.attempt(n.pause(minutes === null ? undefined : n.now() + minutes * 60_000));
  };
  const said = () => {
    const p = n.paused();
    return p === undefined ? null : p.until === null ? o.stopped : o.paused.replace("{time}", clock(p.until));
  };
  return (
    <div class="space-invites">
      <header class="space-invites-head">
        <h1>{o.title}</h1>
        <Show
          when={n.paused() === undefined}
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
      <Said text={said()}>{(t) => <p class="space-invites-paused">{t}</p>}</Said>
      <p class="settings-note">{o.intro}</p>
      <Failed reason={doing.failed()} />
      <Ready load={n.invites()}>
        {() => (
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
              <For each={invites()} fallback={<tr><td colSpan={4} class="empty">{o.empty}</td></tr>}>
                {(i) => (
                  <tr class="space-invite" data-invite={i.code}>
                    <td class="space-invite-by">
                      <Avatar id={i.by} name={n.who(i.by).name} size={24} src={n.who(i.by).picture} /> {n.who(i.by).name}
                    </td>
                    <td>{i.most === null ? i.used : `${String(i.used)} / ${String(i.most)}`}</td>
                    <td>
                      <Show when={i.until} fallback="Never">{(at) => <time datetime={new Date(at()).toISOString()}>{untilIn(at(), n.now())}</time>}</Show>
                    </td>
                    <td>
                      <button type="button" class="space-invite-revoke" aria-label="Revoke invite" onClick={() => { void doing.attempt(n.end(i.code)); }}>
                        {n.icon("close")}
                      </button>
                    </td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        )}
      </Ready>
    </div>
  );
}
