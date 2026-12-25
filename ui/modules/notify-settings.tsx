/**
 * What the viewer hears about, for each place: a level for the space, one for what it shows (a
 * channel), and, placed inside items, one for each item (a thread, a post). The default ("Use Server
 * Default") leaves it to the place around it. A mute silences a place for a time and leaves its level
 * as it was.
 */
import { For, Show, type JSX } from "solid-js";
import type { Json, Key, Row } from "../../client/index.ts";
import { Failed, useFailure, type Answered } from "../../public/failure.tsx";
import { createMenu } from "../../public/menu.ts";
import { opt, options } from "../../public/space/options.ts";
import { clock } from "../../public/things.ts";
import { HEARS, type Hears } from "../parts/hearing.ts";

interface Level {
  label: string;
  hears: Hears;
}

/** How long a mute lasts, in minutes; null until the viewer takes it back. */
interface Duration {
  label: string;
  minutes: number | null;
}

/** Wording for each kind of target: the space, what it shows, an item. An empty one isn't offered there. */
interface PerTarget {
  space: string;
  shown: string;
  item: string;
}

const isObj = (v: Json | undefined): v is Record<string, Json> => typeof v === "object" && v !== null && !Array.isArray(v);

const levelsOf = (v: Json | undefined): Level[] =>
  Array.isArray(v) ? v.flatMap((t) => { const hears = isObj(t) ? HEARS.find((h) => h === t.hears) : undefined; return isObj(t) && typeof t.label === "string" && hears !== undefined ? [{ label: t.label, hears }] : []; }) : [];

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
  /** Each `{ label, hears }`: `everything` said there, `mentions` of the viewer and replies to them, or `nothing`. */
  levels: opt.json<Level[]>([{ label: "All messages", hears: "everything" }, { label: "Only @mentions", hears: "mentions" }, { label: "Nothing", hears: "nothing" }], levelsOf),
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
  durations: opt.json<Duration[]>(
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

export interface NotifySettingsNeeds {
  /** What the viewer chose to hear in a place; null for nothing chosen. */
  level: (place: Key) => Hears | null;
  /** Null takes the choice back. */
  hear: (place: Key, level: Hears | null) => Promise<Answered>;
  /** Until when a place is muted, in ms, or null for until it's taken back; undefined for not muted. */
  muted: (place: Key) => number | null | undefined;
  /** Mutes a place for that many minutes, or (null) until it's taken back; undefined takes it back. */
  mute: (place: Key, minutes: number | null | undefined) => Promise<Answered>;
  /** The space, where hearing about it is something of its own. */
  space: () => { id: Key; name: string } | null;
  /** What the space shows, where that isn't the space itself. */
  shown: () => { id: Key; name: string } | null;
  icon: (meaning: string, label?: string) => JSX.Element;
}

type Kind = keyof PerTarget;
interface Target {
  id: Key;
  label: string;
  kind: Kind;
}

export function notifySettings(o: NotifySettingsOptions, n: NotifySettingsNeeds) {
  const targets = (): Target[] => {
    const sp = n.space();
    const sh = n.shown();
    return [...(sh === null ? [] : [{ id: sh.id, label: o.shown.replace("{name}", sh.name), kind: "shown" as const }]), ...(sp === null ? [] : [{ id: sp.id, label: o.space.replace("{name}", sp.name), kind: "space" as const }])];
  };
  return {
    draw: () => <Show when={targets().length > 0}><Menu o={o} n={n} targets={targets()} /></Show>,
    item: (row: Row, depth: number) => (depth > 0 ? null : <Menu o={o} n={n} targets={[{ id: row.thing, label: o.item, kind: "item" }]} />),
  };
}

function Menu(props: { o: NotifySettingsOptions; n: NotifySettingsNeeds; targets: Target[] }) {
  const { o, n } = props;
  const menu = createMenu<HTMLButtonElement, HTMLDivElement>();
  const saving = useFailure();
  const labelOf = (h: Hears | null) => (h === null ? null : (o.levels.find((l) => l.hears === h)?.label ?? null));
  /** What a target's default amounts to: the level of the next target out that has one, else the fallback. */
  const inherited = (i: number): string => {
    for (const t of props.targets.slice(i + 1)) {
      const label = labelOf(n.level(t.id));
      if (label !== null) return label;
    }
    return o.fallback;
  };
  const silent = () => props.targets.some((t) => n.level(t.id) === "nothing" || n.muted(t.id) !== undefined);
  return (
    <span class="notify-settings">
      <button ref={menu.button} type="button" class="notify-settings-open" aria-haspopup="dialog" aria-expanded={menu.open()} data-muted={silent() ? "" : undefined} onClick={() => { menu.toggle(); }}>
        {n.icon("notifications", o.label)}
      </button>
      <div ref={menu.panel} class="notify-settings-panel" popover="manual" role="dialog" aria-label={o.label}>
        <Show when={menu.open()}>
          <For each={props.targets}>
            {(t, i) => {
              const offered = o.default[t.kind] !== "";
              const muteLabel = o.mute[t.kind];
              return (
                <fieldset class="notify-settings-target" data-target={t.kind}>
                  <legend>{t.label}</legend>
                  <Show when={muteLabel !== ""}>
                    <Show
                      when={n.muted(t.id) !== undefined}
                      fallback={
                        <details class="notify-mute">
                          <summary class="notify-mute-open">{muteLabel}</summary>
                          <div class="notify-mute-durations" role="group" aria-label={muteLabel}>
                            <For each={o.durations}>
                              {(d) => (
                                <button type="button" class="notify-mute-duration" onClick={() => void saving.attempt(n.mute(t.id, d.minutes))}>
                                  {d.label}
                                </button>
                              )}
                            </For>
                          </div>
                        </details>
                      }
                    >
                      <button type="button" class="notify-unmute" onClick={() => void saving.attempt(n.mute(t.id, undefined))}>
                        <span>{o.unmute[t.kind] === "" ? muteLabel : o.unmute[t.kind]}</span>
                        <Show when={n.muted(t.id)}>{(u) => <small class="notify-level-note">{o.mutedUntil.replace("{time}", clock(u()))}</small>}</Show>
                      </button>
                    </Show>
                  </Show>
                  <Show when={offered}>
                    <label class="notify-level" data-default="">
                      <input type="radio" name={`notify-${t.id}`} checked={n.level(t.id) === null} onChange={() => void saving.attempt(n.hear(t.id, null))} />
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
                        <input type="radio" name={`notify-${t.id}`} checked={n.level(t.id) === null ? !offered && l.label === inherited(i()) : n.level(t.id) === l.hears} onChange={() => void saving.attempt(n.hear(t.id, l.hears))} />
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
