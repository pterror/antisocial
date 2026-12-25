/** The handles people are found by, which only their own page says. Asked once for each person drawn with theirs. */
import { createSignal, type Accessor } from "solid-js";
import type { Key } from "../../client/index.ts";
import { shared } from "../compose.tsx";

export const handleOf = shared((app) => {
  const asked = new Map<Key, Accessor<string>>();
  return (person: Key): string => {
    if (person === "") return "";
    let a = asked.get(person);
    if (a === undefined) {
      const [handle, set] = createSignal("");
      asked.set(person, (a = handle));
      void app.client.once("person", { person }).then((r) => { const h = r.ok ? r.rows[0]?.handle : null; if (typeof h === "string") set(`@${h}`); });
    }
    return a();
  };
});
