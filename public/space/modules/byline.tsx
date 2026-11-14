/** Who wrote an item and when. Opening the name shows the person. */
import { Show } from "solid-js";
import { Dynamic } from "solid-js/web";
import { when, type Thing } from "../../things.ts";
import { Avatar, handle, owner, Time } from "../../common.tsx";
import { opt, options, type Obj } from "../options.ts";
import type { FlairColours } from "../../../src/kinds.ts";
import { fromEvent, type From } from "../surface.tsx";
import type { Picture } from "../../../src/kinds.ts";

export interface BylineOptions {
  handle: boolean;
  time: "ago" | "clock" | "day";
  /** Draw the author's picture in the byline itself. */
  avatar: boolean;
  /** Written before the name, as a site writes its people ("u/"); the name is then the handle. */
  prefix: string;
  /** What the person's name in it says: the name they go by, or their handle (Instagram's bare username). */
  name: "name" | "handle";
  /** Whether the byline is the item's heading, as a chat's message headers are, so a screen reader moves message by message; under the page's own heading. */
  heading: boolean;
}

export const bylineOptions = options({
  handle: opt.bool(false),
  time: opt.choice(["ago", "clock", "day"] as const, "ago"),
  avatar: opt.bool(true),
  prefix: opt.text(""),
  name: opt.choice(["name", "handle"] as const, "name"),
  heading: opt.bool(false),
});

export const decodeByline = (o: Obj): BylineOptions => bylineOptions.decode(o);

export interface BylineNeeds {
  linkTo: (item: string) => string;
  /** Shows a person: their card, or their page. */
  person: (id: string, from: From | null) => void;
  /** The name the space shows a person by: their own, or one they gave themselves there. */
  nameOf: (who: { id: string; name: string }) => string;
  /** The flair a person shows in this space, if any (their profile here). */
  flairOf: (who: { id: string }) => { text: string; colours: FlairColours | null } | null;
  /** Where a person's picture is served as this space shows them, or null for none. */
  avatarOf: (who: { id: string; avatar?: Picture }) => string | null;
  /** The colour a person's name is drawn in here (their highest coloured role's), or null. */
  colourOf: (who: { id: string }) => string | null;
}

export function byline(o: BylineOptions, n: BylineNeeds) {
  return { item: (item: Thing) => <Byline o={o} n={n} item={item} /> };
}

function Byline(props: { o: BylineOptions; n: BylineNeeds; item: Thing }) {
  const { o, n } = props;
  const who = () => owner(props.item);
  return (
    <Dynamic component={o.heading ? "h2" : "header"} class="byline">
      <Show when={o.avatar}>
        <button type="button" class="byline-avatar" tabIndex={-1} aria-hidden="true" onClick={(e) => { n.person(who().id, fromEvent(e)); }}>
          <Avatar id={who().id} name={who().name} size={22} src={n.avatarOf(who())} />
        </button>
      </Show>
      <button type="button" class="byline-name" data-coloured={n.colourOf(who()) === null ? undefined : ""} style={{ "--role-colour": n.colourOf(who()) ?? undefined }} onClick={(e) => { n.person(who().id, fromEvent(e)); }}>
        {o.prefix === "" && o.name === "name" ? n.nameOf(who()) : `${o.prefix}${who().handle ?? n.nameOf(who())}`}
      </button>
      <Show when={who().tag}>{(t) => <span class="byline-tag">{t()}</span>}</Show>
      <Show when={n.flairOf(who())}>
        {(f) => {
          const c = () => f().colours;
          return (
            <span class="byline-flair" data-coloured={c() === null ? undefined : ""} style={c() === null ? undefined : { "--flair-bg": c()?.background, "--flair-ink": c()?.color }}>
              {f().text}
            </span>
          );
        }}
      </Show>
      <Show when={o.handle}>
        <span class="byline-handle">{handle(who())}</span>
      </Show>
      <a class="byline-time" href={n.linkTo(props.item.id)}>
        <Time at={when(props.item)} as={o.time} />
      </a>
    </Dynamic>
  );
}
