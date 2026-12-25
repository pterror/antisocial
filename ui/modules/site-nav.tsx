/**
 * A site's own navigation: its pages, by name, each with its icon, and the site's main action. An
 * entry may instead show or hide a panel (a region with the same `toggle`), as notifications may
 * slide out beside the navigation. More may open a menu of further pages.
 */
import { For, Show, type JSX } from "solid-js";
import { createMenu } from "../../public/menu.ts";
import type { Json } from "../../client/index.ts";
import { Failed, useFailure, type Answered } from "../../public/failure.tsx";
import { opt, options } from "../../public/space/options.ts";

const textsBy = (v: Json | undefined): Record<string, string> => (typeof v === "object" && v !== null && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === "string")) : {});

export const siteNavOptions = options({
  /** The site's pages, by name; one the site has no page for says so. */
  items: opt.texts([]),
  /** The label of the main action (a big button under the pages), if any. */
  action: opt.textOrNone(),
  /** The reasons whose notices the Notifications entry counts (`notifications`' tabs), and whether only those of posts and people (its `of`). */
  counts: opt.texts(["*"]),
  of: opt.choice(["everything", "posts"] as const, "everything"),
  /** Entries that show or hide a panel rather than lead to a page: the viewer's setting each flips, by the entry's name. */
  panels: opt.json({}, textsBy),
  /** Pages More opens as a menu, by name; none: More leads to its own page, where the site has one. */
  more: opt.texts([]),
  /** What a page is called here where it isn't its usual name, by name. */
  labels: opt.json({}, textsBy),
  /** Entries that do the site's main action (Create) rather than lead to a page. */
  acts: opt.texts([]),
});

export type SiteNavOptions = ReturnType<typeof siteNavOptions.decode>;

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
  lists: { label: "Lists", icon: "list" },
  settings: { label: "Settings", icon: "settings" },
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
  /** How many new things a page has for the viewer (unseen notifications), drawn on it; 0 for none. */
  badge: (name: string) => number;
  icon: (meaning: string, label?: string) => JSX.Element;
  /** The viewer's setting by key, for the panels. */
  setting: (key: string) => { get: () => Json | undefined; set: (v: Json) => Promise<Answered> };
}

export function siteNav(o: SiteNavOptions, n: SiteNavNeeds) {
  return { draw: () => <Nav o={o} n={n} /> };
}

/** An entry showing or hiding its panel, which starts hidden. */
function PanelEntry(props: { n: SiteNavNeeds; name: string; label: string; icon: () => JSX.Element; cell: { get: () => Json | undefined; set: (v: Json) => Promise<Answered> } }) {
  const saving = useFailure();
  const open = () => props.cell.get() === true;
  return (
    <>
      <button type="button" class="site-nav-item" data-page={props.name} aria-expanded={open()} onClick={() => void saving.attempt(props.cell.set(!open()))}>
        {props.icon()}
        <span class="site-nav-label">{props.label}</span>
        <Show when={props.n.badge(props.name) > 0}>
          <span class="site-nav-badge" aria-label={`${String(props.n.badge(props.name))} new`}>
            {props.n.badge(props.name) > 99 ? "99+" : props.n.badge(props.name)}
          </span>
        </Show>
      </button>
      <Failed reason={saving.failed()} />
    </>
  );
}

/** More, opening a menu of the pages it lists that the site has. */
function MoreMenu(props: { o: SiteNavOptions; n: SiteNavNeeds; label: string; icon: () => JSX.Element }) {
  const menu = createMenu<HTMLButtonElement, HTMLDivElement>();
  const entries = () => props.o.more.flatMap((name) => {
    const to = props.n.linkTo(name);
    return to === null ? [] : [{ name, to, label: props.o.labels[name] ?? PAGES[name]?.label ?? name }];
  });
  return (
    <>
      <button ref={menu.button} type="button" class="site-nav-item" data-page="more" aria-haspopup="menu" aria-expanded={menu.open()} onClick={() => { menu.toggle(); }}>
        {props.icon()}
        <span class="site-nav-label">{props.label}</span>
      </button>
      <div ref={menu.panel} class="site-nav-more" popover="manual" role="menu" aria-label={props.label}>
        <Show when={menu.open()}>
          <For each={entries()}>
            {(e) => (
              <a class="site-nav-more-item" role="menuitem" data-page={e.name} href={e.to} onClick={() => { menu.set(false); }}>
                {props.n.icon(PAGES[e.name]?.icon ?? "dot")}
                <span>{e.label}</span>
              </a>
            )}
          </For>
        </Show>
      </div>
    </>
  );
}

function Nav(props: { o: SiteNavOptions; n: SiteNavNeeds }) {
  const { o, n } = props;
  return (
    <nav class="site-nav" aria-label="Primary">
      <h1 class="site-nav-heading">
        <a class="site-nav-logo" href={n.linkTo("home") ?? undefined} aria-label="Home">
          {n.logo()}
        </a>
      </h1>
      <ul>
        <For each={o.items}>
          {(name) => {
            const label = o.labels[name] ?? PAGES[name]?.label ?? name;
            const icon = () => n.icon(PAGES[name]?.icon ?? "dot");
            const panel = o.panels[name];
            if (name === "more" && o.more.length > 0) return <li><MoreMenu o={o} n={n} label={label} icon={icon} /></li>;
            if (panel !== undefined) return <li><PanelEntry n={n} name={name} label={label} icon={icon} cell={n.setting(panel)} /></li>;
            const act = o.acts.includes(name) ? n.act : null;
            if (act !== null) {
              return (
                <li>
                  <button type="button" class="site-nav-item" data-page={name} onClick={() => { act(); }}>
                    {icon()}
                    <span class="site-nav-label">{label}</span>
                  </button>
                </li>
              );
            }
            return (
              <li>
                <Show
                  when={n.linkTo(name)}
                  fallback={
                    <span class="site-nav-item" data-page={name} aria-disabled="true" title={`${label} isn't built`}>
                      {icon()}
                      <span class="site-nav-label">{label}</span>
                    </span>
                  }
                >
                  {(to) => (
                    <a class="site-nav-item" data-page={name} href={to()} aria-current={n.current() === name ? "page" : undefined}>
                      {icon()}
                      <span class="site-nav-label">{label}</span>
                      <Show when={n.badge(name) > 0}>
                        <span class="site-nav-badge" aria-label={`${String(n.badge(name))} new`}>
                          {n.badge(name) > 99 ? "99+" : n.badge(name)}
                        </span>
                      </Show>
                    </a>
                  )}
                </Show>
              </li>
            );
          }}
        </For>
      </ul>
      <Show when={o.action !== null ? n.act : null}>
        {(act) => (
          <button type="button" class="site-nav-action" onClick={() => { act()(); }}>
            {o.action}
          </button>
        )}
      </Show>
    </nav>
  );
}
