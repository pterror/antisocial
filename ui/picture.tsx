/**
 * Changing a picture where it's drawn: somebody's avatar or banner, a space's icon. A file chosen is
 * cropped to the picture's shape first where that's asked for, then sent, its progress, and its
 * failure with a way to try again, said over the picture.
 */
import { createSignal, Show, type JSX } from "solid-js";
import type { Answered } from "../public/failure.tsx";
import { Crop } from "../public/space/picture.tsx";

type State = { at: "idle" } | { at: "cropping"; file: File } | { at: "uploading"; sent: number; total: number } | { at: "failed"; reason: string; retry: (() => void) | null };

export interface PictureProps {
  /** What the control does: "Change avatar". */
  label: string;
  /** The picture's name to stylesheets. */
  prop: string;
  /** Width over height that it's cropped to; null sends the file as chosen. */
  aspect: number | null;
  round?: boolean;
  save: (picture: Blob, progress: (sent: number, total: number) => void) => Promise<Answered>;
  /** Null where there's none to take away. */
  remove: (() => Promise<Answered>) | null;
  icon: (meaning: string, label?: string) => JSX.Element;
  /** The picture itself. */
  children: JSX.Element;
}

export function PictureChooser(props: PictureProps) {
  const [state, setState] = createSignal<State>({ at: "idle" });
  const at = <K extends State["at"]>(k: K) => (): Extract<State, { at: K }> | null => {
    const s = state();
    return s.at === k ? (s as Extract<State, { at: K }>) : null;
  };
  const uploading = at("uploading");
  const failed = at("failed");
  const cropping = at("cropping");
  const what = () => props.label.replace(/^(Change|Add) /i, "");
  let input: HTMLInputElement | undefined;
  const after = (out: Answered, retry: () => void) => { setState(out.ok ? { at: "idle" } : { at: "failed", reason: out.reason, retry }); };
  const send = async (file: Blob) => {
    const progress = (sent: number, total: number) => { setState({ at: "uploading", sent, total }); };
    progress(0, file.size);
    after(await props.save(file, progress), () => void send(file));
  };
  const remove = async () => { after(await (props.remove?.() ?? Promise.resolve({ ok: true as const })), () => void remove()); };
  const chosen = (file: File | undefined) => {
    // So the same file can be chosen again.
    if (input) input.value = "";
    if (file === undefined) return;
    if (!file.type.startsWith("image/")) setState({ at: "failed", reason: "That isn't a picture. Choose a PNG, JPEG, GIF, WebP or SVG.", retry: null });
    else if (props.aspect === null) void send(file);
    else setState({ at: "cropping", file });
  };
  return (
    <div class="picture-chooser" data-prop={props.prop} data-state={state().at}>
      {props.children}
      <span class="picture-tools">
        <label class="picture-choose" title={props.label}>
          {props.icon("camera", props.label)}
          <input ref={input} type="file" class="picture-input" accept="image/*" disabled={uploading() !== null} onChange={(e) => { chosen(e.currentTarget.files?.[0]); }} />
        </label>
        <Show when={props.remove !== null && uploading() === null}>
          <button type="button" class="picture-remove" title="Remove" onClick={() => void remove()}>
            {props.icon("close", `Remove ${what()}`)}
          </button>
        </Show>
      </span>
      <Show when={uploading()}>{(s) => <progress class="picture-progress" max={s().total || 1} value={s().sent} aria-label={`Uploading ${what()}`} />}</Show>
      <Show when={failed()}>
        {(s) => (
          <p class="picture-failed problem" role="alert" data-failed="">
            {s().reason}{" "}
            <Show when={s().retry}>
              {(retry) => (
                <button type="button" class="picture-retry" onClick={() => { retry()(); }}>
                  Try again
                </button>
              )}
            </Show>
          </p>
        )}
      </Show>
      <Show when={props.aspect === null ? null : cropping()} keyed>
        {(c) => (
          <Crop
            file={c.file}
            aspect={props.aspect ?? 1}
            round={props.round === true}
            icon={props.icon}
            done={(picture) => { if (picture === null) setState({ at: "idle" }); else void send(picture); }}
            failed={(reason) => { setState({ at: "failed", reason, retry: null }); }}
          />
        )}
      </Show>
    </div>
  );
}
