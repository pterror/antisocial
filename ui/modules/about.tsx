/** A side card about the space. */
import { Show } from "solid-js";

export interface AboutNeeds {
  /** What it's for, empty where nobody said. */
  about: () => string;
  /** How many posts are known of, and whether that's all there are. */
  posts: () => { known: number; all: boolean };
}

export function about(n: AboutNeeds) {
  return {
    draw: () => (
      <aside class="about" aria-label="About">
        <h2>About this community</h2>
        <Show when={n.about()}>{(text) => <p>{text()}</p>}</Show>
        <p class="about-count">{n.posts().known}{n.posts().all ? "" : "+"} posts</p>
      </aside>
    ),
  };
}
