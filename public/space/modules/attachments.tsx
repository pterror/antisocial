/**
 * The files attached to an item: images and video drawn in place, sounds with their own controls,
 * any other file as a card with its name, size and a download. A file the item declares whose bytes
 * haven't arrived (still uploading, or the upload failed) is drawn as such, never as broken media.
 */
import { For, Match, Show, Switch, type JSX } from "solid-js";
import type { Attachment } from "../../../src/kinds.ts";
import type { Thing } from "../../things.ts";
import { formatSize } from "../attach.tsx";
import { opt, options, type Obj } from "../options.ts";

export interface AttachmentsOptions {
  /** Images and video side by side in a grid (a timeline's 2×2), or each at its own size, one under another (a chat's). */
  layout: "grid" | "stack";
  /** A mark on images and video that carry a description, opening it, as microblogs show "ALT". */
  altBadge: boolean;
}

export const attachmentsOptions = options({
  layout: opt.choice(["grid", "stack"] as const, "stack"),
  altBadge: opt.bool(false),
});

export const decodeAttachments = (o: Obj): AttachmentsOptions => attachmentsOptions.decode(o);

export interface AttachmentsNeeds {
  /** Where an attached file's bytes are served, under its own name, to show (`download` false) or to save. */
  file: (item: string, prop: string, name: string, download: boolean) => string;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function attachments(o: AttachmentsOptions, n: AttachmentsNeeds) {
  return { item: (item: Thing) => <Attachments o={o} n={n} item={item} /> };
}

const visual = (a: Attachment) => a.type.startsWith("image/") || a.type.startsWith("video/");

function Attachments(props: { o: AttachmentsOptions; n: AttachmentsNeeds; item: Thing }) {
  const all = () => (props.item.typed?.kind === "message" ? props.item.typed.attachments : []);
  const media = () => all().filter(visual);
  const files = () => all().filter((a) => !visual(a));
  const src = (a: Attachment) => props.n.file(props.item.id, a.prop, a.name, false);
  return (
    <Show when={all().length > 0}>
      <div class="attachments" data-layout={props.o.layout} data-count={media().length}>
        <Show when={media().length > 0}>
          <div class="attachments-media">
            <For each={media()}>
              {(a) => (
                <figure class="attachment" data-type={a.type.split("/")[0]} data-state={a.ready ? undefined : "missing"}>
                  <Switch>
                    <Match when={!a.ready}>
                      <span class="attachment-missing">{a.name} isn't here yet</span>
                    </Match>
                    <Match when={a.type.startsWith("image/")}>
                      <img class="attachment-image" src={src(a)} alt={a.alt} loading="lazy" />
                    </Match>
                    <Match when={a.type.startsWith("video/")}>
                      <video class="attachment-video" src={src(a)} controls preload="metadata" aria-label={a.alt === "" ? a.name : a.alt} />
                    </Match>
                  </Switch>
                  <Show when={props.o.altBadge && a.alt !== "" ? a.alt : null}>
                    {(alt) => (
                      <details class="attachment-alt">
                        <summary>ALT</summary>
                        <p>{alt()}</p>
                      </details>
                    )}
                  </Show>
                </figure>
              )}
            </For>
          </div>
        </Show>
        <For each={files()}>
          {(a) => (
            <div class="attachment-file" data-type={a.type.split("/")[0]} data-state={a.ready ? undefined : "missing"}>
              <Show when={a.ready && a.type.startsWith("audio/")}>
                <audio class="attachment-audio" src={src(a)} controls preload="metadata" aria-label={a.name} />
              </Show>
              <span class="attachment-icon">{props.n.icon("file")}</span>
              <span class="attachment-about">
                <Show when={a.ready} fallback={<span class="attachment-name">{a.name}</span>}>
                  <a class="attachment-name" href={props.n.file(props.item.id, a.prop, a.name, true)} download={a.name}>
                    {a.name}
                  </a>
                </Show>
                <span class="attachment-size">{a.ready ? formatSize(a.size) : `${formatSize(a.size)}, isn't here yet`}</span>
              </span>
              <Show when={a.ready}>
                <a class="attachment-download" href={props.n.file(props.item.id, a.prop, a.name, true)} download={a.name}>
                  {props.n.icon("download", `Download ${a.name}`)}
                </a>
              </Show>
            </div>
          )}
        </For>
      </div>
    </Show>
  );
}
