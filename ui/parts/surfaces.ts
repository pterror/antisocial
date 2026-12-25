/** Opening one of the surfaces over the space, by what it shows. */
import type { From } from "../../public/space/surface.tsx";
import type { App, Opened } from "../compose.tsx";

export const opener = (app: App, what: string) => (id: string, from: From | null = null): void => { app.open.set({ what, id, from }); };
export const openFor = (app: App, what: string): Opened | null => {
  const o = app.open.get();
  return o?.what === what ? o : null;
};
