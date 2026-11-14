/** What many people are writing about lately, each leading to a search for it, as a timeline's side shows it. */
import { For, Show } from "solid-js";
import { createRead, readyValue } from "../read.ts";
import { opt, options, type Obj } from "../options.ts";

export const trendsOptions = options({
  title: opt.text("Trending"),
  /** How far back, in days, writing counts. */
  days: opt.int(7),
  n: opt.int(5),
});

export type TrendsOptions = ReturnType<typeof trendsOptions.decode>;

export const decodeTrends = (o: Obj): TrendsOptions => trendsOptions.decode(o);

export interface TrendsNeeds {
  /** Tells when answers already given may be out of date. */
  changes: (listener: () => void) => () => void;
  /** Up to `n` terms written about in the last `days`, most first, each with how many posts. */
  trends: (days: number, n: number) => Promise<readonly { term: string; posts: number }[]>;
  /** Where searching for a term goes. */
  linkTo: (term: string) => string;
}

export function trends(o: TrendsOptions, n: TrendsNeeds) {
  return { draw: () => <Trends o={o} n={n} /> };
}

function Trends(props: { o: TrendsOptions; n: TrendsNeeds }) {
  const { o, n } = props;
  const read = createRead(n.changes, n.trends, () => [o.days, o.n] as const);
  const list = () => readyValue(read()) ?? [];
  return (
    <Show when={list().length > 0}>
      <section class="trends card" aria-label={o.title}>
        <h2 class="trends-title card-title">{o.title}</h2>
        <ol class="trends-list">
          <For each={list()}>
            {(t, i) => (
              <li class="trend">
                <a class="trend-link" href={n.linkTo(t.term)}>
                  <span class="trend-rank">{i() + 1}</span>
                  <span class="trend-term">{t.term}</span>
                  <span class="trend-count">
                    {t.posts} {t.posts === 1 ? "post" : "posts"}
                  </span>
                </a>
              </li>
            )}
          </For>
        </ol>
      </section>
    </Show>
  );
}
