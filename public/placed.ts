import { onCleanup } from "solid-js";

/**
 * Starts something for an element once it's in the page, and stops it when the component goes. A
 * list's new row is only in the page after it's drawn, and what starts before then goes wrong:
 * CodeMirror takes the document for its root, so in a shadow root it can't tell it has the focus, and
 * Chrome never lets go of an IntersectionObserver that began on an element outside the page, nor of
 * the page that element was in.
 */
export function whenPlaced(element: Element, start: () => () => void): void {
  let stop: (() => void) | undefined;
  let gone = false;
  if (element.isConnected) stop = start();
  else queueMicrotask(() => { if (!gone) stop = start(); });
  onCleanup(() => {
    gone = true;
    stop?.();
  });
}
