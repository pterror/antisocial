/**
 * One of a few values of a setting the viewer keeps, chosen from a row of choices (a forum's List or
 * Gallery). The space carries the viewer's settings as `data-set-…` flags, so stylesheets follow it.
 */
import { For, type JSX } from "solid-js";
import type { Json } from "../../../client/protocol.ts";
import { opt, options, type Obj } from "../options.ts";
import { Failed, useFailure, type Answered } from "../../failure.tsx";

interface Choice {
  value: string;
  label: string;
  icon: string | null;
}

const choicesOf = (v: Json | undefined): Choice[] =>
  Array.isArray(v) ? v.flatMap((c) => (typeof c === "object" && c !== null && !Array.isArray(c) && typeof c.value === "string" ? [{ value: c.value, label: typeof c.label === "string" ? c.label : c.value, icon: typeof c.icon === "string" ? c.icon : null }] : [])) : [];

export const choiceOptions = options({
  setting: opt.text(""),
  label: opt.text("Choose"),
  /** Each as `{ value, label, icon? }`; the first is the one in effect until the viewer chooses. */
  choices: opt.json<Choice[]>([], choicesOf),
});

export type ChoiceOptions = ReturnType<typeof choiceOptions.decode>;
export const decodeChoice = (o: Obj): ChoiceOptions => choiceOptions.decode(o);

export interface ChoiceNeeds {
  setting: { get: () => Json | undefined; set: (v: Json) => Promise<Answered> };
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function choice(o: ChoiceOptions, n: ChoiceNeeds) {
  return { draw: () => <Choose o={o} n={n} /> };
}

function Choose(props: { o: ChoiceOptions; n: ChoiceNeeds }) {
  const { o, n } = props;
  const saving = useFailure();
  const now = () => {
    const v = n.setting.get();
    return typeof v === "string" && o.choices.some((c) => c.value === v) ? v : (o.choices[0]?.value ?? "");
  };
  return (
    <div class="choice" role="radiogroup" aria-label={o.label} data-setting={o.setting}>
      <span class="choice-label">{o.label}</span>
      <For each={o.choices}>
        {(c) => (
          <button type="button" role="radio" class="choice-option" data-value={c.value} aria-checked={now() === c.value} onClick={() => void saving.attempt(n.setting.set(c.value))}>
            {c.icon === null ? null : n.icon(c.icon)}
            {c.label}
          </button>
        )}
      </For>
      <Failed reason={saving.failed()} />
    </div>
  );
}
