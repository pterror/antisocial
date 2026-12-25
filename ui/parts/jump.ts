/** Brings an item into view where it's drawn, else goes to it. */
import type { Key } from "../../client/index.ts";
import type { App } from "../compose.tsx";

export const jumpTo = (app: App) => (id: Key): void => { if (!app.reveal(id)) app.go(app.links.focus(id)); };
