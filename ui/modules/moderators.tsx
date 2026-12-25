/** A side card naming who moderates the space, and the page of its settings where members are made moderators. */
import { For, Show } from "solid-js";
import type { Key } from "../../client/index.ts";
import { Avatar } from "../../public/common.tsx";
import { Failed, useFailure, type Answered } from "../../public/failure.tsx";
import { opt, options } from "../../public/space/options.ts";
import type { Shown } from "../people.ts";

export const moderatorsOptions = options({
  title: opt.text("Moderators"),
  /** What one is called, which the role made for them is too. */
  role: opt.text("Moderator"),
  /** Written before their names. */
  prefix: opt.text("u/"),
});

export type ModeratorsOptions = ReturnType<typeof moderatorsOptions.decode>;

export interface ModeratorsNeeds {
  moderators: () => readonly Shown[];
  /** Somebody's page, or null where people have none. */
  page: (id: Key) => string | null;
}

export function moderators(o: ModeratorsOptions, n: ModeratorsNeeds) {
  return {
    draw: () => (
      <Show when={n.moderators().length > 0}>
        <section class="moderators card" aria-label={o.title}>
          <h2 class="card-title">{o.title}</h2>
          <ul>
            <For each={n.moderators()}>
              {(m) => (
                <li>
                  <a class="moderator" href={n.page(m.id) ?? undefined}>
                    <Avatar id={m.id} name={m.name} size={28} src={m.picture} /> {o.prefix}
                    {m.name}
                  </a>
                </li>
              )}
            </For>
          </ul>
        </section>
      </Show>
    ),
  };
}

export interface ModeratorsPageNeeds {
  members: () => readonly Shown[];
  is: (person: Key) => boolean;
  /** Whether it's not for the viewer to change: whoever made the space moderates it. */
  fixed: (person: Key) => boolean;
  set: (person: Key, yes: boolean) => Promise<Answered>;
}

export function ModeratorsPage(props: { o: ModeratorsOptions; n: ModeratorsPageNeeds }) {
  const { o, n } = props;
  const setting = useFailure();
  return (
    <>
      <h1>{o.title}</h1>
      <table class="roles-table">
        <thead>
          <tr>
            <th scope="col">Member</th>
            <th scope="col">{o.role}</th>
          </tr>
        </thead>
        <tbody>
          <For each={n.members()}>
            {(m) => (
              <tr>
                <th scope="row">
                  <Avatar id={m.id} name={m.name} size={24} src={m.picture} /> {m.name}
                </th>
                <td>
                  <input
                    type="checkbox"
                    aria-label={`${m.name}: ${o.role}`}
                    checked={n.is(m.id)}
                    disabled={n.fixed(m.id)}
                    onChange={(e) => {
                      const box = e.currentTarget;
                      void setting.attempt(n.set(m.id, box.checked)).then((out) => { if (!out.ok) box.checked = n.is(m.id); });
                    }}
                  />
                </td>
              </tr>
            )}
          </For>
        </tbody>
      </table>
      <Failed reason={setting.failed()} />
    </>
  );
}
