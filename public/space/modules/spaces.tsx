/** Other spaces this person holds, of the given kinds, to move between. */
import { For, Show, type JSX } from "solid-js";
import { titleOf, type Thing } from "../../things.ts";
import { Avatar, pictureUrl, Ready } from "../../common.tsx";
import type { Picture } from "../../../src/kinds.ts";
import { opt, options, type Obj } from "../options.ts";
import { createRead } from "../read.ts";

export interface SpacesOptions {
  kinds: string[];
  label: string;
  /** A space drawn first as home, if any. */
  home: string | null;
}

export const spacesOptions = options({
  kinds: opt.texts([]),
  label: opt.text(""),
  home: opt.textOrNone(),
});

export const decodeSpaces = (o: Obj): SpacesOptions => spacesOptions.decode(o);

export interface SpacesNeeds {
  /** Tells when answers already given may be out of date. */
  changes: (listener: () => void) => () => void;
  /** Every held thing of a kind. */
  held: (kind: string, depth: number) => Promise<Thing[]>;
  space: () => Thing;
  me: () => string;
  linkTo: (space: string) => string;
  /** The site's mark, on the home entry. */
  logo: () => JSX.Element | null;
  /** Where a picture a view names is served. */
  picture: (p: Picture) => string;
}

export function spaces(o: SpacesOptions, n: SpacesNeeds) {
  return { draw: () => <Spaces o={o} n={n} /> };
}

function Spaces(props: { o: SpacesOptions; n: SpacesNeeds }) {
  const { o, n } = props;
  const held = createRead(n.changes, n.held, () => [o.kinds[0] ?? "", 0]);
  const here = () => n.space().id;
  return (
    <nav class="spaces" aria-label={o.label}>
      <ul>
        <Show when={o.home}>
          {(home) => (
            <li>
              <a class="spaces-item" data-home href={n.linkTo(home())} aria-current={here() === n.me() ? "page" : undefined} title="Home">
                <span class="spaces-glyph" aria-hidden="true">
                  {n.logo()}
                </span>
                <span class="spaces-name">Home</span>
              </a>
            </li>
          )}
        </Show>
        <Ready load={held()}>
          {(v) => (
            <For each={v}>
              {(t) => (
                <li>
                  <a class="spaces-item" href={n.linkTo(t.id)} aria-current={t.id === here() ? "page" : undefined} title={titleOf(t)}>
                    <Avatar id={t.id} name={titleOf(t)} size={44} src={t.typed?.kind === "place" ? pictureUrl(n.picture, t.typed.icon) : null} />
                    <span class="spaces-name">{titleOf(t)}</span>
                  </a>
                </li>
              )}
            </For>
          )}
        </Ready>
      </ul>
    </nav>
  );
}
