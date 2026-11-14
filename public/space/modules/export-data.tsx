/**
 * Asking for an archive of what the viewer made (`src/export.ts`), gathered through the same API
 * every program reads, as the viewer, and handed over as a zip to save. Drawn where a site keeps it:
 * a section of the viewer's settings (the wiring offers it there) or the node's account page.
 */
import { createSignal, Match, onCleanup, Show, Switch, type JSX } from "solid-js";
import { EXPORT_PLACES, gather, zip, type ExportApi } from "../../../src/export.ts";
import { opt, options, type Obj } from "../options.ts";

export const exportDataOptions = options({
  /** What the section is called where settings list it. */
  label: opt.text("Your data"),
  title: opt.text("Download your data"),
  note: opt.text("Get a copy of what you've made here: your profiles, posts, messages, reactions, follows and settings, with the files you attached, as JSON and the files themselves in a zip."),
  button: opt.text("Request data"),
  /** Most things looked at before the archive says it stopped. */
  most: opt.int(20000),
});

export type ExportDataOptions = ReturnType<typeof exportDataOptions.decode>;
export const decodeExportData = (o: Obj): ExportDataOptions => exportDataOptions.decode(o);

export interface ExportDataNeeds {
  api: ExportApi;
  /** The being whose archive it is, and what it's called. */
  me: () => { id: string; name: string };
  icon: (meaning: string, label?: string) => JSX.Element;
}

type State = { at: "idle" } | { at: "gathering"; looked: number } | { at: "ready"; url: string; file: string; size: number; things: number; attached: number; stopped: boolean } | { at: "failed"; reason: string };

const size = (n: number) => (n < 1024 ? `${String(n)} bytes` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

export function ExportPanel(props: { o: ExportDataOptions; n: ExportDataNeeds }) {
  const { o, n } = props;
  const [state, setState] = createSignal<State>({ at: "idle" });
  let asked = 0;
  const release = () => {
    const s = state();
    if (s.at === "ready") URL.revokeObjectURL(s.url);
  };
  onCleanup(release);
  const at = <K extends State["at"]>(k: K) => (): Extract<State, { at: K }> | null => {
    const s = state();
    return s.at === k ? (s as Extract<State, { at: K }>) : null;
  };
  const gathering = at("gathering");
  const ready = at("ready");
  const failed = at("failed");
  const request = async () => {
    const mine = ++asked;
    release();
    setState({ at: "gathering", looked: 0 });
    try {
      const me = n.me();
      const archive = await gather(n.api, me.id, { places: EXPORT_PLACES, most: o.most, progress: (looked) => { if (mine === asked) setState({ at: "gathering", looked }); } });
      if (mine !== asked) return;
      const bytes = zip(archive.files);
      const day = new Date().toISOString().slice(0, 10);
      const slug = me.name.normalize("NFKD").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "data";
      setState({ at: "ready", url: URL.createObjectURL(new Blob([bytes], { type: "application/zip" })), file: `${slug}-${day}.zip`, size: bytes.length, things: archive.things, attached: archive.attached, stopped: archive.stopped });
    } catch (e) {
      if (mine === asked) setState({ at: "failed", reason: e instanceof Error ? e.message : String(e) });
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
                {s().stopped ? " It stopped before it had looked at everything; ask again for the rest." : ""}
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

/** In the layout it draws nothing: the settings it's offered in draw its panel (`ExportPanel`). */
export function exportData() {
  return { draw: () => null };
}
