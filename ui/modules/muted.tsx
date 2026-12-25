/**
 * An item by someone the viewer muted, folded to one line with a way to show it, as Discord folds a
 * blocked person's messages. Where a composition has no `muted`, such items aren't drawn at all
 * (space.css); placed inside items, this keeps them in their place, folded.
 */
import { createSignal, Show } from "solid-js";
import type { Row } from "../../client/index.ts";
import { opt, options } from "../../public/space/options.ts";

export const mutedOptions = options({
  label: opt.text("Message from someone you muted"),
  show: opt.text("Show"),
  hide: opt.text("Hide"),
});

type MutedOptions = ReturnType<typeof mutedOptions.decode>;

export function muted(o: MutedOptions, n: { muted: (author: string) => boolean }) {
  return { item: (row: Row) => <Show when={n.muted(row.item?.author ?? "")}><Fold o={o} /></Show> };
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
