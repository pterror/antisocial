/** A side card naming who moderates the space. */
import { For, Show } from "solid-js";
import { beingsIn, type Thing } from "../../things.ts";
import { Avatar } from "../../common.tsx";
import type { Picture } from "../../../src/kinds.ts";
import { opt, options, type Obj } from "../options.ts";

export interface ModeratorsOptions {
  role: string;
  prefix: string;
}

export const moderatorsOptions = options({
  role: opt.text("mod"),
  prefix: opt.text("u/"),
});

export const decodeModerators = (o: Obj): ModeratorsOptions => moderatorsOptions.decode(o);

export interface ModeratorsNeeds {
  space: () => Thing;
  person: (id: string) => string | null;
  /** Where a person's picture is served as this space shows them, or null for none. */
  avatarOf: (who: { id: string; avatar?: Picture }) => string | null;
}

export function moderators(o: ModeratorsOptions, n: ModeratorsNeeds) {
  return { draw: () => <Moderators o={o} n={n} /> };
}

function Moderators(props: { o: ModeratorsOptions; n: ModeratorsNeeds }) {
  const { o, n } = props;
  const mods = () => {
    const space = n.space();
    return beingsIn(space).filter((b) => b.roles.includes(o.role) || b.id === space.owner?.id);
  };
  return (
    <Show when={mods().length > 0}>
      <section class="moderators card" aria-label="Moderators">
        <h2 class="card-title">Moderators</h2>
        <ul>
          <For each={mods()}>
            {(m) => (
              <li>
                <a class="moderator" href={n.person(m.id) ?? undefined}>
                  <Avatar id={m.id} name={m.name} size={28} src={n.avatarOf(m)} /> {o.prefix}
                  {m.name}
                </a>
              </li>
            )}
          </For>
        </ul>
      </section>
    </Show>
  );
}
