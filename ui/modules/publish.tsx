/**
 * Sending an item of an announcement channel to the places that follow the channel. Its author is
 * offered the button, and a published item says so.
 */
import { Show, type JSX } from "solid-js";
import type { Key, Row } from "../../client/index.ts";
import type { Question } from "../../public/confirm.tsx";
import { Failed, useFailure, type Answered } from "../../public/failure.tsx";
import { opt, options } from "../../public/space/options.ts";
import { facts } from "../item.ts";

export const publishOptions = options({
  label: opt.text("Publish"),
  done: opt.text("Published"),
  /** The styles of the channels whose items can be. */
  styles: opt.texts(["announce"]),
  /** Asked first, when the space offers asking; empty asks nothing. */
  ask: opt.text("It goes to every place following this one, and can't be taken back."),
});

export type PublishOptions = ReturnType<typeof publishOptions.decode>;

export interface PublishNeeds {
  /** The style of the place shown. */
  style: () => string;
  me: Key;
  publish: (item: Key) => Promise<Answered>;
  confirm: ((q: Question) => Promise<boolean>) | null;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function publish(o: PublishOptions, n: PublishNeeds) {
  return { item: (row: Row, depth: number) => (depth > 0 ? null : <Publish o={o} n={n} row={row} />) };
}

function Publish(props: { o: PublishOptions; n: PublishNeeds; row: Row }) {
  const { o, n } = props;
  const sending = useFailure();
  const send = async () => {
    if (o.ask !== "" && n.confirm !== null && !(await n.confirm({ title: `${o.label} message?`, body: o.ask, yes: o.label, grave: false }))) return;
    await sending.attempt(n.publish(props.row.thing));
  };
  return (
    <Show when={o.styles.includes(n.style())}>
      <Show
        when={facts(props.row.item, "published").length > 0}
        fallback={
          <Show when={props.row.item?.author === n.me}>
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
