/**
 * What the viewer hears about, per place: a level for the space, one for what it shows (a channel),
 * and, placed inside items, one for each item (a thread, a post). A level is a named list of causes
 * (src/notifications.ts); the levels offered are the composition's, and the default ("Use Server
 * Default") leaves the choice to the place around it. The choice is the viewer's own setting
 * `notify`, a map from a scope to the causes heard there.
 *
 * A mute silences a place for a time and leaves its level as it was: the viewer's setting
 * `notify.mute`, a map from a scope to when the mute ends (ms since the epoch), or null for until
 * it's taken back. It is the viewer's own setting, so its end needs no grant: whatever reads the
 * setting (the notices stand-in, this menu) honours it.
 */
import { For, Show, type JSX } from "solid-js";
import type { Json } from "../../../src/actions.ts";
import { createMenu } from "../../menu.ts";
import { Failed, useFailure, type Answered } from "../../failure.tsx";
import { clock } from "../../things.ts";
import { opt, options, type Obj } from "../options.ts";

interface Level {
  label: string;
  causes: string[];
}

/** How long a mute lasts, in minutes; null until the viewer takes it back. */
interface Duration {
  label: string;
  minutes: number | null;
}

/** Wording per kind of target: the space, what it shows, an item. An empty one isn't offered there. */
interface PerTarget {
  space: string;
  shown: string;
  item: string;
}

const isObj = (v: Json | undefined): v is Record<string, Json> => typeof v === "object" && v !== null && !Array.isArray(v);

const levelsOf = (v: Json | undefined): Level[] =>
  Array.isArray(v) ? v.flatMap((t) => (isObj(t) && typeof t.label === "string" && Array.isArray(t.causes) ? [{ label: t.label, causes: t.causes.filter((c): c is string => typeof c === "string") }] : [])) : [];

const durationsOf = (v: Json | undefined): Duration[] =>
  Array.isArray(v) ? v.flatMap((d) => (isObj(d) && typeof d.label === "string" && (d.minutes === null || (typeof d.minutes === "number" && d.minutes > 0)) ? [{ label: d.label, minutes: d.minutes }] : [])) : [];

const perTarget = (fallback: PerTarget) => (v: Json | undefined): PerTarget => {
  const o = isObj(v) ? v : {};
  const pick = (k: keyof PerTarget) => (typeof o[k] === "string" ? o[k] : fallback[k]);
  return { space: pick("space"), shown: pick("shown"), item: pick("item") };
};

const DEFAULTS: PerTarget = { space: "Default", shown: "Default", item: "Default" };
const NO_MUTE: PerTarget = { space: "", shown: "", item: "" };

export const notifySettingsOptions = options({
  label: opt.text("Notification settings"),
  levels: opt.json(
    [
      { label: "All messages", causes: ["in", "mention", "born", "rel"] },
      { label: "Only @mentions", causes: ["mention/you", "mention/role", "born/message/message"] },
      { label: "Nothing", causes: [] },
    ],
    levelsOf,
  ),
  /** What each target is called; `{name}` is the place's name. */
  space: opt.text("{name}"),
  shown: opt.text("{name}"),
  item: opt.text("This conversation"),
  /** The level that leaves the choice to the place around, as each target words it; empty for not offered there. */
  default: opt.json({ ...DEFAULTS }, perTarget(DEFAULTS)),
  /** Which level is heard where nothing is set anywhere, by its label: what the outermost default amounts to. */
  fallback: opt.text(""),
  /** Muting a target, as each words it; empty for no mute there. */
  mute: opt.json({ ...NO_MUTE }, perTarget(NO_MUTE)),
  unmute: opt.json({ ...NO_MUTE }, perTarget(NO_MUTE)),
  durations: opt.json(
    [
      { label: "For 15 Minutes", minutes: 15 },
      { label: "For 1 Hour", minutes: 60 },
      { label: "For 3 Hours", minutes: 180 },
      { label: "For 8 Hours", minutes: 480 },
      { label: "For 24 Hours", minutes: 1440 },
      { label: "Until I turn it back on", minutes: null },
    ],
    durationsOf,
  ),
  /** Under a muted target's unmute; `{time}` is when it ends. */
  mutedUntil: opt.text("Muted until {time}"),
});

export type NotifySettingsOptions = ReturnType<typeof notifySettingsOptions.decode>;
export const decodeNotifySettings = (o: Obj): NotifySettingsOptions => notifySettingsOptions.decode(o);

type Map = Readonly<Record<string, readonly string[]>>;

interface Setting {
  get: () => Json | undefined;
  set: (v: Json) => Promise<Answered>;
}

export interface NotifySettingsNeeds {
  /** The viewer's `notify` setting. */
  setting: Setting;
  /** The viewer's `notify.mute` setting. */
  mutes: Setting;
  space: () => { id: string; name: string };
  /** What the space shows, when that isn't the space itself. */
  shown: () => { id: string; name: string } | null;
  /** Now, in ms since the epoch. */
  now: () => number;
  icon: (meaning: string, label?: string) => JSX.Element;
}

const mapOf = (v: Json | undefined): Map => (isObj(v) ? Object.fromEntries(Object.entries(v).flatMap(([k, c]) => (Array.isArray(c) ? [[k, c.filter((x): x is string => typeof x === "string")]] : []))) : {});

/** The viewer's mutes, scope to when each ends (null: until taken back). */
const mutesOf = (v: Json | undefined): Readonly<Record<string, number | null>> => (isObj(v) ? Object.fromEntries(Object.entries(v).flatMap(([k, u]) => (u === null || typeof u === "number" ? [[k, u]] : []))) : {});

