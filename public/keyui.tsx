/**
 * Where the keybind UI is mounted: the palette and the cheatsheet once per page, and the settings
 * panel on its own page. Each is interact's unstyled module in an element this file gives it.
 */
import { cheatsheet, rebindKeys, settings } from "@pterror/interact-keybinds";
import { useEffect, useRef } from "preact/hooks";
import type { Commands } from "./commands.ts";
import { listenKeys, overrides, pauseWhile, SYNTAX } from "./keys.ts";
import { palette } from "./palette.ts";

export const keyCommands = [
  { id: "palette.open", label: "Command palette", category: "General", keys: ["$mod+k"], typing: true },
  { id: "cheatsheet.open", label: "Keyboard shortcuts", category: "General", keys: ["?"] },
] as const;

/** The listener, the palette and the cheatsheet, for as long as the page is up. */
export function KeyOverlays(props: { commands: Commands }) {
  const paletteHost = useRef<HTMLDivElement>(null);
  const sheetHost = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const p = paletteHost.current;
    const c = sheetHost.current;
    if (!p || !c) return;
    const { commands } = props;
    const pal = palette(p, commands);
    const sheet = cheatsheet({ element: c, schema: commands.schema, overrides, applies: commands.applies });
    const stops = [
      listenKeys(commands),
      pal.stop,
      sheet.stop,
      commands.provide("palette.open", { run: () => { pal.open.set(true); } }),
      commands.provide("cheatsheet.open", { run: () => { sheet.open.set(true); } }),
    ];
    return () => {
      for (const s of stops) s();
    };
  }, [props.commands]);
  return (
    <>
      <div ref={paletteHost} />
      <div ref={sheetHost} class="cheatsheet" aria-label="Keyboard shortcuts" />
    </>
  );
}


/** The settings panel: rebinding, conflicts asked about before taking a key, reset, all kept per viewer. */
export function KeySettings(props: { commands: Commands }) {
  const host = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const stop = settings({ element: el, schema: props.commands.schema, overrides, inputs: [rebindKeys({ syntax: SYNTAX })] });
    // `data-keybinds=prompt` is the settings panel's documented mark for a binding being recorded.
    const unpause = pauseWhile(() => el.querySelector('[data-keybinds="prompt"]') !== null);
    return () => {
      unpause();
      stop();
    };
  }, [props.commands]);
  return (
    <main class="settings-page">
      <header>
        <h1>Keyboard shortcuts</h1>
        <p class="settings-intro">Click a shortcut to record a new one. Taking a key another command has asks first. Changes stay in this browser.</p>
      </header>
      <section class="keybind-settings" ref={host} aria-label="Shortcuts" />
    </main>
  );
}
