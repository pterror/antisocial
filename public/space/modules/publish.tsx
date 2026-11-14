/**
 * Sending an item in a followable place to the places that follow it: the place relates to the item
 * by `rel`, which only the place's writers can do (the core judges), and whatever posts the copies
 * reads that relation. Drawn in items of a place that names its followers; the item's author is
 * offered the button, and a published item says so.
 */
import { Show, type JSX } from "solid-js";
import type { Action, Outcome } from "../../../src/actions.ts";
import type { Question } from "../../confirm.tsx";
import type { Thing } from "../../things.ts";
import { Failed, useFailure } from "../../failure.tsx";
import { opt, options, type Obj } from "../options.ts";

export const publishOptions = options({
  label: opt.text("Publish"),
  done: opt.text("Published"),
  /** The relation from the place to what it published. */
  rel: opt.text("publishes"),
  /** Asked first, when the space offers asking; empty asks nothing. */
  ask: opt.text("It goes to every place following this one, and can't be taken back."),
});

export type PublishOptions = ReturnType<typeof publishOptions.decode>;
export const decodePublish = (o: Obj): PublishOptions => publishOptions.decode(o);

export interface PublishNeeds {
  /** The place shown, viewed with its relations. */
  shown: () => Thing | null;
  me: () => string;
  act: (action: Action) => Promise<Outcome>;
  confirm: ((q: Question) => Promise<boolean>) | null;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function publish(o: PublishOptions, n: PublishNeeds) {
  return { item: (item: Thing, depth: number) => (depth > 0 ? null : <Publish o={o} n={n} item={item} />) };
}

function Publish(props: { o: PublishOptions; n: PublishNeeds; item: Thing }) {
  const { o, n } = props;
  const sending = useFailure();
  const place = () => {
    const s = n.shown();
    return s?.typed?.kind === "place" && s.typed.followers !== undefined ? s : null;
  };
  const published = () => (place()?.relations ?? []).some((r) => r.rel === o.rel && r.to.id === props.item.id);
  const send = async () => {
    const p = place();
    if (p === null) return;
    if (o.ask !== "" && n.confirm !== null && !(await n.confirm({ title: `${o.label} message?`, body: o.ask, yes: o.label, grave: false }))) return;
    await sending.attempt(n.act({ do: "relate", scope: p.id, rel: o.rel, to: props.item.id }));
  };
  return (
    <Show when={place()}>
      <Show
        when={published()}
        fallback={
          <Show when={props.item.owner?.id === n.me()}>
            <span class="publish">
              <button type="button" class="publish-button" onClick={() => void send()}>
                {n.icon("announce")} {o.label}
              </button>
              <Failed reason={sending.failed()} />
            </span>
          </Show>
        }
      >
        <span class="publish publish-done" data-state="published">
          {n.icon("announce")} {o.done}
        </span>
      </Show>
    </Show>
  );
}
