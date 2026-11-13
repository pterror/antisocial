/**
 * A stylesheet's text read as rules and declarations, and the edits that set or remove one
 * declaration. The text stays the one source of truth: every visual edit is a change to it, so the
 * source view, undo and what's saved can never disagree with the controls. Only top-level rules are
 * edited visually; anything else (at-rules, nesting) is kept as written and left to the source view.
 */
import { parser } from "@lezer/css";
import type { SyntaxNode } from "@lezer/common";

export interface Declaration {
  property: string;
  value: string;
  from: number;
  to: number;
  valueFrom: number;
  valueTo: number;
}

export interface Rule {
  selector: string;
  from: number;
  to: number;
  /** Where the rule's `}` is. */
  close: number;
  declarations: Declaration[];
}

export interface Change {
  from: number;
  to: number;
  insert: string;
}

/** Selectors compared as written, ignoring whitespace runs. */
export const sameSelector = (a: string, b: string) => a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim();

export function rulesOf(text: string): Rule[] {
  const tree = parser.parse(text);
  const read = (n: SyntaxNode) => text.slice(n.from, n.to);
  const out: Rule[] = [];
  for (let r = tree.topNode.firstChild; r !== null; r = r.nextSibling) {
    if (r.name !== "RuleSet") continue;
    const block = r.getChild("Block");
    if (block === null) continue;
    const declarations: Declaration[] = [];
    for (let d = block.firstChild; d !== null; d = d.nextSibling) {
      if (d.name !== "Declaration") continue;
      const name = d.firstChild;
      const colon = name?.nextSibling;
      if (!name || colon?.name !== ":") continue;
      const valueFrom = colon.to;
      const end = d.nextSibling?.name === ";" ? d.nextSibling.to : d.to;
      declarations.push({ property: read(name).toLowerCase(), value: text.slice(valueFrom, d.to).trim(), from: d.from, to: end, valueFrom, valueTo: d.to });
    }
    const close = block.lastChild?.name === "}" ? block.lastChild.from : block.to;
    out.push({ selector: text.slice(r.from, block.from).trim(), from: r.from, to: r.to, close, declarations });
  }
  return out;
}

/** The value `selector` declares for `property` in its own top-level rule, if it declares one. */
export function declared(rules: Rule[], selector: string, property: string): Declaration | undefined {
  const rule = rules.findLast((r) => sameSelector(r.selector, selector));
  return rule?.declarations.findLast((d) => d.property === property);
}

/** The change that makes `selector` declare `property: value`: in place, in its rule, or in a new rule at the end. */
export function setDeclaration(text: string, selector: string, property: string, value: string): Change {
  const rules = rulesOf(text);
  const rule = rules.findLast((r) => sameSelector(r.selector, selector));
  const decl = rule?.declarations.findLast((d) => d.property === property);
  if (decl) return { from: decl.valueFrom, to: decl.valueTo, insert: ` ${value}` };
  if (rule) {
    const before = text.slice(rule.from, rule.close);
    const indent = /\n([ \t]+)\S[^\n]*$/.exec(before)?.[1] ?? "  ";
    const trimmed = before.trimEnd();
    const needsSemi = rule.declarations.length > 0 && !trimmed.endsWith(";") && !trimmed.endsWith("{");
    const at = rule.from + trimmed.length;
    return { from: at, to: rule.close, insert: `${needsSemi ? ";" : ""}\n${indent}${property}: ${value};\n` };
  }
  const lead = text === "" || text.endsWith("\n\n") ? "" : text.endsWith("\n") ? "\n" : "\n\n";
  return { from: text.length, to: text.length, insert: `${lead}${selector} {\n  ${property}: ${value};\n}\n` };
}

/** The change that removes `selector`'s own declaration of `property`, or none if it has none. */
export function removeDeclaration(text: string, selector: string, property: string): Change | null {
  const decl = declared(rulesOf(text), selector, property);
  if (!decl) return null;
  let from = decl.from;
  while (from > 0 && (text[from - 1] === " " || text[from - 1] === "\t")) from--;
  if (text[from - 1] === "\n") from--;
  return { from, to: decl.to, insert: "" };
}

/** Custom properties a selector declares: the tokens a stylesheet sets. */
export function tokensOf(rules: Rule[], selector: string): Declaration[] {
  return rules.filter((r) => sameSelector(r.selector, selector)).flatMap((r) => r.declarations.filter((d) => d.property.startsWith("--")));
}

/** The rule whose text contains `pos`, for following the source view's cursor. */
export function ruleAt(rules: Rule[], pos: number): Rule | undefined {
  return rules.find((r) => r.from <= pos && pos <= r.to);
}
