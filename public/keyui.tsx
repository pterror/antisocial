/**
 * Where the keybind UI is mounted: the palette and the cheatsheet once per page, and the settings
 * panel on its own page. Each is interact's unstyled module in an element this file gives it.
 */
import { cheatsheet, rebindKeys, settings } from "@pterror/interact-keybinds";
import { useEffect, useRef } from "preact/hooks";
import { applies, provide, type CommandId } from "./commands.ts";
import { listenKeys, overrides, pauseWhile, schema, SYNTAX } from "./keys.ts";
import { palette } from "./palette.ts";

/** The listener, the palette and the cheatsheet, for as long as the page is up. */
export function KeyOverlays() {
  const paletteHost = useRef<HTMLDivElement>(null);
  const sheetHost = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const p = paletteHost.current;
    const c = sheetHost.current;
    if (!p || !c) return;
    const pal = palette(p);
    const sheet = cheatsheet({ element: c, schema, overrides, applies: (id) => isCommand(id) && applies(id) });
    const stops = [
      listenKeys(),
      pal.stop,
      sheet.stop,
      provide("palette.open", { run: () => { pal.open.set(true); } }),
      provide("cheatsheet.open", { run: () => { sheet.open.set(true); } }),
    ];
    return () => {
      for (const s of stops) s();
    };
  }, []);
  return (
    <>
      <div ref={paletteHost} />
      <div ref={sheetHost} class="cheatsheet" aria-label="Keyboard shortcuts" />
    </>
  );
}

function isCommand(id: string): id is CommandId {
  return Object.hasOwn(schema, id);
}

/** The settings panel: rebinding, conflicts asked about before taking a key, reset, all kept per viewer. */
export function KeySettings() {
  const host = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const stop = settings({ element: el, schema, overrides, inputs: [rebindKeys({ syntax: SYNTAX })] });
    // `data-keybinds=prompt` is the settings panel's documented mark for a binding being recorded.
    const unpause = pauseWhile(() => el.querySelector('[data-keybinds="prompt"]') !== null);
    return () => {
      unpause();
      stop();
    };
  }, []);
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