/** Whether `scope` is muted at `now`. */
export const mutedAt = (v: Json | undefined, scope: string, now: number): boolean => {
  const all = mutesOf(v);
  if (!(scope in all)) return false;
  const until = all[scope];
  return until === null || (until !== undefined && until > now);
};

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));

type Kind = keyof PerTarget;
interface Target {
  id: string;
  label: string;
  kind: Kind;
}

export function notifySettings(o: NotifySettingsOptions, n: NotifySettingsNeeds) {
  const targets = (): Target[] => {
    const sp = n.space();
    const sh = n.shown();
    return [...(sh === null || sh.id === sp.id ? [] : [{ id: sh.id, label: o.shown.replace("{name}", sh.name), kind: "shown" as const }]), { id: sp.id, label: o.space.replace("{name}", sp.name), kind: "space" as const }];
  };
  return {
    draw: () => <Menu o={o} n={n} targets={targets()} />,
    item: (item: { id: string }, depth: number) => (depth > 0 ? null : <Menu o={o} n={n} targets={[{ id: item.id, label: o.item, kind: "item" }]} />),
  };
}

function Menu(props: { o: NotifySettingsOptions; n: NotifySettingsNeeds; targets: Target[] }) {
  const { o, n } = props;
  const menu = createMenu<HTMLButtonElement, HTMLDivElement>();
  const saving = useFailure();
  const current = (scope: string) => mapOf(n.setting.get())[scope];
  const choose = (scope: string, causes: readonly string[] | null) => {
    const rest = Object.fromEntries(Object.entries(mapOf(n.setting.get())).filter(([k]) => k !== scope).map(([k, v]) => [k, [...v]]));
    void saving.attempt(n.setting.set(causes === null ? rest : { ...rest, [scope]: [...causes] }));
  };
  const mute = (scope: string, minutes: number | null | undefined) => {
    const rest = Object.fromEntries(Object.entries(mutesOf(n.mutes.get())).filter(([k]) => k !== scope));
    void saving.attempt(n.mutes.set(minutes === undefined ? rest : { ...rest, [scope]: minutes === null ? null : n.now() + minutes * 60_000 }));
  };
  const isMuted = (scope: string) => mutedAt(n.mutes.get(), scope, n.now());
  const levelOf = (scope: string): Level | null => {
    const c = current(scope);
    return c === undefined ? null : (o.levels.find((l) => same(c, l.causes)) ?? null);
  };
  /** What a target's default amounts to: the level of the next target out that has one, else the fallback. */
  const inherited = (i: number): string => {
    for (const t of props.targets.slice(i + 1)) {
      const l = levelOf(t.id);
      if (l !== null) return l.label;
    }
    return o.fallback;
  };
  const silent = () => props.targets.some((t) => current(t.id)?.length === 0 || isMuted(t.id));
  return (
    <span class="notify-settings">
      <button ref={menu.button} type="button" class="notify-settings-open" aria-haspopup="dialog" aria-expanded={menu.open()} data-muted={silent() ? "" : undefined} onClick={() => { menu.toggle(); }}>
        {n.icon("notifications", o.label)}
      </button>
      <div ref={menu.panel} class="notify-settings-panel" popover="manual" role="dialog" aria-label={o.label}>
        <Show when={menu.open()}>
          <For each={props.targets}>
            {(t, i) => {
              const offered = () => o.default[t.kind] !== "";
              const muteLabel = o.mute[t.kind];
              const until = () => mutesOf(n.mutes.get())[t.id];
              return (
                <fieldset class="notify-settings-target" data-target={t.kind}>
                  <legend>{t.label}</legend>
                  <Show when={muteLabel !== ""}>
                    <Show
                      when={isMuted(t.id)}
                      fallback={
                        <details class="notify-mute">
                          <summary class="notify-mute-open">{muteLabel}</summary>
                          <div class="notify-mute-durations" role="group" aria-label={muteLabel}>
                            <For each={o.durations}>
                              {(d) => (
                                <button type="button" class="notify-mute-duration" onClick={() => { mute(t.id, d.minutes); }}>
                                  {d.label}
                                </button>
                              )}
                            </For>
                          </div>
                        </details>
                      }
                    >
                      <button type="button" class="notify-unmute" onClick={() => { mute(t.id, undefined); }}>
                        <span>{o.unmute[t.kind] === "" ? muteLabel : o.unmute[t.kind]}</span>
                        <Show when={until()}>{(u) => <small class="notify-level-note">{o.mutedUntil.replace("{time}", clock(u()))}</small>}</Show>
                      </button>
                    </Show>
                  </Show>
                  <Show when={offered()}>
                    <label class="notify-level" data-default="">
                      <input type="radio" name={`notify-${t.id}`} checked={current(t.id) === undefined} onChange={() => { choose(t.id, null); }} />
                      <span class="notify-level-words">
                        <span>{o.default[t.kind]}</span>
                        <Show when={inherited(i()) !== ""}>
                          <small class="notify-level-note">{inherited(i())}</small>
                        </Show>
                      </span>
                    </label>
                  </Show>
                  <For each={o.levels}>
                    {(l) => (
                      <label class="notify-level">
                        <input type="radio" name={`notify-${t.id}`} checked={current(t.id) === undefined ? !offered() && l.label === inherited(i()) : same(current(t.id) ?? [], l.causes)} onChange={() => { choose(t.id, l.causes); }} />
                        <span>{l.label}</span>
                      </label>
                    )}
                  </For>
                </fieldset>
              );
            }}
          </For>
          <Failed reason={saving.failed()} />
        </Show>
      </div>
    </span>
  );
}
