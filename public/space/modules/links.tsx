/** A page's outgoing links, tags and backlinks. */
import { act, textOf, titleOf, useProjection, type Session, type Thing } from "../../api.ts";
import { Empty, Show } from "../../common.tsx";
import { get, type Obj } from "../options.ts";

export interface LinksOptions {
  rel: string;
}

export const decodeLinks = (o: Obj): LinksOptions => ({ rel: get.str(o, "rel", "links") });

export interface LinksNeeds {
  s: Session;
  shown: () => Thing | null;
  linkTo: (sub: string) => string;
}

export function links(o: LinksOptions, n: LinksNeeds) {
  return { space: [{ region: "trail" as const, draw: () => <Links o={o} n={n} /> }] };
}

function Links(props: { o: LinksOptions; n: LinksNeeds }) {
  const { n, o } = props;
  const page = n.shown();
  const back = useProjection(n.s, "backlinks", page === null ? null : { scope: page.id, rel: o.rel }, 1);
  const pages = useProjection(n.s, "held", { kind: "page" }, 0);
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
          <select class="links-add" aria-label="Link a page" value="" onChange={(e) => { const to = e.currentTarget.value; if (to !== "") void act(n.s, { do: "relate", scope: page.id, rel: o.rel, to }); }}>
            <option value="">Link a page…</option>
            {pages.state === "ready" &&
              pages.value.things
                .filter((p) => p.id !== page.id)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {titleOf(p)}
                  </option>
                ))}
          </select>
        </li>
      </ul>
      <h2 class="links-label">Linked references</h2>
      <Show load={back}>
        {(v) =>
          v.things.length === 0 ? (
            <Empty>No other page links here.</Empty>
          ) : (
            <ul class="backlinks">
              {v.things.map((p) => (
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
