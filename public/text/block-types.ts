/**
 * How a writer whose lines are typed blocks (the document) turns one: an editor that has them
 * provides `turnBlock`; what offers a type (the "/" menu) asks it, and where no editor provides it
 * writes the type's markdown instead.
 */
import { Facet } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

/** Turns the block holding `from` into `type`, taking the text from `from` to `to` out with it; answers whether it did. */
export type TurnBlock = (view: EditorView, from: number, to: number, type: string) => boolean;

export const turnBlock = Facet.define<TurnBlock>();
