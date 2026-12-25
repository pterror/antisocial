/** The viewer's own settings, each about everything or about one thing, kept by the world and so the same on every screen of theirs. */
import { createMemo } from "solid-js";
import { WORLD, type Client, type Json, type Key } from "../client/index.ts";
import type { MotionSetting } from "../public/motion/motion.ts";
import { answered, type Setting } from "./compose.tsx";
import { createView } from "./live.ts";

export interface Settings {
  ready: () => boolean;
  of: (key: string, about?: Key) => Setting;
  /** Those about everything that are text. */
  flags: () => Readonly<Record<string, string>>;
  theme: () => string;
  icons: () => readonly string[] | null;
  motion: () => MotionSetting;
  /** The hosts of the sites where they turned the owners' styles off. */
  plain: () => readonly string[];
}

interface Kept {
  about: Key;
  key: string;
  value: Json;
}

const texts = (v: Json | undefined): string[] | null => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : null);

export function createSettings(client: Client): Settings {
  const view = createView<Kept>(client, () => ({ view: "mine", args: { of: "setting" } }));
  const all = createMemo(() => new Map(view.rows().map((r) => [`${r.about} ${r.key}`, r])));
  const of = (key: string, about: Key = WORLD): Setting => ({
    get: () => all().get(`${about} ${key}`)?.value,
    set: (value) => answered(client.act("set_mine", { key, value, about })),
  });
  return {
    // A visitor has none.
    ready: () => view.ready() || view.refused() !== null,
    of,
    flags: createMemo(() => Object.fromEntries(view.rows().flatMap((r) => (r.about === WORLD && typeof r.value === "string" && r.key !== "theme" ? [[r.key, r.value]] : [])))),
    theme: () => { const v = of("theme").get(); return typeof v === "string" ? v : ""; },
    icons: () => texts(of("icons").get()),
    motion: () => { const v = of("motion").get(); return v === "reduced" || v === "full" ? v : "system"; },
    plain: () => texts(of("plain").get()) ?? [],
  };
}
