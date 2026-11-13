/** Who wrote an item and when. */
import { when, type Thing } from "../../things.ts";
import { Avatar, handle, href, owner, Time } from "../../common.tsx";
import { get, type Obj } from "../options.ts";

export interface BylineOptions {
  handle: boolean;
  time: "ago" | "clock";
}

export const decodeByline = (o: Obj): BylineOptions => ({ handle: get.bool(o, "handle", false), time: get.oneOf(o, "time", ["ago", "clock"] as const, "ago") });

export interface BylineNeeds {
  linkTo: (item: string) => string;
}

export function byline(o: BylineOptions, n: BylineNeeds) {
  return { item: [{ region: "head" as const, draw: (item: Thing) => <Byline o={o} n={n} item={item} /> }] };
}

function Byline(props: { o: BylineOptions; n: BylineNeeds; item: Thing }) {
  const who = owner(props.item);
  return (
    <header class="byline">
      <a class="byline-avatar" href={href("profile", who.id)} tabIndex={-1}>
        <Avatar id={who.id} name={who.name} />
      </a>
      <a class="byline-name" href={href("profile", who.id)}>
        {who.name}
      </a>
      {props.o.handle && <span class="byline-handle">{handle(who)}</span>}
      <a class="byline-time" href={props.n.linkTo(props.item.id)}>
        <Time at={when(props.item)} as={props.o.time} />
      </a>
    </header>
  );
}
