/**
 * A card for the links in an item: the linked page's title, description, site and image, as the node
 * read them at its edge (`src/preview.ts`). The image comes through the node too, so a reader's
 * browser never contacts the linked site. A link the node can't preview draws nothing, as on the
 * platforms.
 */
import { For, Show } from "solid-js";
import type { Previewed } from "../../../src/preview.ts";
import { textOf, type Thing } from "../../things.ts";
import { opt, options, type Obj } from "../options.ts";
import { createRead, readyValue } from "../read.ts";

export interface LinkPreviewOptions {
  /** How many links get a card. */
  max: number;
  /** Which links: the first ones written, or the last (a microblog cards its last link). */
  pick: "first" | "last";
  /** A card with a thumbnail beside its words, a large image over them, or words only. */
  layout: "card" | "large" | "compact";
  /** Whether an item with its own pictures or files still gets cards. */
  withMedia: boolean;
}

export const linkPreviewOptions = options({
  max: opt.int(1),
  pick: opt.choice(["first", "last"] as const, "first"),
  layout: opt.choice(["card", "large", "compact"] as const, "card"),
  withMedia: opt.bool(true),
});

export const decodeLinkPreview = (o: Obj): LinkPreviewOptions => linkPreviewOptions.decode(o);

export interface LinkPreviewNeeds {
  preview: (url: string) => Promise<Previewed>;
  /** Where the node serves a preview's image. */
  image: (url: string) => string;
}

/** Previews don't change with the world, so each link's is asked once. */
const unchanging = () => () => undefined;

/** The web addresses in markdown text, in order, each once: bare ones and link targets. Code isn't read. */
export function linksIn(text: string): string[] {
  const plain = text.replace(/```[\s\S]*?```|`[^`\n]*`/g, " ");
  const found = plain.match(/https?:\/\/[^\s<>()[\]"']+[^\s<>()[\]"'.,;:!?]/g) ?? [];
  return [...new Set(found)];
}

export function linkPreview(o: LinkPreviewOptions, n: LinkPreviewNeeds) {
  return {
    item: (item: Thing) => {
      const links = () => {
        if (!o.withMedia && item.typed?.kind === "message" && (item.typed.image !== null || item.typed.attachments.length > 0)) return [];
        const all = linksIn(textOf(item));
        return o.pick === "first" ? all.slice(0, o.max) : all.slice(-o.max);
      };
      return (
        <Show when={links().length > 0}>
          <div class="link-previews" data-layout={o.layout}>
            <For each={links()}>{(url) => <Card o={o} n={n} url={url} />}</For>
          </div>
        </Show>
      );
    },
  };
}

function Card(props: { o: LinkPreviewOptions; n: LinkPreviewNeeds; url: string }) {
  const read = createRead(unchanging, props.n.preview, () => [props.url] as const);
  const shown = () => {
    const p = readyValue(read());
    return p?.ok === true && (p.preview.title !== "" || p.preview.description !== "") ? p.preview : null;
  };
  return (
    <Show when={shown()}>
      {(p) => (
        <a class="link-preview" href={props.url} target="_blank" rel="noopener noreferrer nofollow" data-layout={props.o.layout} data-image={p().image === null || props.o.layout === "compact" ? undefined : ""}>
          <Show when={props.o.layout !== "compact" ? p().image : null}>{(src) => <img class="link-preview-image" src={props.n.image(src())} alt="" loading="lazy" />}</Show>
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
      )}
    </Show>
  );
}
