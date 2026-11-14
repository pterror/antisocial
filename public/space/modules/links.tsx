/** A page's outgoing links, tags and backlinks. */
import type { Action, Outcome } from "../../../src/actions.ts";
import { textOf, titleOf, type Thing } from "../../things.ts";
import { For, Show } from "solid-js";
import { Empty, Ready } from "../../common.tsx";
import { opt, options, type Obj } from "../options.ts";
import { createRead, readyValue } from "../read.ts";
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
  const { n } = props;
  const page = () => {
    const p = n.shown();
    return p !== null && p.typed?.kind === "page" ? p : null;
  };
  return (
    <Show when={page()} keyed>
      {(p) => <PageLinks o={props.o} n={n} page={p} />}
    </Show>
  );
}

function PageLinks(props: { o: LinksOptions; n: LinksNeeds; page: Thing }) {
  const { n, o, page } = props;
  const back = createRead(n.changes, n.backlinks, () => [page.id, o.rel, 1]);
  const pages = createRead(n.changes, n.held, () => ["page", 0]);
  const linking = useFailure();
  const outgoing = () => (page.relations ?? []).filter((r) => r.rel === o.rel);
  const tags = () => (page.relations ?? []).filter((r) => r.rel === "tagged");
  return (
    <section class="links" aria-label="Links">
      <Show when={tags().length > 0}>
        <ul class="tags">
          <For each={tags()}>{(t) => <li class="tag">{t.to.name}</li>}</For>
        </ul>
      </Show>
      <h2 class="links-label">Links to</h2>
      <ul class="links-out">
        <For each={outgoing()}>
          {(r) => (
            <li>
              <a class="link" href={n.linkTo(r.to.id)}>
                {r.to.name}
              </a>
            </li>
          )}
        </For>
        <li>
          <select
            class="links-add"
            aria-label="Link a page"
            value=""
            onChange={(e) => {
              const to = e.currentTarget.value;
              e.currentTarget.value = "";
              if (to !== "") void linking.attempt(n.act({ do: "relate", scope: page.id, rel: o.rel, to }));
            }}
          >
            <option value="">Link a page…</option>
            <For each={(readyValue(pages()) ?? []).filter((p) => p.id !== page.id)}>{(p) => <option value={p.id}>{titleOf(p)}</option>}</For>
          </select>
          <Failed reason={linking.failed()} />
        </li>
      </ul>
      <h2 class="links-label">Linked references</h2>
      <Ready load={back()}>
        {(v) => (
          <Show when={v.length > 0} fallback={<Empty>No other page links here.</Empty>}>
            <ul class="backlinks">
              <For each={v}>
                {(p) => (
                  <li>
                    <a class="backlink" href={n.linkTo(p.id)}>
                      <span class="backlink-title">{titleOf(p)}</span>
                      <span class="backlink-excerpt">{(p.contains ?? []).map(textOf).find((x) => x !== "") ?? ""}</span>
                    </a>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        )}
      </Ready>
    </section>
  );
}
