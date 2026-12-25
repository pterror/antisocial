/** Whom the viewer hears each kind of notice from: nobody, everyone, or only those they follow. The rows and their words are the composition's. */
import { For } from "solid-js";
import type { Json } from "../../client/index.ts";
import { Failed, useFailure, type Answered } from "../../public/failure.tsx";
import { opt, options } from "../../public/space/options.ts";

const FROM = ["none", "everyone", "followed"] as const;
export type From = (typeof FROM)[number];

interface Row {
  label: string;
  /** A reason to be told of something (`liked`, `reply`), or `*` for all that aren't chosen themselves. */
  why: string;
  choices: { label: string; from: From }[];
}

const isObj = (v: Json | undefined): v is Record<string, Json> => typeof v === "object" && v !== null && !Array.isArray(v);

const rowsOf = (v: Json | undefined): Row[] =>
  Array.isArray(v)
    ? v.flatMap((r) => {
        if (!isObj(r) || typeof r.label !== "string" || typeof r.why !== "string" || !Array.isArray(r.choices)) return [];
        const choices = r.choices.flatMap((c) => {
          if (!isObj(c) || typeof c.label !== "string") return [];
          const from = FROM.find((f) => f === c.from);
          return from === undefined ? [] : [{ label: c.label, from }];
        });
        return choices.length === 0 ? [] : [{ label: r.label, why: r.why, choices }];
      })
    : [];

export const notifyFromOptions = options({
  title: opt.text("Notifications"),
  rows: opt.json<Row[]>([{ label: "Likes", why: "liked", choices: [{ label: "Off", from: "none" }, { label: "From people I follow", from: "followed" }, { label: "From everyone", from: "everyone" }] }], rowsOf),
});

export type NotifyFromOptions = ReturnType<typeof notifyFromOptions.decode>;

export interface NotifyFromNeeds {
  /** Whom they hear a reason from; undefined while that isn't known. */
  from: (why: string) => From | undefined;
  choose: (why: string, from: From) => Promise<Answered>;
}

export function notifyFrom(o: NotifyFromOptions, n: NotifyFromNeeds) {
  return { draw: () => <Settings o={o} n={n} /> };
}

function Settings(props: { o: NotifyFromOptions; n: NotifyFromNeeds }) {
  const saving = useFailure();
  return (
    <section class="notify-from" aria-label={props.o.title}>
      <h2 class="notify-from-title">{props.o.title}</h2>
      <For each={props.o.rows}>
        {(row) => (
          <fieldset class="notify-from-row" data-why={row.why}>
            <legend class="notify-from-label">{row.label}</legend>
            <For each={row.choices}>
              {(c) => (
                <label class="notify-from-choice">
                  <span>{c.label}</span>
                  <input type="radio" name={`notify-from-${row.why}`} value={c.from} checked={props.n.from(row.why) === c.from} onChange={() => { void saving.attempt(props.n.choose(row.why, c.from)); }} />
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
