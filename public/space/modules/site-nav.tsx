/** A site's own navigation: its pages, by name, each with its icon, and the site's main action. */
import type { JSX } from "preact";
import { opt, options, type Obj } from "../options.ts";

export interface SiteNavOptions {
  /** The site's pages, by name; one the site has no page for is left out. */
  items: string[];
  /** The label of the main action (a big button under the pages), if any. */
  action: string | null;
}

export const siteNavOptions = options({
  items: opt.texts([]),
  action: opt.textOrNone(),
});

export const decodeSiteNav = (o: Obj): SiteNavOptions => siteNavOptions.decode(o);

const PAGES: Readonly<Record<string, { label: string; icon: string }>> = {
  home: { label: "Home", icon: "home" },
  explore: { label: "Explore", icon: "explore" },
  search: { label: "Search", icon: "search" },
  notifications: { label: "Notifications", icon: "notifications" },
  messages: { label: "Messages", icon: "messages" },
  bookmarks: { label: "Bookmarks", icon: "bookmark" },
  profile: { label: "Profile", icon: "profile" },
  more: { label: "More", icon: "more" },
  create: { label: "Create", icon: "plus-circle" },
};

export interface SiteNavNeeds {
  /** A page of the site by name, or null where it has none. */
  linkTo: (name: string) => string | null;
  /** Which page is shown, by name. */
  current: () => string | null;
  /** The main action, where the site has one. */
  act: (() => void) | null;
  /** The site's mark, linked to its home. */
  logo: () => JSX.Element | null;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function siteNav(o: SiteNavOptions, n: SiteNavNeeds) {
  return { draw: () => <Nav o={o} n={n} /> };
}

function Nav(props: { o: SiteNavOptions; n: SiteNavNeeds }) {
  const { o, n } = props;
  const current = n.current();
  return (
    <nav class="site-nav" aria-label="Primary">
      <a class="site-nav-logo" href={n.linkTo("home") ?? undefined} aria-label="Home">
        {n.logo()}
      </a>
      <ul>
        {o.items.map((name) => {
          const to = n.linkTo(name);
          const label = PAGES[name]?.label ?? name;
          const icon = n.icon(PAGES[name]?.icon ?? "dot");
          return (
            <li key={name}>
              {to === null ? (
                <span class="site-nav-item" data-page={name} aria-disabled="true" title={`${label} isn't built`}>
                  {icon}
                  <span class="site-nav-label">{label}</span>
                </span>
              ) : (
                <a class="site-nav-item" data-page={name} href={to} aria-current={current === name ? "page" : undefined}>
                  {icon}
                  <span class="site-nav-label">{label}</span>
                </a>
              )}
            </li>
          );
        })}
      </ul>
      {o.action !== null && n.act !== null && (
        <button type="button" class="site-nav-action" onClick={n.act}>
          {o.action}
        </button>
      )}
    </nav>
  );
}
