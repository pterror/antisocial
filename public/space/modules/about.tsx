/** A side card about the space. */
import { Show } from "solid-js";
import { messages, type Thing } from "../../things.ts";

export interface AboutNeeds {
  space: () => Thing;
}

export function about(_o: unknown, n: AboutNeeds) {
  return { draw: () => <About n={n} /> };
}

function About(props: { n: AboutNeeds }) {
  const t = () => props.n.space();
  const topic = () => {
    const typed = t().typed;
    return typed?.kind === "place" && typed.topic !== "" ? typed.topic : null;
  };
  return (
    <aside class="about" aria-label="About">
      <h2>About this community</h2>
      <Show when={topic()}>{(topic) => <p>{topic()}</p>}</Show>
      <p class="about-count">{messages(t()).length} posts</p>
    </aside>
  );
}
