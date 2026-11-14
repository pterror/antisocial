/**
 * Whom the viewer hears each kind of notice from: per cause (a like, a comment, a follow), off, from
 * everyone, or only from those they relate to by a relation (those they follow). The choice is their
 * own setting `notify.from`, a map from a cause to `none`, `everyone` or the relation, which the
 * notices read (src/notifications.ts `heardFrom`); the rows and their words are the composition's.
 */
import { For } from "solid-js";
import type { Json } from "../../../src/actions.ts";
import { Failed, useFailure, type Answered } from "../../failure.tsx";
import { opt, options, type Obj } from "../options.ts";

interface Choice {
  label: string;
  /** `none`, `everyone`, or a relation from the viewer's follows place. */
  from: string;
}

interface Row {
  label: string;
  cause: string;
  choices: Choice[];
}

const isObj = (v: Json | undefined): v is Record<string, Json> => typeof v === "object" && v !== null && !Array.isArray(v);

const rowsOf = (v: Json | undefined): Row[] =>
  Array.isArray(v)
    ? v.flatMap((r) => {
        if (!isObj(r) || typeof r.label !== "string" || typeof r.cause !== "string" || !Array.isArray(r.choices)) return [];
        const choices = r.choices.flatMap((c) => (isObj(c) && typeof c.label === "string" && typeof c.from === "string" ? [{ label: c.label, from: c.from }] : []));
        return choices.length === 0 ? [] : [{ label: r.label, cause: r.cause, choices }];
      })
    : [];

const EVERYONE: Choice[] = [{ label: "Off", from: "none" }, { label: "From people I follow", from: "follows" }, { label: "From everyone", from: "everyone" }];

export const notifyFromOptions = options({
  title: opt.text("Notifications"),
  rows: opt.json<Row[]>([{ label: "Likes", cause: "born/message/mark/like", choices: EVERYONE.map((c) => ({ ...c })) }], rowsOf),
});

export type NotifyFromOptions = ReturnType<typeof notifyFromOptions.decode>;
export const decodeNotifyFrom = (o: Obj): NotifyFromOptions => notifyFromOptions.decode(o);

export interface NotifyFromNeeds {
  /** The viewer's `notify.from` setting. */
  setting: { get: () => Json | undefined; set: (v: Json) => Promise<Answered> };
}

/** The viewer's choice for a cause; a cause with none set is heard from everyone. */
export function chosen(v: Json | undefined, cause: string): string {
  const c = isObj(v) ? v[cause] : undefined;
  return typeof c === "string" ? c : "everyone";
}

export function notifyFrom(o: NotifyFromOptions, n: NotifyFromNeeds) {
  return { draw: () => <Settings o={o} n={n} /> };
}

function Settings(props: { o: NotifyFromOptions; n: NotifyFromNeeds }) {
  const saving = useFailure();
  const choose = (cause: string, from: string) => {
    const now = props.n.setting.get();
    void saving.attempt(props.n.setting.set({ ...(isObj(now) ? now : {}), [cause]: from }));
  };
  return (
    <section class="notify-from" aria-label={props.o.title}>
      <h2 class="notify-from-title">{props.o.title}</h2>
      <For each={props.o.rows}>
        {(row) => (
          <fieldset class="notify-from-row" data-cause={row.cause}>
            <legend class="notify-from-label">{row.label}</legend>
            <For each={row.choices}>
              {(c) => (
                <label class="notify-from-choice">
                  <span>{c.label}</span>
                  <input type="radio" name={`notify-from-${row.cause}`} value={c.from} checked={chosen(props.n.setting.get(), row.cause) === c.from} onChange={() => { choose(row.cause, c.from); }} />
                </label>
              )}
            </For>
          </fieldset>
        )}
      </For>
      <Failed reason={saving.failed()} />
    </section>
  );
}
