/**
 * What the look editor reads from and does to the live page inside a space's shadow root: which
 * hook an element is styled by, a selector for one element, forcing a state for the preview,
 * what colour an element is seen on, which token a property comes from, and picking a colour
 * from the page.
 */
import { parseColour, rgbToOklch, over, type Oklch } from "./colour.ts";

/** The hook a picked element is styled by: its own first class, or its nearest ancestor's within the space. */
export function hookOf(el: Element | null): string | null {
  for (let at = el; at !== null; at = at.parentElement) {
    const first = at.classList[0];
    if (first !== undefined && !first.startsWith("cm-")) return `.${first}`;
  }
  return null;
}

/** The element a hook was found on. */
export function hookElement(el: Element | null): Element | null {
  for (let at = el; at !== null; at = at.parentElement) {
    const first = at.classList[0];
    if (first !== undefined && !first.startsWith("cm-")) return at;
  }
  return null;
}

/** The hooks from the space down to an element, for widening a pick. */
export function trail(el: Element | null): string[] {
  const out: string[] = [];
  for (let at = el; at !== null; at = at.parentElement) {
    const h = hookOf(at);
    if (h !== null && at.classList[0] !== undefined && !out.includes(h)) out.unshift(h);
    if (at.classList.contains("space")) break;
  }
  return out;
}

export function matching(root: ShadowRoot, selector: string): Element[] {
  try {
    return [...root.querySelectorAll(selector)];
  } catch {
    return [];
  }
}

const quoted = (s: string) => (/^[\w-]*$/.test(s) ? `"${s}"` : null);

/**
 * A selector that reaches this element alone, now: its hook, under the nearest item it is in
 * (items carry their thing's id as `data-id`), narrowed by position among its kind if that isn't
 * enough. It follows the thing, not the place on screen; it stops matching if the markup around
 * the element changes.
 */
export function selectorFor(root: ShadowRoot, el: Element): string | null {
  const hook = hookOf(el);
  if (hook === null) return null;
  const own = hookElement(el) ?? el;
  if (matching(root, hook).length === 1) return hook;
  const item = own.closest("[data-id]");
  const id = item?.getAttribute("data-id");
  const q = id === null || id === undefined ? null : quoted(id);
  const first = item?.classList[0];
  const scope = item && q !== null && first !== undefined ? `.${first}[data-id=${q}]` : null;
  const base = scope === null ? hook : item === own ? scope : `${scope} ${hook}`;
  const all = matching(root, base);
  if (all.length === 1) return base;
  const at = all.indexOf(own);
  if (at < 0) return null;
  const byType = (e: Element) => [...(e.parentElement?.children ?? [])].filter((s) => s.tagName === e.tagName).indexOf(e) + 1;
  const narrowed = `${base}:nth-of-type(${String(byType(own))})`;
  return matching(root, narrowed).length === 1 ? narrowed : null;
}

export type State = "none" | "hover" | "focus" | "active" | "selected";

const SELECTED = `:is([aria-selected="true"], [aria-current]:not([aria-current="false"]), [aria-pressed="true"], [aria-checked="true"], [data-state="selected"])`;
const SUFFIX: Record<Exclude<State, "none">, string> = { hover: ":hover", focus: ":focus-visible", active: ":active", selected: SELECTED };

function splitList(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
    else if (ch === "," && depth === 0) {
      out.push(s.slice(from, i).trim());
      from = i + 1;
    }
  }
  out.push(s.slice(from).trim());
  return out;
}

/** The selector for `selector` in a state: the state's pseudo-class (or, for selected, its attributes) on each selector in the list. */
export const inState = (selector: string, state: State) => (state === "none" ? selector : splitList(selector).map((s) => `${s}${SUFFIX[state]}`).join(", "));

export const FORCE = "data-look-force";
const FORCED: Record<Exclude<State, "none">, RegExp> = {
  hover: /:hover\b/g,
  focus: /:focus(-visible)?\b(?!-)/g,
  active: /:active\b/g,
  selected: new RegExp(SELECTED.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"),
};

/**
 * Rules that draw `state` on elements carrying `data-look-force`, copied from every rule written
 * for that state in `sheets` and in `text`, for the preview: a pseudo-class can't be forced from
 * a page, so the editor marks the elements and draws them as if in the state.
 */
export function forcedRules(sheets: readonly CSSStyleSheet[], text: string, state: State): string {
  if (state === "none") return "";
  const re = FORCED[state];
  const out: string[] = [];
  const edited = new CSSStyleSheet();
  try {
    edited.replaceSync(text);
  } catch {
    // Unparsable text forces nothing.
  }
  for (const sheet of [...sheets, edited]) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    for (const rule of rules) {
      if (!(rule instanceof CSSStyleRule) || rule.selectorText.includes(FORCE)) continue;
      re.lastIndex = 0;
      if (!re.test(rule.selectorText)) continue;
      re.lastIndex = 0;
      out.push(`${rule.selectorText.replace(re, `[${FORCE}~="${state}"]`)} { ${rule.style.cssText} }`);
    }
  }
  return out.length === 0 ? "" : `\n/* forced for the preview */\n${out.join("\n")}\n`;
}

/** Marks `elements` as forced into `state`, and unmarks them when called again. */
export function force(elements: readonly Element[], state: State): () => void {
  if (state === "none") return () => undefined;
  for (const el of elements) el.setAttribute(FORCE, state);
  return () => {
    for (const el of elements) el.removeAttribute(FORCE);
  };
}

