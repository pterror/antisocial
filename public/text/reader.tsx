/** Stored markdown drawn for reading, by the same grammar and Look the editor writes it with. */
import { reader } from "@pterror/interact-editor";
import { useLayoutEffect, useRef } from "preact/hooks";
import { grammar, look, TEXT_CLASS } from "./markdown.ts";

/** Drawn before the browser paints, so an item never shows for a frame without its words. */
export function Markdown(props: { text: string; class?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const drawn = useRef<ReturnType<typeof reader> | null>(null);
  useLayoutEffect(() => {
    const made = reader({ grammar, look, textClass: TEXT_CLASS });
    drawn.current = made;
    host.current?.append(made.element);
    return () => {
      made.stop();
      made.element.remove();
      drawn.current = null;
    };
  }, []);
  useLayoutEffect(() => {
    drawn.current?.show(props.text);
  }, [props.text]);
  return <div class={props.class === undefined ? "rendered" : `rendered ${props.class}`} ref={host} />;
}
