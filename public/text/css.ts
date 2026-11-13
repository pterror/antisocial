/**
 * CSS for interact's editor: the `@lezer/css` grammar and a Look that marks its nodes with classes,
 * so the source view is highlighted by stylesheet hooks like everything else.
 */
import type { Look } from "@pterror/interact-editor/look";
import { parser } from "@lezer/css";

export const cssGrammar = parser;

const mark = (cls: string) => ({ class: cls });

export const cssLook: Look = {
  PropertyName: mark("css-property"),
  VariableName: mark("css-variable"),
  ClassName: mark("css-selector"),
  TagName: mark("css-selector"),
  IdName: mark("css-selector"),
  PseudoClassName: mark("css-selector"),
  NumberLiteral: mark("css-number"),
  ColorLiteral: mark("css-color"),
  StringLiteral: mark("css-string"),
  ValueName: mark("css-value"),
  Callee: mark("css-function"),
  Comment: mark("css-comment"),
  AtKeyword: mark("css-at"),
  Important: mark("css-important"),
};
