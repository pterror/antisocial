/**
 * Whether motion runs, and the person's own setting for it. The durations and curves themselves are
 * CSS custom properties (`--motion-*`, chrome.css), so stylesheets restyle motion and a reduced
 * setting reaches every animation by setting them to zero; script reads the same setting here.
 */

export type MotionSetting = "system" | "reduced" | "full";

export const MOTION_SETTINGS: readonly MotionSetting[] = ["system", "reduced", "full"];


/** Makes `setting` the page's: `data-motion` on the root, which the tokens key on. */
export function applyMotion(setting: MotionSetting): void {
  const root = document.documentElement;
  if (setting === "system") delete root.dataset.motion;
  else root.dataset.motion = setting;
}

/** Whether motion should be left out now: the person's setting, else the system's. */
export function reduced(): boolean {
  const setting = document.documentElement.dataset.motion;
  if (setting === "reduced") return true;
  if (setting === "full") return false;
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** A `--motion-*` duration token as milliseconds, as it resolves on `el` now. */
export function duration(el: Element, token: string): number {
  const raw = getComputedStyle(el).getPropertyValue(token).trim();
  const n = parseFloat(raw);
  if (!Number.isFinite(n)) return 0;
  return raw.endsWith("ms") ? n : n * 1000;
}

/** A `--motion-*` easing token as it resolves on `el` now, for script animations. */
export function easing(el: Element, token: string): string {
  return getComputedStyle(el).getPropertyValue(token).trim() || "ease";
}

/** Sets where a surface grows from: the middle of `trigger`, in the surface's own box. */
export function origin(trigger: Element, surface: HTMLElement): void {
  const t = trigger.getBoundingClientRect();
  const s = surface.getBoundingClientRect();
  surface.style.setProperty("--surface-origin", `${String(t.left + t.width / 2 - s.left)}px ${String(t.top + t.height / 2 - s.top)}px`);
}
