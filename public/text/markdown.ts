/**
 * The one markdown every post, comment, message and block is written and read in: one grammar
 * and one Look, shared by the editor and the reader, so what is written is drawn the way readers
 * see it. Stored text is the markdown source; nothing here changes it.
 */
import type { Look } from "@pterror/interact-editor/look";
import { gfmLook, htmlInMarkdown, htmlLook, markdownLook } from "@pterror/interact-markdown";
import type { HtmlElement } from "@pterror/interact-markdown/look";
import { GFM, parser } from "@lezer/markdown";

/** The class the editor's content and the reader's element both take; stylesheets target it. */
export const TEXT_CLASS = "md";

export const grammar = parser.configure([GFM, htmlInMarkdown]);

const PHRASING = new Set(["a", "abbr", "b", "br", "code", "del", "em", "i", "img", "ins", "kbd", "mark", "q", "s", "small", "span", "strong", "sub", "sup", "u"]);
const BLOCKS = new Set(["blockquote", "details", "div", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "li", "ol", "p", "pre", "summary", "table", "tbody", "td", "th", "thead", "tr", "ul"]);
const KEPT_ATTRIBUTES = new Set(["alt", "title", "width", "height", "colspan", "rowspan", "open", "type", "disabled", "checked"]);

/** A URL is kept only when it can't run script: web addresses, mail, and this server's paths. */
function safeUrl(url: string): boolean {
  return /^(https?:|mailto:)/i.test(url) || (url.startsWith("/") && !url.startsWith("//"));
}

/**
 * The policy for elements whose attributes come from the text: known elements only, no classes,
 * styles or handlers, and only URLs that can't run script. Anything else is drawn as its source.
 */
function html(name: string, attributes: Readonly<Record<string, string>>, content: string | undefined): HtmlElement | undefined {
  const tag = name.toLowerCase();
  if (tag === "input") return attributes.type === "checkbox" ? { name: tag, attributes: { type: "checkbox", disabled: "" } } : undefined;
  if (!PHRASING.has(tag) && !BLOCKS.has(tag)) return undefined;
  const kept: Record<string, string> = {};
  for (const [k, v] of Object.entries(attributes)) {
    const key = k.toLowerCase();
    if (KEPT_ATTRIBUTES.has(key)) kept[key] = v;
    else if ((key === "href" || key === "src") && safeUrl(v)) kept[key] = v;
  }
  if (tag === "a" && kept.href !== undefined) kept.rel = "noopener noreferrer";
  return content === undefined ? { name: tag, attributes: kept } : { name: tag, attributes: kept, content };
}

export const look: Look = { ...markdownLook(html), ...gfmLook(html), ...htmlLook(html) };
