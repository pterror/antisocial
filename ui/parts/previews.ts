/** What pages that are linked to say of themselves, asked of the server once for each address. */
import { createSignal, type Accessor } from "solid-js";
import { NOBODY } from "../../client/index.ts";
import type { App } from "../compose.tsx";
import type { Preview } from "../modules/link-preview.tsx";

const asked = new Map<string, Accessor<Preview | null>>();
const text = (v: unknown): string => (typeof v === "string" ? v : "");

/** How long before one that couldn't be asked for is asked for again, in ms. */
const AGAIN = 30_000;

/** Only somebody who's signed in may have pages fetched, so for a visitor there are none. */
export const previewOf = (app: App) => (url: string): Preview | null => {
  if (app.me === NOBODY) return null;
  let a = asked.get(url);
  if (a === undefined) {
    const [preview, set] = createSignal<Preview | null>(null);
    asked.set(url, (a = preview));
    const query = `?url=${encodeURIComponent(url)}`;
    const ask = () => {
      fetch(`/preview${query}`).then(async (r) => {
        if (r.status === 422 || r.status === 400) return;
        if (!r.ok) throw new Error(`the server answered ${String(r.status)}`);
        const p = (await r.json()) as Readonly<Record<string, unknown>>;
        const said = { site: text(p.site), title: text(p.title), description: text(p.description), picture: p.picture === true ? `/preview/picture${query}` : null };
        if (said.title !== "" || said.description !== "") set(said);
        // Without a connection, or with too many asked for at once.
      }).catch(() => { setTimeout(ask, AGAIN); });
    };
    ask();
  }
  return a();
};
