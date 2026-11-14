/**
 * Each site's own mark, drawn for this prototype: original shapes that say what kind of place it is,
 * imitating no real platform's logo. A mark is the site's brand, not a UI icon, so it isn't in the
 * icon sets and doesn't follow the viewer's choice of set. Every mark is drawn on a 24-unit square in
 * the site's colours; `mono` draws it in currentColor instead.
 */
import { Show, type JSX } from "solid-js";

export type SiteMark = "quipline" | "roomful" | "threadhouse" | "photoloop" | "jotter" | "rummage" | "node";

/** Each mark's colours: its ground and its figure. */
export const MARK_COLOURS: Readonly<Record<SiteMark, { ground: string; figure: string }>> = {
  quipline: { ground: "#0f6b8f", figure: "#ffffff" },
  roomful: { ground: "#5b4bdb", figure: "#ffffff" },
  threadhouse: { ground: "#e4572e", figure: "#ffffff" },
  photoloop: { ground: "#c2185b", figure: "#ffffff" },
  jotter: { ground: "#2e7d4f", figure: "#ffffff" },
  rummage: { ground: "transparent", figure: "#2c2340" },
  node: { ground: "#5c6370", figure: "#ffffff" },
};

/** The figure of each mark, in figure colour on the ground. */
function figure(mark: SiteMark, ink: string, ground: string): JSX.Element {
  switch (mark) {
    case "quipline":
      // A speech bubble whose tail runs on as a line: something short, said in a stream.
      return (
        <g fill="none" stroke={ink} stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M6.5 7.5h9a2.5 2.5 0 0 1 2.5 2.5v2a2.5 2.5 0 0 1-2.5 2.5H11l-3 2.5v-2.5h-1.5A2.5 2.5 0 0 1 4 12v-2a2.5 2.5 0 0 1 2.5-2.5z" />
          <path d="M8 11h6" />
          <path d="M18 18.5h2" />
        </g>
      );
    case "roomful":
      // An open doorway with people in it: a room you walk into.
      return (
        <g fill={ink}>
          <path d="M6 20V6.5A1.5 1.5 0 0 1 7.5 5h9A1.5 1.5 0 0 1 18 6.5V20h-2V7H8v13z" />
          <circle cx="10.5" cy="11" r="1.6" />
          <circle cx="13.8" cy="11" r="1.6" />
          <path d="M8.6 17.5a1.9 1.9 0 0 1 3.8 0V20H8.6zM11.9 17.5a1.9 1.9 0 0 1 3.8 0V20h-3.8z" />
        </g>
      );
    case "threadhouse":
      // A house whose roof is an up-vote and whose walls are threaded lines.
      return (
        <g fill="none" stroke={ink} stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M4.5 11.5 12 5l7.5 6.5" />
          <path d="M7 10v9h10v-9" />
          <path d="M9.5 13.5h5M9.5 16.5h3" />
        </g>
      );
    case "photoloop":
      // An aperture inside a loop that doesn't quite close: pictures going round.
      return (
        <g fill="none" stroke={ink} stroke-width="2" stroke-linecap="round">
          <path d="M18.4 8.2A7.5 7.5 0 1 0 19.5 12" />
          <path d="m19.5 6.5-1.1 1.7-1.9-.5" stroke-linejoin="round" />
          <circle cx="12" cy="12" r="3.2" />
          <circle cx="12" cy="12" r="0.6" fill={ink} stroke="none" />
        </g>
      );
    case "jotter":
      // A page with its corner turned and a pencil stroke across it.
      return (
        <g stroke-linejoin="round" stroke-linecap="round">
          <path d="M7 4.5h7l4 4V19a.5.5 0 0 1-.5.5h-10A.5.5 0 0 1 7 19z" fill={ink} />
          <path d="M14 4.5v4h4" fill="none" stroke={ground} stroke-width="1.4" />
          <path d="M9.5 12.5h5M9.5 15.5h3" stroke={ground} stroke-width="1.6" fill="none" />
        </g>
      );
    case "node":
      // A house on a line: the node, the place an account lives.
      return (
        <g fill="none" stroke={ink} stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M6 11.5 12 6.5l6 5V18H6z" />
          <path d="M10.5 18v-3.5h3V18" />
          <path d="M4 20h16" />
        </g>
      );
    case "rummage":
      // A lens over three stacked, offset cards, the way one turns things over looking.
      return (
        <g transform="scale(.5)">
          <rect x="6" y="9" width="22" height="16" rx="3" transform="rotate(-12 17 17)" fill="#f2b33d" />
          <rect x="9" y="12" width="22" height="16" rx="3" transform="rotate(-4 20 20)" fill="#e2763a" />
          <rect x="12" y="15" width="22" height="16" rx="3" transform="rotate(6 23 23)" fill="#c2455a" />
          <circle cx="27" cy="25" r="10" fill="rgb(255 255 255 / .55)" stroke={ink} stroke-width="3.5" />
          <path d="M34.5 32.5 L42 40" stroke={ink} stroke-width="5" stroke-linecap="round" />
          <path d="M22 21.5a6 6 0 0 1 6-2.5" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" />
        </g>
      );
  }
}

export function Logo(props: { mark: SiteMark; size?: number; mono?: boolean; label?: string }) {
  const c = () => MARK_COLOURS[props.mark];
  const ink = () => (props.mono === true ? "currentColor" : c().figure);
  const size = () => props.size ?? 24;
  return (
    <svg class="logo" data-mark={props.mark} viewBox="0 0 24 24" width={size()} height={size()} aria-hidden={props.label === undefined ? "true" : undefined} role={props.label === undefined ? undefined : "img"} aria-label={props.label}>
      <Show when={props.mono !== true}>
        <rect width="24" height="24" rx="6" fill={c().ground} />
      </Show>
      {figure(props.mark, ink(), props.mono === true ? "transparent" : c().ground)}
    </svg>
  );
}
