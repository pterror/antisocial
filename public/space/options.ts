/**
 * Reading a module's options out of stored JSON. A module's decoder uses these; a missing option takes
 * the fallback the module gives, and one of the wrong shape throws `Bad`, which the app reports as a
 * problem with that entry.
 */
import type { Json } from "../../src/actions.ts";

export type Obj = Record<string, Json>;

export class Bad extends Error {}

export const get = {
  str(o: Obj, k: string, fallback: string): string {
    const v = o[k];
    if (v === undefined) return fallback;
    if (typeof v !== "string") throw new Bad(`${k} must be a string`);
    return v;
  },
  strOrNull(o: Obj, k: string): string | null {
    const v = o[k];
    if (v === undefined || v === null) return null;
    if (typeof v !== "string") throw new Bad(`${k} must be a string`);
    return v;
  },
  bool(o: Obj, k: string, fallback: boolean): boolean {
    const v = o[k];
    if (v === undefined) return fallback;
    if (typeof v !== "boolean") throw new Bad(`${k} must be true or false`);
    return v;
  },
  int(o: Obj, k: string, fallback: number): number {
    const v = o[k];
    if (v === undefined) return fallback;
    if (typeof v !== "number" || !Number.isInteger(v) || v < 0) throw new Bad(`${k} must be a whole number`);
    return v;
  },
  intOrNull(o: Obj, k: string): number | null {
    const v = o[k];
    return v === undefined || v === null ? null : get.int(o, k, 0);
  },
  strs(o: Obj, k: string, fallback: string[]): string[] {
    const v = o[k];
    if (v === undefined) return fallback;
    if (!Array.isArray(v) || !v.every((x): x is string => typeof x === "string")) throw new Bad(`${k} must be a list of strings`);
    return v;
  },
  values(o: Obj, k: string, fallback: (string | number)[]): (string | number)[] {
    const v = o[k];
    if (v === undefined) return fallback;
    if (!Array.isArray(v) || !v.every((x): x is string | number => typeof x === "string" || typeof x === "number")) throw new Bad(`${k} must be a list of strings or numbers`);
    return v;
  },
  oneOf<T extends string>(o: Obj, k: string, choices: readonly T[], fallback: T): T {
    const v = o[k];
    if (v === undefined) return fallback;
    const found = choices.find((c) => c === v);
    if (found === undefined) throw new Bad(`${k} must be one of ${choices.join(", ")}`);
    return found;
  },
  someOf<T extends string>(o: Obj, k: string, choices: readonly T[], fallback: T[]): T[] {
    const list = get.strs(o, k, fallback);
    const bad = list.find((c) => !(choices as readonly string[]).includes(c));
    if (bad !== undefined) throw new Bad(`${bad} isn't one of ${choices.join(", ")}`);
    return list.filter((c): c is T => (choices as readonly string[]).includes(c));
  },
};
