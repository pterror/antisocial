export type { Overlay };

/** Stored markdown drawn for reading, by the same grammar and Look the editor writes it with. */
import { reader } from "@pterror/interact-editor";
import type { Overlay } from "@pterror/interact-editor/reader";
import { createRenderEffect, onCleanup } from "solid-js";
import { grammar, look, TEXT_CLASS } from "./markdown.ts";

/** Drawn as the element is made, so an item never shows for a frame without its words. */
export function Markdown(props: { text: string; class?: string; /** Ranges drawn over the text (mentions, custom emoji), fixed for the reader's life. */ overlays?: readonly Overlay[] }) {
  const made = reader({ grammar, look, textClass: TEXT_CLASS, overlays: props.overlays ?? [] });
  createRenderEffect(() => {
    made.show(props.text);
  });
  onCleanup(() => {
    made.stop();
    made.element.remove();
  });
  return (
    <div class={props.class === undefined ? "rendered" : `rendered ${props.class}`}>
      {made.element}
    </div>
  );
}
