/**
 * An item by someone the viewer muted, folded to one line with a way to show it, as Discord folds a
 * blocked person's messages. Where a composition has no `muted`, such items aren't drawn at all
 * (space.css); placed inside items, this keeps them in their place, folded.
 */
import { createSignal, Show } from "solid-js";
import type { Thing } from "../../things.ts";
import { opt, options, type Obj } from "../options.ts";

export const mutedOptions = options({
  label: opt.text("Message from someone you muted"),
  show: opt.text("Show"),
  hide: opt.text("Hide"),
});

export type MutedOptions = ReturnType<typeof mutedOptions.decode>;
export const decodeMuted = (o: Obj): MutedOptions => mutedOptions.decode(o);

export function muted(o: MutedOptions) {
  return { item: (item: Thing) => (item.muted === true ? <Fold o={o} /> : null) };
}

function Fold(props: { o: MutedOptions }) {
  const [shown, setShown] = createSignal(false);
  return (
    <p class="muted" data-shown={shown() ? "" : undefined}>
      <span class="muted-label">{props.o.label}</span>
      <Show when={shown()} fallback={<button type="button" class="muted-show" onClick={() => setShown(true)}>{props.o.show}</button>}>
        <button type="button" class="muted-show" onClick={() => setShown(false)}>
          {props.o.hide}
        </button>
      </Show>
    </p>
  );
}
