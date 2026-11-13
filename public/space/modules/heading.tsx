/** An item's own title, where it has one. */
import type { Thing } from "../../things.ts";

export interface HeadingNeeds {
  focus: () => string | null;
  linkTo: (item: string) => string;
}

export function heading(_o: unknown, n: HeadingNeeds) {
  return { item: [{ region: "head" as const, draw: (item: Thing, depth: number) => <Heading n={n} item={item} depth={depth} /> }] };
}

function Heading(props: { n: HeadingNeeds; item: Thing; depth: number }) {
  const title = props.item.typed?.kind === "message" ? props.item.typed.title : null;
  if (title === null || props.depth > 0) return null;
  return props.n.focus() === props.item.id ? (
    <h2 class="heading">{title}</h2>
  ) : (
    <h3 class="heading">
      <a href={props.n.linkTo(props.item.id)}>{title}</a>
    </h3>
  );
}
