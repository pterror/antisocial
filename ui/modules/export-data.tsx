/** Asking for an archive of what the viewer made, a page of their settings: gathered as they watch, and handed over as a zip to save. */
import { createSignal, Match, onCleanup, Show, Switch, type JSX } from "solid-js";
import { opt, options } from "../../public/space/options.ts";
import { gather, type ExportSource } from "../export.ts";

export const exportDataOptions = options({
  /** What the page is called where the settings list it. */
  label: opt.text("Your data"),
  title: opt.text("Download your data"),
  note: opt.text("Get a copy of what you've made here: your profiles, posts, messages, reactions, follows and settings, with the files you attached, as JSON and the files themselves in a zip."),
  button: opt.text("Request data"),
});

export type ExportDataOptions = ReturnType<typeof exportDataOptions.decode>;

export interface ExportDataNeeds {
  source: ExportSource;
  icon: (meaning: string, label?: string) => JSX.Element;
}

type State = { at: "idle" } | { at: "gathering"; looked: number } | { at: "ready"; url: string; file: string; size: number; things: number; attached: number } | { at: "failed"; reason: string };

const size = (n: number) => (n < 1024 ? `${String(n)} bytes` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

export function ExportPanel(props: { o: ExportDataOptions; n: ExportDataNeeds }) {
  const { o, n } = props;
  const [state, setState] = createSignal<State>({ at: "idle" });
  let live = true;
  const release = () => {
    const s = state();
    if (s.at === "ready") URL.revokeObjectURL(s.url);
  };
  onCleanup(() => { live = false; release(); });
  const at = <K extends State["at"]>(k: K) => (): Extract<State, { at: K }> | null => {
    const s = state();
    return s.at === k ? (s as Extract<State, { at: K }>) : null;
  };
  const gathering = at("gathering");
  const ready = at("ready");
  const failed = at("failed");
  const request = async () => {
    release();
    setState({ at: "gathering", looked: 0 });
    try {
      const { bytes, things, attached } = await gather(n.source, (looked) => { if (live) setState({ at: "gathering", looked }); });
      if (!live) return;
      const day = new Date().toISOString().slice(0, 10);
      const slug = n.source.me().name.normalize("NFKD").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "data";
      setState({ at: "ready", url: URL.createObjectURL(new Blob([bytes], { type: "application/zip" })), file: `${slug}-${day}.zip`, size: bytes.length, things, attached });
    } catch (e) {
      if (live) setState({ at: "failed", reason: e instanceof Error ? e.message : String(e) });
    }
  };
  return (
    <section class="export-data" data-state={state().at}>
      <Show when={o.title !== ""}>
        <h2 class="export-data-title">{o.title}</h2>
      </Show>
      <p class="export-data-note">{o.note}</p>
      <Switch>
        <Match when={gathering()}>
          {(s) => (
            <p class="export-data-progress" role="status">
              Gathering… looked at {String(s().looked)} things
            </p>
          )}
        </Match>
        <Match when={ready()}>
          {(s) => (
            <div class="export-data-ready" role="status">
              <p>
                Your data is ready: {String(s().things)} things and {String(s().attached)} files.
              </p>
              <a class="export-data-download" href={s().url} download={s().file}>
                {n.icon("download")} {s().file} <span class="export-data-size">({size(s().size)})</span>
              </a>
            </div>
          )}
        </Match>
        <Match when={failed()}>{(s) => <p class="problem">{s().reason}</p>}</Match>
      </Switch>
      <button type="button" class="primary export-data-request" disabled={state().at === "gathering"} onClick={() => void request()}>
        {state().at === "ready" ? "Request again" : o.button}
      </button>
    </section>
  );
}