/** A CSS colour as the browser resolves it inside `root` (names, `var()`, `color-mix()`), or null if it isn't one. */
export function resolveColour(root: ShadowRoot | Element, css: string): Oklch | null {
  const direct = parseColour(css);
  if (direct !== null) return direct;
  const probe = document.createElement("span");
  probe.style.color = "rgb(1 2 3 / 0.5)";
  probe.style.color = css;
  if (probe.style.color === "rgba(1, 2, 3, 0.5)") return null;
  probe.style.display = "none";
  root.appendChild(probe);
  const computed = getComputedStyle(probe).color;
  probe.remove();
  return parseColour(computed) ?? viaCanvas(computed);
}

let canvas: CanvasRenderingContext2D | null = null;
/** Any colour the browser can paint, read back as sRGB from one pixel. */
function viaCanvas(css: string): Oklch | null {
  canvas ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (canvas === null) return null;
  canvas.clearRect(0, 0, 1, 1);
  canvas.fillStyle = css;
  canvas.fillRect(0, 0, 1, 1);
  const [r = 0, g = 0, b = 0, a = 255] = canvas.getImageData(0, 0, 1, 1).data;
  return rgbToOklch({ r: r / 255, g: g / 255, b: b / 255 }, a / 255);
}

/** The colour an element's own background is seen as: its background over each ancestor's, up to the page. */
export function seenBackground(el: Element): Oklch {
  const layers: Oklch[] = [];
  for (let at: Element | null = el; at !== null; at = at.parentElement ?? (at.getRootNode() instanceof ShadowRoot ? (at.getRootNode() as ShadowRoot).host : null)) {
    const c = parseColour(getComputedStyle(at).backgroundColor) ?? viaCanvas(getComputedStyle(at).backgroundColor);
    if (c === null || c.alpha === 0) continue;
    layers.push(c);
    if (c.alpha >= 1) break;
  }
  let seen: Oklch = parseColour(getComputedStyle(document.body).backgroundColor) ?? { l: 1, c: 0, h: 0, alpha: 1 };
  for (const layer of layers.reverse()) seen = over(layer, seen);
  return { ...seen, alpha: 1 };
}

const SHORTHANDS: Partial<Record<string, string[]>> = {
  "background-color": ["background"],
  "border-color": ["border"],
  color: [],
  "border-radius": [],
};

/**
 * The token a property's value comes from on this element, if its winning rule writes it as one
 * `var()`: the last rule in `sheets` that matches the element and sets the property (or its
 * shorthand) to `var(--x)`. Specificity isn't weighed; the last match stands in for the winner.
 */
export function tokenOf(sheets: readonly CSSStyleSheet[], el: Element, property: string): string | null {
  let found: string | null = null;
  const names = [property, ...(SHORTHANDS[property] ?? [])];
  const visit = (rules: CSSRuleList) => {
    for (const rule of rules) {
      if (rule instanceof CSSMediaRule) {
        if (matchMedia(rule.conditionText).matches) visit(rule.cssRules);
        continue;
      }
      if (!(rule instanceof CSSStyleRule)) continue;
      let hit = false;
      try {
        hit = el.matches(rule.selectorText);
      } catch {
        hit = false;
      }
      if (!hit) continue;
      for (const n of names) {
        const m = /^var\((--[\w-]+)\)$/.exec(rule.style.getPropertyValue(n).trim());
        if (m?.[1] !== undefined) found = m[1];
      }
    }
  };
  for (const s of sheets) {
    try {
      visit(s.cssRules);
    } catch {
      // A sheet that can't be read has nothing to say.
    }
  }
  return found;
}

/**
 * Waits for a press on the page and gives the colour under it: the pressed element's background as
 * seen, or its text colour when it has no background of its own. Escape gives null. The press does
 * nothing else.
 */
export function pickColour(root: ShadowRoot): Promise<Oklch | null> {
  return new Promise((resolve) => {
    const host = root.host as HTMLElement;
    host.setAttribute("data-look-eyedropper", "");
    const done = (c: Oklch | null) => {
      root.removeEventListener("pointerdown", down, true);
      document.removeEventListener("keydown", key, true);
      resolve(c);
    };
    const swallow = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
    };
    const last = (e: Event) => {
      swallow(e);
      host.removeAttribute("data-look-eyedropper");
    };
    const down = (e: Event) => {
      swallow(e);
      // The click that ends this press is swallowed too, and then nothing more. The host is marked
      // until then, so other listeners on the page can tell the press was this one's.
      root.addEventListener("click", last, { capture: true, once: true });
      setTimeout(() => {
        root.removeEventListener("click", last, true);
        host.removeAttribute("data-look-eyedropper");
      }, 1000);
      const t = e.composedPath()[0];
      if (!(t instanceof Element)) return;
      const own = parseColour(getComputedStyle(t).backgroundColor);
      done(own === null || own.alpha === 0 ? (resolveColour(t, getComputedStyle(t).color) ?? seenBackground(t)) : seenBackground(t));
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      host.removeAttribute("data-look-eyedropper");
      done(null);
    };
    root.addEventListener("pointerdown", down, true);
    document.addEventListener("keydown", key, true);
  });
}
