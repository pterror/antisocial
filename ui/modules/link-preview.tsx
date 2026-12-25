/**
 * A card for the links in an item: the linked page's title, description, site and picture, as the
 * server read them. The picture comes through the server too, so a reader's browser never contacts the
 * linked site. A link the server can't preview draws nothing, as on the platforms.
 */
import { For, Show } from "solid-js";
import type { Row } from "../../client/index.ts";
import { opt, options } from "../../public/space/options.ts";
import { parts, words } from "../item.ts";

export const linkPreviewOptions = options({
  /** How many links get a card. */
  max: opt.int(1),
  /** Which links: the first ones written, or the last (a microblog cards its last link). */
  pick: opt.choice(["first", "last"] as const, "first"),
  /** A card with a thumbnail beside its words, a large picture over them, or words only. */
  layout: opt.choice(["card", "large", "compact"] as const, "card"),
  /** Whether an item with its own pictures or files still gets cards. */
  withMedia: opt.bool(true),
});

export type LinkPreviewOptions = ReturnType<typeof linkPreviewOptions.decode>;

export interface Preview {
  site: string;
  title: string;
  description: string;
  /** Where its picture is served, if it has one. */
  picture: string | null;
}

export interface LinkPreviewNeeds {
  /** What a page says of itself; null while that's not known, and where there's nothing to show. */
  preview: (url: string) => Preview | null;
}

/** The web addresses in markdown text, in order, each once: bare ones and link targets. Code isn't read. */
export function linksIn(text: string): string[] {
  const plain = text.replace(/```[\s\S]*?```|`[^`\n]*`/g, " ");
  const found = plain.match(/https?:\/\/[^\s<>()[\]"']+[^\s<>()[\]"'.,;:!?]/g) ?? [];
  return [...new Set(found)];
}

export function linkPreview(o: LinkPreviewOptions, n: LinkPreviewNeeds) {
  const chosen = (row: Row): readonly string[] => {
    if (!o.withMedia && parts(row.item).some((p) => p.item?.is?.media !== undefined)) return [];
    const all = linksIn(words(row.item));
    return o.pick === "first" ? all.slice(0, o.max) : all.slice(-o.max);
  };
  return {
    item: (row: Row) => (
      <Show when={chosen(row).length > 0}>
        <div class="link-previews" data-layout={o.layout}>
          <For each={chosen(row)}>{(url) => <Card o={o} n={n} url={url} />}</For>
        </div>
      </Show>
    ),
  };
}

function Card(props: { o: LinkPreviewOptions; n: LinkPreviewNeeds; url: string }) {
  const { o, n } = props;
  return (
    <Show when={n.preview(props.url)}>
      {(p) => {
        const picture = () => (o.layout === "compact" ? null : p().picture);
        return (
          <a class="link-preview" href={props.url} target="_blank" rel="noopener noreferrer nofollow" data-layout={o.layout} data-image={picture() === null ? undefined : ""}>
            <Show when={picture()}>{(src) => <img class="link-preview-image" src={src()} alt="" loading="lazy" />}</Show>
            <span class="link-preview-words">
              <span class="link-preview-site">{p().site}</span>
              <Show when={p().title !== ""}>
                <span class="link-preview-title">{p().title}</span>
              </Show>
              <Show when={p().description !== ""}>
                <span class="link-preview-description">{p().description}</span>
              </Show>
            </span>
          </a>
        );
      }}
    </Show>
  );
}
