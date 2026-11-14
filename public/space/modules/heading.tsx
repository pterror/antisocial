/** An item's own title, where it has one. */
import { Show } from "solid-js";
import type { Thing } from "../../things.ts";

export interface HeadingNeeds {
  focus: () => string | null;
  linkTo: (item: string) => string;
}

export function heading(_o: unknown, n: HeadingNeeds) {
  return { item: (item: Thing, depth: number) => <Heading n={n} item={item} depth={depth} /> };
}

function Heading(props: { n: HeadingNeeds; item: Thing; depth: number }) {
  const title = () => (props.item.typed?.kind === "message" && props.depth === 0 ? props.item.typed.title : null);
  return (
    <Show when={title()}>
      {(title) => (
        <Show
          when={props.n.focus() === props.item.id}
          fallback={
            <h2 class="heading">
              <a href={props.n.linkTo(props.item.id)}>{title()}</a>
            </h2>
          }
        >
          <h2 class="heading" data-focused="">{title()}</h2>
        </Show>
      )}
    </Show>
  );
}
