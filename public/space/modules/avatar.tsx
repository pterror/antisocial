/** An item's author's picture beside it; opening it shows the person. Beside a grouped item, its time instead. */
import { Show } from "solid-js";
import { when, type Thing } from "../../things.ts";
import { Avatar, owner, Time } from "../../common.tsx";
import { opt, options, type Obj } from "../options.ts";
import { fromEvent, type From } from "../surface.tsx";
import type { Picture } from "../../../src/kinds.ts";

export interface AvatarOptions {
  /** What a grouped item (one under another by the same author) shows in the avatar's place. */
  grouped: "time" | "avatar";
}

export const avatarOptions = options({
  grouped: opt.choice(["time", "avatar"] as const, "avatar"),
});

export const decodeAvatar = (o: Obj): AvatarOptions => avatarOptions.decode(o);

export interface AvatarNeeds {
  /** Shows a person: their card, or their page. */
  person: (id: string, from: From | null) => void;
  /** Where a person's picture is served as this space shows them, or null for none. */
  avatarOf: (who: { id: string; avatar?: Picture }) => string | null;
}

export function avatar(o: AvatarOptions, n: AvatarNeeds) {
  return {
    item: (item: Thing, depth: number) => {
      const who = () => owner(item);
      return (
        <span class="avatar-slot" data-grouped-shows={o.grouped}>
          <button type="button" class="avatar-open" aria-label={who().name} onClick={(e) => { n.person(who().id, fromEvent(e)); }}>
            <Avatar id={who().id} name={who().name} size={depth > 0 ? 26 : 40} src={n.avatarOf(who())} />
          </button>
          <Show when={o.grouped === "time"}>
            <span class="avatar-time">
              <Time at={when(item)} as="clock" />
            </span>
          </Show>
        </span>
      );
    },
  };
}
