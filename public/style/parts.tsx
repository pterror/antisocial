/**
 * Which modules a space has, for this viewer: each one on or off, and any other module added with
 * its defaults. Changes are the viewer's own patch over the space's composition, applied at once; the
 * space's owner can also make the result the space's composition for everyone.
 */
import type { JSX } from "preact";
import type { Composition, Patch } from "../../src/composition.ts";

export interface PartsProps {
  /** Every module the app offers, by name. */
  names: readonly string[];
  /** The space's composition before the viewer's patch. */
  base: Composition;
  /** What the viewer sees now: `base` with `patch` over it. */
  composition: Composition;
  patch: Patch | null;
  canShare: boolean;
  onPatch: (p: Patch | null) => void;
  onShare: (c: Composition) => void;
  onClose: () => void;
  /** Draws an icon by meaning; with a label it stands alone. */
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function Parts(props: PartsProps) {
  const present = new Set(props.composition.modules.map((m) => m.module));
  const inBase = (id: string) => props.base.modules.some((m) => m.module === id);
  const patch = props.patch ?? { remove: [], add: [] };
  const toggle = (id: string, on: boolean) => {
    const next: Patch = on
      ? { remove: patch.remove.filter((r) => r !== id), add: inBase(id) ? patch.add : [...patch.add, { module: id, options: {} }] }
      : { remove: inBase(id) ? [...new Set([...patch.remove, id])] : patch.remove, add: patch.add.filter((a) => a.module !== id) };
    props.onPatch(next.remove.length === 0 && next.add.length === 0 ? null : next);
  };
  const order = [...props.base.modules.map((m) => m.module), ...props.names.filter((id) => !inBase(id))];
  return (
    <aside class="tool-panel parts" aria-label="Parts of this space">
      <header class="tool-panel-head">
        <h2>Parts</h2>
        <button type="button" class="close" onClick={props.onClose}>
          {props.icon("close", "Close parts")}
        </button>
      </header>
      <ul class="parts-list">
        {[...new Set(order)].map((id) => (
          <li key={id} class="parts-item" data-state={present.has(id) ? "on" : "off"} data-origin={inBase(id) ? "space" : "added"}>
            <label>
              <input type="checkbox" data-module-toggle={id} checked={present.has(id)} onChange={(e) => { toggle(id, e.currentTarget.checked); }} />
              <span class="parts-name">{id}</span>
            </label>
          </li>
        ))}
      </ul>
      <footer class="tool-panel-foot">
        <button type="button" disabled={props.patch === null} onClick={() => { props.onPatch(null); }}>
          Back to this space's own
        </button>
        {props.canShare && (
          <button type="button" data-share disabled={props.patch === null} onClick={() => { props.onShare(props.composition); props.onPatch(null); }}>
            Use for everyone
          </button>
        )}
      </footer>
    </aside>
  );
}
