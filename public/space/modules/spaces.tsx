/**
 * Other spaces this person holds, of the given kinds, to move between. Where the wiring hands what
 * the viewer hasn't read, a space with unread items is marked `data-unread`, with how many mention
 * them; the home entry counts what's unread in held places of `homeCounts`.
 */
import { For, Show, type JSX } from "solid-js";
import { titleOf, type Thing } from "../../things.ts";
import { Avatar, pictureUrl, Ready } from "../../common.tsx";
import type { Picture } from "../../../src/kinds.ts";
import { opt, options, type Obj } from "../options.ts";
import { createRead, readyValue } from "../read.ts";

export interface SpacesOptions {
  kinds: string[];
  label: string;
  /** A space drawn first as home, if any. */
  home: string | null;
  /** Kinds of place whose unread items the home entry counts. */
  homeCounts: string[];
}

export const spacesOptions = options({
  kinds: opt.texts([]),
  label: opt.text(""),
  home: opt.textOrNone(),
  homeCounts: opt.texts([]),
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
  /** What the viewer hasn't read in each of `scopes` and in held places of `kinds` (JSON lists), where the composition shows it. */
  unreads: ((scopes: string, kinds: string) => Promise<{ unreads: Readonly<Record<string, Count>> }>) | null;
  /** Where a picture a view names is served. */
  picture: (p: Picture) => string;
}

/** What the rail shows of what's unread. */
export interface Count {
  unread: number;
  mentions: number;
}

const NONE: { unreads: Readonly<Record<string, Count>> } = { unreads: {} };

export function spaces(o: SpacesOptions, n: SpacesNeeds) {
  return { draw: () => <Spaces o={o} n={n} /> };
}

function Spaces(props: { o: SpacesOptions; n: SpacesNeeds }) {
  const { o, n } = props;
  const held = createRead(n.changes, n.held, () => [o.kinds[0] ?? "", 0]);
  const here = () => n.space().id;
  const { unreads } = n;
  const counts = createRead(n.changes, (scopes: string, kinds: string) => (unreads === null ? Promise.resolve(NONE) : unreads(scopes, kinds)), () => {
    const v = readyValue(held());
    return unreads === null || v === null ? null : [JSON.stringify(v.map((t) => t.id)), JSON.stringify(o.homeCounts)] as const;
  });
  const countOf = (id: string): Count | null => {
    const c = readyValue(counts())?.unreads[id];
    return c === undefined || c.unread === 0 ? null : c;
  };
  /** Unread items in held places of `homeCounts`: every answered place that isn't a listed space. */
  const homeCount = () => {
    const got = readyValue(counts())?.unreads ?? {};
    const listed = new Set((readyValue(held()) ?? []).map((t) => t.id));
    return Object.entries(got).reduce((sum, [id, c]) => (listed.has(id) ? sum : sum + c.unread), 0);
  };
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
                <Show when={homeCount() > 0}>
                  <span class="spaces-mentions" aria-label={`${String(homeCount())} unread`}>{homeCount()}</span>
                </Show>
              </a>
            </li>
          )}
        </Show>
        <Ready load={held()}>
          {(v) => (
            <For each={v}>
              {(t) => (
                <li>
                  <a class="spaces-item" href={n.linkTo(t.id)} aria-current={t.id === here() ? "page" : undefined} title={titleOf(t)} data-unread={countOf(t.id) === null ? undefined : ""}>
                    <Avatar id={t.id} name={titleOf(t)} size={44} src={t.typed?.kind === "place" ? pictureUrl(n.picture, t.typed.icon) : null} />
                    <span class="spaces-name">{titleOf(t)}</span>
                    <Show when={(countOf(t.id)?.mentions ?? 0) > 0}>
                      <span class="spaces-mentions" aria-label={`${String(countOf(t.id)?.mentions ?? 0)} mentions`}>{countOf(t.id)?.mentions}</span>
                    </Show>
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
