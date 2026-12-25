import { createMemo, createSignal, onCleanup } from "solid-js";
import { module } from "../compose.tsx";
import { createView } from "../live.ts";
import { typing, typingOptions } from "../modules/typing.tsx";
import { whoIn } from "../parts/names.ts";

const TYPING = "typing";

export default module({
  decode: typingOptions.decode,
  about: { label: "Typing", description: "Who is writing in the shown place right now; a composer beside it says when the viewer is.", places: "layout", fields: typingOptions.fields },
  lends: { typing: (_o, app) => (place, text) => { app.client.tell(place, TYPING, text.trim() === "" ? null : true); } },
  make: (o, app) => {
    const place = () => app.shown?.thing ?? null;
    // Being there is what lets them hear who writes, and be heard.
    createView(app.client, () => { const p = place(); return p === null ? null : { view: "here", args: { place: p } }; });
    const [passed, pass] = createSignal(0);
    onCleanup(app.client.onPassing((p) => { if (p === place()) pass((k) => k + 1); }));
    const writing = createMemo(() => {
      passed();
      const p = place();
      return p === null ? [] : [...new Set(app.client.passes(p, TYPING).filter((s) => s.person !== app.me && s.value === true).map((s) => s.person))];
    }, [], { equals: (a, b) => a.join() === b.join() });
    return typing(o, { writing, nameOf: (id) => whoIn(app)(id).name });
  },
});
