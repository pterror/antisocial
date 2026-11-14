/** A page's outgoing links, tags and backlinks. */
import type { Action, Outcome } from "../../../src/actions.ts";
import { textOf, titleOf, type Thing } from "../../things.ts";
import { Empty, Show } from "../../common.tsx";
import { opt, options, type Obj } from "../options.ts";
import { useRead } from "../read.ts";
import { Failed, useFailure } from "../../failure.tsx";

export interface LinksOptions {
  rel: string;
}

export const linksOptions = options({
  rel: opt.text("links"),
});

export const decodeLinks = (o: Obj): LinksOptions => linksOptions.decode(o);

export interface LinksNeeds {
  /** Tells when answers already given may be out of date. */
  changes: (listener: () => void) => () => void;
  /** Things that relate to `scope` by `rel`. */
  backlinks: (scope: string, rel: string, depth: number) => Promise<Thing[]>;
  /** Every held thing of a kind. */
  held: (kind: string, depth: number) => Promise<Thing[]>;
  act: (action: Action) => Promise<Outcome>;
  shown: () => Thing | null;
  linkTo: (sub: string) => string;
}

export function links(o: LinksOptions, n: LinksNeeds) {
  return { draw: () => <Links o={o} n={n} /> };
}

function Links(props: { o: LinksOptions; n: LinksNeeds }) {
  const { n, o } = props;
  const page = n.shown();
  const back = useRead(n.changes, n.backlinks, page === null ? null : [page.id, o.rel, 1]);
  const pages = useRead(n.changes, n.held, ["page", 0]);
  const linking = useFailure();
  if (page === null || page.typed?.kind !== "page") return null;
  const outgoing = (page.relations ?? []).filter((r) => r.rel === o.rel);
  const tags = (page.relations ?? []).filter((r) => r.rel === "tagged");
  return (
    <section class="links" aria-label="Links">
      {tags.length > 0 && (
        <ul class="tags">
          {tags.map((t) => (
            <li key={t.to.id} class="tag">
              {t.to.name}
            </li>
          ))}
        </ul>
      )}
      <h2 class="links-label">Links to</h2>
      <ul class="links-out">
        {outgoing.map((r) => (
          <li key={r.to.id}>
            <a class="link" href={n.linkTo(r.to.id)}>
              {r.to.name}
            </a>
          </li>
        ))}
        <li>
          <select class="links-add" aria-label="Link a page" value="" onChange={(e) => { const to = e.currentTarget.value; if (to !== "") void linking.attempt(n.act({ do: "relate", scope: page.id, rel: o.rel, to })); }}>
            <option value="">Link a page…</option>
            {pages.state === "ready" &&
              pages.value
                .filter((p) => p.id !== page.id)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {titleOf(p)}
                  </option>
                ))}
          </select>
          <Failed reason={linking.failed} />
        </li>
      </ul>
      <h2 class="links-label">Linked references</h2>
      <Show load={back}>
        {(v) =>
          v.length === 0 ? (
            <Empty>No other page links here.</Empty>
          ) : (
            <ul class="backlinks">
              {v.map((p) => (
                <li key={p.id}>
                  <a class="backlink" href={n.linkTo(p.id)}>
                    <span class="backlink-title">{titleOf(p)}</span>
                    <span class="backlink-excerpt">{(p.contains ?? []).map(textOf).find((x) => x !== "") ?? ""}</span>
                  </a>
                </li>
              ))}
            </ul>
          )
        }
      </Show>
    </section>
  );
}
