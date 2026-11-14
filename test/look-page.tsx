/**
 * A page for driving the look editor in a browser by itself: a space drawn in the real frame with
 * the real stylesheets, markup with the hooks the modules use, and the editor opened on it through
 * its entry point. What it publishes is kept on `window.published` (or `window.refuse` answered instead), and clicks that reach the page
 * are counted on `window.clicks`.
 */
import { createSignal, For, Show } from "solid-js";
import { render } from "solid-js/web";
import { Frame, loadSpaceSheet } from "../public/space/frame.tsx";
import { LookEditor } from "../public/style/index.ts";

declare global {
  interface Window {
    published: string[];
    /** Clicks that reached the page. */
    clicks: number;
    /** When set, what publishing answers instead of publishing. */
    refuse: { ok: false; reason: string } | null;
  }
}
window.published = [];
window.clicks = 0;
window.refuse = null;

const items = [
  { id: "m1", name: "wren", text: "The light at the end of the pier is on again." },
  { id: "m2", name: "tomek", text: "Saw it from the ferry. Lovely." },
  { id: "m3", name: "dae", text: "Who keeps it running?" },
];

function Space() {
  return (
    <div class="space" data-composition="timeline">
      <main class="space-main">
        <header class="space-header">
          <div class="title">
            <h1 class="title-name">The pier</h1>
            <p class="title-topic">Lights and ferries</p>
          </div>
        </header>
        <div class="space-items">
          <ol class="items" role="feed">
            <For each={items}>
              {(i) => (
              <li>
                <article class="item" data-id={i.id}>
                  <header class="item-head">
                    <span class="byline">
                      <a class="byline-name" href="#">
                        {i.name}
                      </a>
                      <time class="byline-time">2h</time>
                    </span>
                  </header>
                  <div class="item-body">
                    <div class="text">
                      <p>{i.text}</p>
                    </div>
                  </div>
                  <footer class="item-foot">
                    <span class="reactions">
                      <button type="button" class="reaction" data-prop="like" aria-pressed="false" onClick={() => { window.clicks++; }}>
                        <span class="reaction-count">3</span>
                      </button>
                    </span>
                  </footer>
                </article>
              </li>
              )}
            </For>
          </ol>
        </div>
        <form class="composer" onSubmit={(e) => { e.preventDefault(); }}>
          <div class="composer-bar">
            <button type="submit" class="composer-submit">
              Post
            </button>
          </div>
        </form>
      </main>
    </div>
  );
}

function Page() {
  const [root, setRoot] = createSignal<ShadowRoot | null>(null);
  const [published, setPublished] = createSignal(localStorage.getItem("test-published") ?? "");
  const [preview, setPreview] = createSignal<string | null>(null);
  const [open, setOpen] = createSignal(true);
  return (
    <div class="hosted" data-editing={open() ? "look" : undefined}>
      <div class="hosted-body">
        <Frame styles={[preview() ?? published()]} plain={false} onRoot={setRoot}>
          <Space />
        </Frame>
        <Show when={open() ? root() : null}>
          {(r) => (
            <LookEditor
              sheet="owner"
              published={published()}
              draftKey="test-space"
              root={r()}
              preview={setPreview}
              publish={(css) => {
                if (window.refuse !== null) return Promise.resolve(window.refuse);
                window.published.push(css);
                localStorage.setItem("test-published", css);
                setPublished(css);
                return Promise.resolve({ ok: true as const });
              }}
              commands={{ provide: () => () => undefined, keysOf: () => undefined }}
              title="The pier's look"
              onClose={() => { setOpen(false); }}
            />
          )}
        </Show>
      </div>
    </div>
  );
}

await loadSpaceSheet();
const app = document.getElementById("app");
if (app) render(() => <Page />, app);
