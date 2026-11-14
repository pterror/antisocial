/**
 * Where a space is drawn: its own shadow root, on a host inside a frame the page owns. The owner
 * stylesheet is adopted into that root and nowhere else, so its selectors reach only the space's
 * own markup. The frame (light DOM, outside the root, unreachable by the owner's selectors) clips
 * painting and contains layout, so nothing the owner writes can paint outside the frame's box:
 * `position: fixed` resolves against the frame, and `z-index` stays inside its stacking context.
 * The host is a child of the frame, never the frame itself: `:host` rules with `!important` win over
 * the page's own rules for the host, so they can move the host, but only within the frame.
 * What can still be written there is limited by `src/owner-css.ts`.
 *
 * Sheets in a space's root, in cascade order: the base stylesheet, the viewer's client theme, the
 * owner's stylesheets (the space's, the site's, the page's). The viewer's theme also applies to the
 * page outside spaces.
 */
import { illustration } from "../illustrations.ts";
import { createRenderEffect, onCleanup, type JSX } from "solid-js";
import { insert } from "solid-js/web";
import { sanitise } from "../../src/owner-css.ts";

let base: CSSStyleSheet | null = null;
const theme = new CSSStyleSheet();

/** Loads the stylesheet every space starts from. Called once before the first space is drawn. */
export async function loadSpaceSheet(): Promise<void> {
  const sheet = new CSSStyleSheet();
  const href = document.querySelector<HTMLLinkElement>("link[data-space-css]")?.href;
  if (href === undefined) throw new Error("the page doesn't name its space stylesheet (link[data-space-css])");
  sheet.replaceSync(await (await fetch(href)).text());
  base = sheet;
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, theme];
}

/** The viewer's own client theme, for the page and every space in it. */
export function setTheme(css: string): void {
  theme.replaceSync(css);
}

const FETCHING = /url\(|image-set\(|image\(|cross-fade\(|element\(|paint\(|@import|@font-face/i;

/**
 * The owner's text as a sheet. After the sanitiser, the browser's own parse is checked again, so a
 * difference between the two parsers can't let a fetch through.
 */
export function ownerSheet(css: string): CSSStyleSheet {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(sanitise(css).css);
  const prune = (rules: CSSRuleList, remove: (i: number) => void) => {
    for (let i = rules.length - 1; i >= 0; i--) {
      const rule = rules[i];
      if (rule === undefined) continue;
      if (FETCHING.test(rule.cssText)) remove(i);
      else if (rule instanceof CSSGroupingRule) prune(rule.cssRules, (j) => { rule.deleteRule(j); });
    }
  };
  prune(sheet.cssRules, (i) => { sheet.deleteRule(i); });
  return sheet;
}

export interface FrameProps {
  /** The owner's stylesheets, untrusted, in cascade order. */
  styles: readonly string[];
  /** Draw without the owner's stylesheet, as the viewer chose. */
  plain: boolean;
  /** The site the space is drawn on, as `data-site` on the host, so its default look (space.css, layer `site`) applies. */
  site?: string;
  /** The shadow root, once there is one, for tools that work inside it (the style editor's picker). */
  onRoot?: (root: ShadowRoot | null) => void;
  children: JSX.Element;
}

export function Frame(props: FrameProps) {
  // Made in the page's own document: elements from Solid's templates start in an inert one, whose shadow roots can't adopt the page's sheets.
  const host = document.createElement("div");
  host.className = "space-host";
  createRenderEffect(() => {
    if (props.site === undefined) delete host.dataset.site;
    else host.dataset.site = props.site;
    const art = illustration(props.site);
    if (art === null) host.style.removeProperty("--empty-art");
    else host.style.setProperty("--empty-art", art);
  });
  const root = host.attachShadow({ mode: "open" });
  createRenderEffect(() => {
    const sheets = [...(base === null ? [] : [base]), theme];
    if (!props.plain) for (const css of props.styles) if (css.trim() !== "") sheets.push(ownerSheet(css));
    root.adoptedStyleSheets = sheets;
  });
  insert(root, () => props.children);
  props.onRoot?.(root);
  onCleanup(() => props.onRoot?.(null));
  return (
    <div class="space-frame" data-styled={props.styles.some((c) => c.trim() !== "") && !props.plain ? "" : undefined}>
      {host}
    </div>
  );
}
