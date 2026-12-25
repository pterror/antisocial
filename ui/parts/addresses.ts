/** Where things of any kind are shown, on whichever site shows them. */
import { createEffect, createSignal, type Accessor } from "solid-js";
import type { Key, Row } from "../../client/index.ts";
import type { App } from "../compose.tsx";
import { chainOf } from "./chain.ts";
import { addressOf } from "./sites.ts";

/** Read as it's drawn: undefined until what the thing is in is known. */
export function addresses(app: App): (row: Row) => string | null | undefined {
  const known = new Map<Key, Accessor<string | null | undefined>>();
  return (row) => {
    const id = row.thing;
    let at = known.get(id);
    if (at === undefined) {
      const [url, setUrl] = createSignal<string | null>();
      known.set(id, (at = url));
      createEffect(() => { void chainOf(app.client, id).then((chain) => { setUrl(addressOf(chain)); }); });
    }
    return at();
  };
}
