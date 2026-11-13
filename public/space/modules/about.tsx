/** A side card about the space. */
import { messages, type Thing } from "../../things.ts";

export interface AboutNeeds {
  space: () => Thing;
}

export function about(_o: unknown, n: AboutNeeds) {
  return { space: [{ region: "aside" as const, draw: () => <About n={n} /> }] };
}

function About(props: { n: AboutNeeds }) {
  const t = props.n.space();
  return (
    <aside class="about" aria-label="About">
      <h2>About this community</h2>
      {t.typed?.kind === "place" && t.typed.topic !== "" && <p>{t.typed.topic}</p>}
      <p class="about-count">{messages(t).length} posts</p>
    </aside>
  );
}
