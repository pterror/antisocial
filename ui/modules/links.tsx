/** What a page links to, its tags, and the pages that link to it. */
import { For, Show } from "solid-js";
import { Empty, Ready } from "../../public/common.tsx";
import { Failed, useFailure, type Answered } from "../../public/failure.tsx";
import type { Loaded } from "../../public/space/read.ts";

export interface LinkedPage {
  readonly id: string;
  readonly name: string;
}

export interface LinksNeeds {
  /** The page shown, where one is. */
  page: () => string | null;
  tags: () => readonly string[];
  out: () => readonly LinkedPage[];
  /** The pages that link to it, each with how what's written on it begins. */
  back: () => Loaded<readonly (LinkedPage & { readonly excerpt: string })[]>;
  /** The pages it can link to. */
  pages: () => readonly LinkedPage[];
  link: (page: string, to: string) => Promise<Answered>;
  linkTo: (page: string) => string;
}

export function links(_o: unknown, n: LinksNeeds) {
  return { draw: () => <Links n={n} /> };
}

function Links(props: { n: LinksNeeds }) {
  return (
    <Show when={props.n.page()} keyed>
      {(page) => <PageLinks n={props.n} page={page} />}
    </Show>
  );
}

function PageLinks(props: { n: LinksNeeds; page: string }) {
  const { n, page } = props;
  const linking = useFailure();
  return (
    <section class="links" aria-label="Links">
      <Show when={n.tags().length > 0}>
        <ul class="tags">
          <For each={n.tags()}>{(t) => <li class="tag">{t}</li>}</For>
        </ul>
      </Show>
      <h2 class="links-label">Links to</h2>
      <ul class="links-out">
        <For each={n.out()}>
          {(p) => (
            <li>
              <a class="link" href={n.linkTo(p.id)}>
                {p.name || "Untitled"}
              </a>
            </li>
          )}
        </For>
        <li>
          <select
            class="links-add"
            aria-label="Link a page"
            onChange={(e) => {
              const to = e.currentTarget.value;
              e.currentTarget.value = "";
              if (to !== "") void linking.attempt(n.link(page, to));
            }}
          >
            <option value="">Link a page…</option>
            <For each={n.pages().filter((p) => p.id !== page)}>{(p) => <option value={p.id}>{p.name || "Untitled"}</option>}</For>
          </select>
          <Failed reason={linking.failed()} />
        </li>
      </ul>
      <h2 class="links-label">Linked references</h2>
      <Ready load={n.back()}>
        {() => {
          const back = () => { const b = n.back(); return b.state === "ready" ? b.value : []; };
          return (
            <Show when={back().length > 0} fallback={<Empty>No other page links here.</Empty>}>
              <ul class="backlinks">
                <For each={back()}>
                  {(p) => (
                    <li>
                      <a class="backlink" href={n.linkTo(p.id)}>
                        <span class="backlink-title">{p.name || "Untitled"}</span>
                        <span class="backlink-excerpt">{p.excerpt}</span>
                      </a>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          );
        }}
      </Ready>
    </section>
  );
}
