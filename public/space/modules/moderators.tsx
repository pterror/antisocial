/** A side card naming who moderates the space. */
import { beingsIn, type Thing } from "../../things.ts";
import { Avatar } from "../../common.tsx";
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
}

export function moderators(o: ModeratorsOptions, n: ModeratorsNeeds) {
  return {
    draw: () => {
      const space = n.space();
      const mods = beingsIn(space).filter((b) => b.roles.includes(o.role) || b.id === space.owner?.id);
      if (mods.length === 0) return null;
      return (
        <section class="moderators card" aria-label="Moderators">
          <h2 class="card-title">Moderators</h2>
          <ul>
            {mods.map((m) => (
              <li key={m.id}>
                <a class="moderator" href={n.person(m.id) ?? undefined}>
                  <Avatar id={m.id} name={m.name} size={28} /> {o.prefix}
                  {m.name}
                </a>
              </li>
            ))}
          </ul>
        </section>
      );
    },
  };
}
