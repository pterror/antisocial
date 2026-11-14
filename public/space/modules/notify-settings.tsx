/**
 * What the viewer hears about, per place: a level for the space, one for what it shows (a channel),
 * and, placed inside items, one for each item (a thread, a post). A level is a named list of causes
 * (src/notifications.ts); the levels offered are the composition's, and "Default" leaves the choice
 * to the place around it. The choice is the viewer's own setting `notify`, a map from a scope to the
 * causes heard there.
 */
import { For, Show, type JSX } from "solid-js";
import type { Json } from "../../../src/actions.ts";
import { createMenu } from "../../menu.ts";
import { Failed, useFailure, type Answered } from "../../failure.tsx";
import { opt, options, type Obj } from "../options.ts";

interface Level {
  label: string;
  causes: string[];
}

const levelsOf = (v: Json | undefined): Level[] =>
  Array.isArray(v)
    ? v.flatMap((t) => (typeof t === "object" && t !== null && !Array.isArray(t) && typeof t.label === "string" && Array.isArray(t.causes) ? [{ label: t.label, causes: t.causes.filter((c): c is string => typeof c === "string") }] : []))
    : [];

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
});

export type NotifySettingsOptions = ReturnType<typeof notifySettingsOptions.decode>;
export const decodeNotifySettings = (o: Obj): NotifySettingsOptions => notifySettingsOptions.decode(o);

type Map = Readonly<Record<string, readonly string[]>>;

export interface NotifySettingsNeeds {
  /** The viewer's `notify` setting. */
  setting: { get: () => Json | undefined; set: (v: Json) => Promise<Answered> };
  space: () => { id: string; name: string };
  /** What the space shows, when that isn't the space itself. */
  shown: () => { id: string; name: string } | null;
  icon: (meaning: string, label?: string) => JSX.Element;
}

const mapOf = (v: Json | undefined): Map => (typeof v === "object" && v !== null && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).flatMap(([k, c]) => (Array.isArray(c) ? [[k, c.filter((x): x is string => typeof x === "string")]] : []))) : {});

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));

export function notifySettings(o: NotifySettingsOptions, n: NotifySettingsNeeds) {
  const targets = () => {
    const sp = n.space();
    const sh = n.shown();
    return [...(sh === null || sh.id === sp.id ? [] : [{ id: sh.id, label: o.shown.replace("{name}", sh.name) }]), { id: sp.id, label: o.space.replace("{name}", sp.name) }];
  };
  return {
    draw: () => <Menu o={o} n={n} targets={targets()} />,
    item: (item: { id: string }, depth: number) => (depth > 0 ? null : <Menu o={o} n={n} targets={[{ id: item.id, label: o.item }]} />),
  };
}

function Menu(props: { o: NotifySettingsOptions; n: NotifySettingsNeeds; targets: { id: string; label: string }[] }) {
  const { o, n } = props;
  const menu = createMenu<HTMLButtonElement, HTMLDivElement>();
  const saving = useFailure();
  const current = (scope: string) => mapOf(n.setting.get())[scope];
  const choose = (scope: string, causes: readonly string[] | null) => {
    const rest = Object.fromEntries(Object.entries(mapOf(n.setting.get())).filter(([k]) => k !== scope).map(([k, v]) => [k, [...v]]));
    void saving.attempt(n.setting.set(causes === null ? rest : { ...rest, [scope]: [...causes] }));
  };
  const muted = () => props.targets.some((t) => current(t.id)?.length === 0);
  return (
    <span class="notify-settings">
      <button ref={menu.button} type="button" class="notify-settings-open" aria-haspopup="dialog" aria-expanded={menu.open()} data-muted={muted() ? "" : undefined} onClick={() => { menu.toggle(); }}>
        {n.icon("notifications", o.label)}
      </button>
      <div ref={menu.panel} class="notify-settings-panel" popover="manual" role="dialog" aria-label={o.label}>
        <Show when={menu.open()}>
          <For each={props.targets}>
            {(t) => (
              <fieldset class="notify-settings-target">
                <legend>{t.label}</legend>
                <label class="notify-level">
                  <input type="radio" name={`notify-${t.id}`} checked={current(t.id) === undefined} onChange={() => { choose(t.id, null); }} />
                  <span>Default</span>
                </label>
                <For each={o.levels}>
                  {(l) => (
                    <label class="notify-level">
                      <input type="radio" name={`notify-${t.id}`} checked={current(t.id) !== undefined && same(current(t.id) ?? [], l.causes)} onChange={() => { choose(t.id, l.causes); }} />
                      <span>{l.label}</span>
                    </label>
                  )}
                </For>
              </fieldset>
            )}
          </For>
          <Failed reason={saving.failed()} />
        </Show>
      </div>
    </span>
  );
}
