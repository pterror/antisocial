/** How Jotter's pages are put together: the notebook's pages beside the one written on, and what's linked with it. */
import type { Composition } from "../../../src/composition.ts";
import { m, r } from "../../arrange.ts";

export const NOTES: Composition = {
  preset: "notes",
  layout: r("space", "row", [
    r("nav", "column", [m("note-search"), m("tree", { kinds: ["page", "journal", "database"] })], { size: 260, landmark: "navigation", label: "Sidebar" }),
    r("main", "column", [r("bar", "row", [m("page-actions")]), r("items", "column", [m("document", { handles: true }), m("slash-commands"), m("page-links"), m("table"), m("graph")])], { landmark: "main" }),
    r("aside", "column", [m("links")], { size: 300, toggle: "jotter.side" }),
  ]),
  item: r("item", "column", []),
};
