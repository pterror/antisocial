/** A button that shows or hides a region, by a setting the viewer keeps (a member list, a side panel). */
import type { JSX } from "solid-js";
import type { Json } from "../../../client/protocol.ts";
import { opt, options, type Obj } from "../options.ts";
import { Failed, useFailure, type Answered } from "../../failure.tsx";

export interface ToggleOptions {
  /** The viewer's setting it flips; a region with the same `toggle` follows it. */
  setting: string;
  icon: string;
  label: string;
  /** Whether the region starts hidden until the person shows it, as the region says. */
  hidden: boolean;
}

export const toggleOptions = options({
  setting: opt.text(""),
  icon: opt.text("more"),
  label: opt.text("Show"),
  hidden: opt.bool(false),
});

export const decodeToggle = (o: Obj): ToggleOptions => toggleOptions.decode(o);

export interface ToggleNeeds {
  setting: { get: () => Json | undefined; set: (v: Json) => Promise<Answered> };
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function toggle(o: ToggleOptions, n: ToggleNeeds) {
  return { draw: () => <Toggle o={o} n={n} /> };
}

function Toggle(props: { o: ToggleOptions; n: ToggleNeeds }) {
  const { o, n } = props;
  const saving = useFailure();
  const on = () => (n.setting.get() ?? !o.hidden) !== false;
  return (
    <>
      <button type="button" class="toggle" data-setting={o.setting} aria-pressed={on()} title={`${on() ? "Hide" : "Show"} ${o.label}`} onClick={() => void saving.attempt(n.setting.set(!on()))}>
        {n.icon(o.icon, `${on() ? "Hide" : "Show"} ${o.label}`)}
      </button>
      <Failed reason={saving.failed()} />
    </>
  );
}
