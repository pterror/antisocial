/** The site by its mark and name, leading home: over a page that has no navigation, or at the top of one. */
import type { JSX } from "solid-js";
import { opt, options } from "../../public/space/options.ts";

export const siteMarkOptions = options({
  name: opt.text(""),
  /** The mark's size, in px. */
  size: opt.int(34),
});

export type SiteMarkOptions = ReturnType<typeof siteMarkOptions.decode>;

export interface SiteMarkNeeds {
  home: () => string | null;
  logo: (size: number) => JSX.Element;
}

export function siteMark(o: SiteMarkOptions, n: SiteMarkNeeds) {
  return {
    draw: () => (
      <h1 class="site-mark">
        <a class="site-mark-home" href={n.home() ?? undefined}>
          {n.logo(o.size)}
          <span class="site-mark-name">{o.name}</span>
        </a>
      </h1>
    ),
  };
}
