/**
 * Adapters sit at the edge. Each turns an external source into the same generic actions as
 * everything else, plus a list of what didn't make it across. Nothing of an external format reaches
 * the core or the views: only `Action`s and typed losses come out.
 */
import { perform, type Action } from "../actions.ts";
import type { Device } from "../device.ts";

/** One step: an action that may refer to things earlier steps made, by their `ref`. */
export interface Step {
  ref: string;
  action: (made: (ref: string) => string) => Action;
}

/**
 * Something that didn't make it across.
 * - `dropped`: not represented at all.
 * - `import-only`: represented, but nothing can turn it back into the source's form.
 */
export interface Loss {
  source: string;
  field: string;
  kind: "dropped" | "import-only";
  why: string;
}

export interface Translation {
  steps: Step[];
  losses: Loss[];
}

export interface Adapter<Source> {
  readonly name: string;
  /** Pure: reads only `source`, and puts what it makes into `into`. */
  translate(source: Source, into: string): Translation;
}

export type Applied = { ok: true; made: Map<string, string> } | { ok: false; at: string; reason: string; made: Map<string, string> };

class UnknownRef extends Error {}

/** Perform a translation's steps in order as `as`. Stops at the first refusal and says where. */
export async function apply(device: Device, as: string, t: Translation): Promise<Applied> {
  const made = new Map<string, string>();
  const lookup = (ref: string): string => {
    const id = made.get(ref);
    if (id === undefined) throw new UnknownRef(`refers to ${ref} before it was made`);
    return id;
  };
  for (const step of t.steps) {
    let action: Action;
    try {
      action = step.action(lookup);
    } catch (e) {
      if (e instanceof UnknownRef) return { ok: false, at: step.ref, reason: e.message, made };
      throw e;
    }
    const out = await perform(device, as, action);
    if (!out.ok) return { ok: false, at: step.ref, reason: out.reason, made };
    if (out.made !== undefined) made.set(step.ref, out.made);
  }
  return { ok: true, made };
}
