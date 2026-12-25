/** An item's author's picture beside it; opening it shows the person. Beside a grouped item, its time instead. */
import { Show } from "solid-js";
import type { Key, Row } from "../../client/index.ts";
import { Avatar, Time } from "../../public/common.tsx";
import { opt, options } from "../../public/space/options.ts";
import { fromEvent, type From } from "../../public/space/surface.tsx";
import { when } from "../item.ts";
import type { Shown } from "../people.ts";

export const avatarOptions = options({
  /** What a grouped item (one under another by the same author) shows in the avatar's place. */
  grouped: opt.choice(["time", "avatar"] as const, "avatar"),
});

export interface AvatarNeeds {
  /** Shows a person: their card, or their page. */
  person: (id: Key, from: From | null) => void;
  who: (id: Key) => Shown;
}

export function avatar(o: ReturnType<typeof avatarOptions.decode>, n: AvatarNeeds) {
  return {
    item: (row: Row, depth: number) => {
      const who = () => n.who(row.item?.author ?? "");
      return (
        <span class="avatar-slot" data-grouped-shows={o.grouped}>
          <button type="button" class="avatar-open" aria-label={who().name} onClick={(e) => { n.person(who().id, fromEvent(e)); }}>
            <Avatar id={who().id} name={who().name} size={depth > 0 ? 26 : 40} src={who().picture} />
          </button>
          <Show when={o.grouped === "time"}>
            <span class="avatar-time">
              <Time at={when(row.item)} as="clock" />
            </span>
          </Show>
        </span>
      );
    },
  };
}
