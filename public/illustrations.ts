/**
 * Each site's own illustration, drawn for its empty states (nothing posted, nothing saved, all caught
 * up). Original artwork, made here in each site's own palette; none copies a platform's. A site's
 * frame hands its drawing to the space as `--empty-art`, so modules draw no art of their own and an
 * owner's stylesheet can restyle or remove it.
 */
import type { SiteMark } from "./logos.tsx";

const svg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 180" fill="none" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

/** Quipline: short lines on a string, a thought sent out in a line, tangerine on warm paper. */
const quipline = svg(`
<path d="M14 120 C60 96 96 140 132 112 S206 84 228 104" stroke="#e8b89f" stroke-width="3" stroke-dasharray="2 9"/>
<rect x="36" y="50" width="78" height="44" rx="22" fill="#fbe3d6" stroke="#e4572e" stroke-width="4"/>
<path d="M58 94 L52 112 L76 94" fill="#fbe3d6" stroke="#e4572e" stroke-width="4"/>
<path d="M56 66 H94 M56 78 H82" stroke="#e4572e" stroke-width="4"/>
<rect x="128" y="34" width="64" height="36" rx="18" fill="#fff4ec" stroke="#c9a68f" stroke-width="3"/>
<path d="M146 52 H174" stroke="#c9a68f" stroke-width="3"/>
<circle cx="196" cy="118" r="12" fill="#e4572e"/>
<path d="M190 118 L195 123 L203 113" stroke="#fff" stroke-width="3"/>`);

/** Roomful: a lit doorway with two chairs waiting, mint on deep green. */
const roomful = svg(`
<rect x="20" y="140" width="200" height="6" rx="3" fill="#1e3b33"/>
<path d="M84 140 V54 a36 36 0 0 1 72 0 V140" fill="#163029" stroke="#2bb673" stroke-width="4"/>
<path d="M96 140 V60 a24 24 0 0 1 48 0 V140" fill="#2bb673" fill-opacity=".22"/>
<circle cx="120" cy="44" r="6" fill="#bff0d6"/>
<path d="M120 50 V64" stroke="#bff0d6" stroke-width="2"/>
<path d="M40 140 V112 H62 V140 M40 124 H62 M40 112 V96" stroke="#7fd8ae" stroke-width="4"/>
<path d="M200 140 V112 H178 V140 M200 124 H178 M200 112 V96" stroke="#7fd8ae" stroke-width="4"/>`);

/** Threadhouse: a little house stitched from one thread, violet on parchment. */
const threadhouse = svg(`
<path d="M52 138 V82 L120 34 L188 82 V138 Z" fill="#f3ead6" stroke="#7b3fbf" stroke-width="4" stroke-dasharray="10 6"/>
<rect x="104" y="98" width="32" height="40" rx="3" fill="#e4d6f3" stroke="#7b3fbf" stroke-width="4"/>
<rect x="68" y="90" width="22" height="20" rx="2" stroke="#7b3fbf" stroke-width="3"/>
<rect x="150" y="90" width="22" height="20" rx="2" stroke="#7b3fbf" stroke-width="3"/>
<path d="M188 138 C210 142 212 120 200 116 S186 128 204 152 C214 164 226 158 228 150" stroke="#b089dd" stroke-width="3"/>
<circle cx="120" cy="66" r="7" fill="#7b3fbf"/>`);

/** Photoloop: three prints in a loop around a lens, teal on cool grey. */
const photoloop = svg(`
<circle cx="120" cy="92" r="58" stroke="#9fd6cf" stroke-width="3" stroke-dasharray="4 8"/>
<g transform="rotate(-12 70 70)"><rect x="46" y="44" width="50" height="58" rx="6" fill="#fff" stroke="#0f9d8f" stroke-width="3"/><rect x="52" y="50" width="38" height="34" rx="3" fill="#bfe7e2"/></g>
<g transform="rotate(10 170 74)"><rect x="146" y="46" width="50" height="58" rx="6" fill="#fff" stroke="#0f9d8f" stroke-width="3"/><rect x="152" y="52" width="38" height="34" rx="3" fill="#0f9d8f" fill-opacity=".35"/></g>
<g transform="rotate(4 120 130)"><rect x="95" y="104" width="50" height="58" rx="6" fill="#fff" stroke="#0f9d8f" stroke-width="3"/><circle cx="120" cy="125" r="11" fill="#0f9d8f"/></g>
<circle cx="120" cy="80" r="16" fill="#e8f4f2" stroke="#0f9d8f" stroke-width="4"/>
<circle cx="120" cy="80" r="6" fill="#0f9d8f"/>`);

/** Jotter: an open notebook with a line being written, ink blue on cream. */
const jotter = svg(`
<path d="M30 52 C62 40 96 44 120 58 C144 44 178 40 210 52 V142 C178 130 144 132 120 146 C96 132 62 130 30 142 Z" fill="#fbf6e8" stroke="#2f4fbf" stroke-width="4"/>
<path d="M120 58 V146" stroke="#2f4fbf" stroke-width="3"/>
<path d="M46 74 C64 70 86 70 104 76 M46 92 C64 88 86 88 104 94 M46 110 C60 107 74 107 86 110" stroke="#9fb0e6" stroke-width="3"/>
<path d="M136 76 C152 70 172 70 192 74" stroke="#9fb0e6" stroke-width="3"/>
<path d="M136 94 C148 90 156 98 166 92 S178 88 184 94" stroke="#2f4fbf" stroke-width="3"/>
<path d="M188 104 L214 70 L222 76 L196 110 L186 114 Z" fill="#2f4fbf"/>`);

const ART: Readonly<Partial<Record<SiteMark, string>>> = { quipline, roomful, threadhouse, photoloop, jotter };

/** A site's illustration as a CSS image, or null for a site with none. */
export function illustration(site: string | undefined): string | null {
  const art = site === undefined ? undefined : ART[site as SiteMark];
  return art === undefined ? null : `url("data:image/svg+xml,${encodeURIComponent(art)}")`;
}
