/** Leading from one site to another, without any of them knowing which others there are. */
import sites from "ui:sites";
import type { Row } from "../../client/index.ts";
import type { Site } from "../site.ts";

const SITES: readonly Site[] = Object.values(sites).sort((a, b) => a.rank - b.rank);

/** Where everything is searched for some words, if a site does that. */
export const searchAddress = (words: string): string | null => SITES.find((s) => s.search !== undefined)?.search?.(words) ?? null;

/** Where a thing is shown, by it and what it's in (`chainOf`); null if no site shows such things. */
export const addressOf = (chain: readonly Row[]): string | null => {
  for (const s of SITES) {
    const at = s.shows?.(chain) ?? null;
    if (at !== null) return at;
  }
  return null;
};
