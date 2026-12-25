/**
 * The other spaces the viewer is in, to move between. One with something unread is marked
 * `data-unread`, with how much of it mentions them; the home entry counts what's unread in their
 * conversations.
 */
import { For, Show, type JSX } from "solid-js";
import type { Key } from "../../client/index.ts";
import { Avatar } from "../../public/common.tsx";
import { opt, options } from "../../public/space/options.ts";

export const spacesOptions = options({
  label: opt.text(""),
  /** A home entry comes first. */
  home: opt.bool(false),
});

export type SpacesOptions = ReturnType<typeof spacesOptions.decode>;

export interface SpacesNeeds {
  spaces: () => readonly { id: Key; name: string; picture: string | null }[];
  /** The space shown, or null for the viewer's own pages. */
  here: () => Key | null;
  linkTo: (space: Key) => string;
  home: () => string;
  /** The site's mark, on the home entry. */
  logo: () => JSX.Element | null;
  /** What's unread in a space, where the composition shows it. */
  unread: ((space: Key) => { n: number; mentions: number }) | null;
  /** How much is unread in the viewer's conversations. */
  homeUnread: () => number;
}

export function spaces(o: SpacesOptions, n: SpacesNeeds) {
  return { draw: () => <Spaces o={o} n={n} /> };
}

function Spaces(props: { o: SpacesOptions; n: SpacesNeeds }) {
  const { o, n } = props;
  return (
    <nav class="spaces" aria-label={o.label}>
      <ul>
        <Show when={o.home}>
          <li>
            <a class="spaces-item" data-home href={n.home()} aria-current={n.here() === null ? "page" : undefined} title="Home">
              <span class="spaces-glyph" aria-hidden="true">
                {n.logo()}
              </span>
              <span class="spaces-name">Home</span>
              <Show when={n.homeUnread() > 0}>
                <span class="spaces-mentions" aria-label={`${String(n.homeUnread())} unread`}>{n.homeUnread()}</span>
              </Show>
            </a>
          </li>
        </Show>
        <For each={n.spaces()}>
          {(t) => {
            const unread = () => n.unread?.(t.id) ?? { n: 0, mentions: 0 };
            return (
              <li>
                <a class="spaces-item" href={n.linkTo(t.id)} aria-current={t.id === n.here() ? "page" : undefined} title={t.name} data-unread={unread().n === 0 ? undefined : ""}>
                  <Avatar id={t.id} name={t.name} size={44} src={t.picture} />
                  <span class="spaces-name">{t.name}</span>
                  <Show when={unread().mentions > 0}>
                    <span class="spaces-mentions" aria-label={`${String(unread().mentions)} mentions`}>{unread().mentions}</span>
                  </Show>
                </a>
              </li>
            );
          }}
        </For>
      </ul>
    </nav>
  );
}
