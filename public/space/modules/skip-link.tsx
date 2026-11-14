/**
 * A control that skips to a region of the layout, as platforms put before their navigation ("Skip
 * to main content"): out of sight until it has focus, the first thing Tab reaches in the space; it
 * moves focus to the region it names. Placing several gives several, in order. It is a button, not
 * a link to `#region`: a space is drawn in a shadow root, which a page's fragment never reaches.
 */
import { opt, options, type Obj } from "../options.ts";

export interface SkipLinkOptions {
  label: string;
  /** The region it goes to, by its name in the composition. */
  to: string;
}

export const skipLinkOptions = options({
  label: opt.text("Skip to main content"),
  to: opt.text("main"),
});

export const decodeSkipLink = (o: Obj): SkipLinkOptions => skipLinkOptions.decode(o);

export function skipLink(o: SkipLinkOptions) {
  return { draw: () => <SkipLink o={o} /> };
}

function SkipLink(props: { o: SkipLinkOptions }) {
  return (
    <button
      type="button"
      class="skip-link"
      data-to={props.o.to}
      onClick={(e) => {
        const root = e.currentTarget.getRootNode();
        if (!("querySelectorAll" in root)) return;
        // A layout region, not an item's region of the same name.
        const region = [...(root as ParentNode).querySelectorAll<HTMLElement>(`[data-region="${CSS.escape(props.o.to)}"]`)].find((el) => el.closest("article") === null);
        if (region === undefined) return;
        if (!region.hasAttribute("tabindex")) region.tabIndex = -1;
        region.focus();
      }}
    >
      {props.o.label}
    </button>
  );
}
