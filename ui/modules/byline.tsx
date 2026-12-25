/** Who wrote an item and when. Opening the name shows the person. */
import { Show } from "solid-js";
import { Dynamic } from "solid-js/web";
import type { Key, Row } from "../../client/index.ts";
import { Avatar, Time } from "../../public/common.tsx";
import { opt, options } from "../../public/space/options.ts";
import { fromEvent, type From } from "../../public/space/surface.tsx";
import { when } from "../item.ts";
import type { Flair } from "../parts/flair.ts";
import type { Shown } from "../people.ts";

export const bylineOptions = options({
  handle: opt.bool(false),
  time: opt.choice(["ago", "clock", "day"] as const, "ago"),
  /** Draw the author's picture in the byline itself. */
  avatar: opt.bool(true),
  /** Written before the name, as a site writes its people ("u/"); the name is then the handle. */
  prefix: opt.text(""),
  /** What the person's name in it says: the name they go by, or their handle (Instagram's bare username). */
  name: opt.choice(["name", "handle"] as const, "name"),
  /** Whether what somebody has beside their name in this space is drawn there. */
  flair: opt.bool(false),
  /** Whether the byline is the item's heading, as a chat's message headers are, so a screen reader moves message by message; under the page's own heading. */
  heading: opt.bool(false),
});

export type BylineOptions = ReturnType<typeof bylineOptions.decode>;

export interface BylineNeeds {
  linkTo: (item: Key) => string;
  /** Shows a person: their card, or their page. */
  person: (id: Key, from: From | null) => void;
  who: (id: Key) => Shown;
  /** A person's handle, with its "@", where the byline says it; empty for none. */
  handle: (id: Key) => string;
  /** The color a person's name is drawn in here (their role's), or null. */
  color: (id: Key) => string | null;
  /** The line beside their name in this space, if they have one. */
  flair: (id: Key) => Flair | null;
}

export function FlairPill(props: { flair: Flair; preview?: boolean }) {
  return (
    <span class="byline-flair" classList={{ "space-profile-flair-preview": props.preview === true }} data-coloured={props.flair.background === null ? undefined : ""} style={props.flair.background === null ? undefined : { "--flair-bg": props.flair.background, "--flair-ink": props.flair.color ?? undefined }}>
      {props.flair.text}
    </span>
  );
}

export function byline(o: BylineOptions, n: BylineNeeds) {
  return { item: (row: Row) => <Byline o={o} n={n} row={row} /> };
}

function Byline(props: { o: BylineOptions; n: BylineNeeds; row: Row }) {
  const { o, n } = props;
  const who = () => n.who(props.row.item?.author ?? "");
  const color = () => n.color(who().id);
  return (
    <Dynamic component={o.heading ? "h2" : "header"} class="byline">
      <Show when={o.avatar}>
        <button type="button" class="byline-avatar" tabIndex={-1} aria-hidden="true" onClick={(e) => { n.person(who().id, fromEvent(e)); }}>
          <Avatar id={who().id} name={who().name} size={22} src={who().picture} />
        </button>
      </Show>
      <button type="button" class="byline-name" data-coloured={color() === null ? undefined : ""} style={{ "--role-colour": color() ?? undefined }} onClick={(e) => { n.person(who().id, fromEvent(e)); }}>
        {o.prefix === "" && o.name === "name" ? who().name : `${o.prefix}${n.handle(who().id).replace(/^@/, "") || who().name}`}
      </button>
      <Show when={o.flair ? n.flair(who().id) : null}>{(f) => <FlairPill flair={f()} />}</Show>
      <Show when={o.handle}>
        <span class="byline-handle">{n.handle(who().id)}</span>
      </Show>
      <a class="byline-time" href={n.linkTo(props.row.thing)}>
        <Time at={when(props.row.item)} as={o.time} />
      </a>
    </Dynamic>
  );
}
