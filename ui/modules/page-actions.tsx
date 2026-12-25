/** What can be done to the page shown, from a "…" menu beside it, as notes apps keep these: a page inside it, a copy of it. */
import { Show, type JSX } from "solid-js";
import { Failed, useFailure, type Answered } from "../../public/failure.tsx";
import { createMenu } from "../../public/menu.ts";

export interface PageActionsNeeds {
  /** The page shown, where one is. */
  page: () => string | null;
  /** Makes a page inside a page, and goes there. */
  addInside: (page: string) => Promise<Answered>;
  /** Makes a copy of a page and what's in it, and goes there. */
  duplicate: (page: string) => Promise<Answered>;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function pageActions(_o: unknown, n: PageActionsNeeds) {
  return { draw: () => <PageActions n={n} /> };
}

function PageActions(props: { n: PageActionsNeeds }) {
  const { n } = props;
  const menu = createMenu<HTMLButtonElement, HTMLMenuElement>();
  const acting = useFailure();
  return (
    <Show when={n.page()}>
      {(page) => {
        const item = (id: string, icon: string, label: string, act: (page: string) => Promise<Answered>) => (
          <li role="none">
            <button type="button" role="menuitem" data-menu={id} onClick={() => { menu.set(false); void acting.attempt(act(page())); }}>
              {n.icon(icon)} {label}
            </button>
          </li>
        );
        return (
          <div class="page-actions">
            <button ref={menu.button} type="button" class="page-actions-open" aria-haspopup="menu" aria-expanded={menu.open()} aria-label="Page actions" onClick={() => { menu.toggle(); }}>
              {n.icon("more")}
            </button>
            <menu ref={menu.panel} popover="manual" class="page-actions-list" role="menu" aria-label="Page actions" data-surface="menu" data-state={menu.open() ? "open" : "closed"}>
              {item("sub-page", "add", "Add a page inside", n.addInside)}
              {item("duplicate", "duplicate", "Duplicate", n.duplicate)}
            </menu>
            <Failed reason={acting.failed()} />
          </div>
        );
      }}
    </Show>
  );
}
