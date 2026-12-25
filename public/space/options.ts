/**
 * Reading a module's options out of stored JSON. A module's decoder uses these; a missing option takes
 * the fallback the module gives, and one of the wrong shape throws `Bad`, which the app reports as a
 * problem with that entry.
 */
import type { Json } from "../../client/protocol.ts";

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

/**
 * One option described: what kind of value it takes, for an editor to offer the right control, and
 * how it's read, with the same rules as `get`. A module's options are a record of these; `options`
 * makes both its decoder and its description from that one record, so they can't disagree.
 */
export type Field<T> =
  | { kind: "text"; fallback: string | null; read: (o: Obj, k: string) => T }
  | { kind: "bool"; fallback: boolean; read: (o: Obj, k: string) => T }
  | { kind: "int"; fallback: number | null; read: (o: Obj, k: string) => T }
  | { kind: "choice"; choices: readonly string[]; fallback: string; read: (o: Obj, k: string) => T }
  | { kind: "choices"; choices: readonly string[]; fallback: readonly string[]; read: (o: Obj, k: string) => T }
  | { kind: "texts"; fallback: readonly string[]; read: (o: Obj, k: string) => T }
  | { kind: "values"; fallback: readonly (string | number)[]; read: (o: Obj, k: string) => T }
  | { kind: "json"; fallback: Json; read: (o: Obj, k: string) => T };

export type Fields = Readonly<Record<string, Field<unknown>>>;

type Out<F extends Fields> = { [K in keyof F]: F[K] extends Field<infer T> ? T : never };

export const opt = {
  text: (fallback: string): Field<string> => ({ kind: "text", fallback, read: (o, k) => get.str(o, k, fallback) }),
  textOrNone: (): Field<string | null> => ({ kind: "text", fallback: null, read: (o, k) => get.strOrNull(o, k) }),
  bool: (fallback: boolean): Field<boolean> => ({ kind: "bool", fallback, read: (o, k) => get.bool(o, k, fallback) }),
  int: (fallback: number): Field<number> => ({ kind: "int", fallback, read: (o, k) => get.int(o, k, fallback) }),
  intOrNone: (): Field<number | null> => ({ kind: "int", fallback: null, read: (o, k) => get.intOrNull(o, k) }),
  choice: <T extends string>(choices: readonly T[], fallback: T): Field<T> => ({ kind: "choice", choices, fallback, read: (o, k) => get.oneOf(o, k, choices, fallback) }),
  choices: <T extends string>(choices: readonly T[], fallback: T[]): Field<T[]> => ({ kind: "choices", choices, fallback, read: (o, k) => get.someOf(o, k, choices, fallback) }),
  texts: (fallback: string[]): Field<string[]> => ({ kind: "texts", fallback, read: (o, k) => get.strs(o, k, fallback) }),
  values: (fallback: (string | number)[]): Field<(string | number)[]> => ({ kind: "values", fallback, read: (o, k) => get.values(o, k, fallback) }),
  /** Anything else, edited as JSON text, read by `read`. */
  /** Absent, the fallback is read, as every other field's is. */
  json: <T,>(fallback: Json, read: (v: Json | undefined) => T): Field<T> => ({ kind: "json", fallback, read: (o, k) => read(o[k] ?? fallback) }),
};

export interface Options<F extends Fields> {
  fields: F;
  decode: (o: Obj) => Out<F>;
}

export function options<F extends Fields>(fields: F): Options<F> {
  return {
    fields,
    decode: (o) => {
      const out: Record<string, unknown> = {};
      for (const [k, f] of Object.entries(fields)) out[k] = f.read(o, k);
      return out as Out<F>;
    },
  };
}

/** What a module is to somebody arranging a page: what it's called, where it goes, and its options. */
export interface Described {
  label: string;
  description: string;
  /** Where its part goes: the space's layout, the inside of each item, or either. */
  places: "layout" | "item" | "either";
  fields: Fields;
}
