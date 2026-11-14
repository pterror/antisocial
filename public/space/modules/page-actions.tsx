/** What can be done to the page shown, from a "…" menu beside it, as notes apps keep these: a page inside it, a copy of it. */
import { Show, type JSX } from "solid-js";
import { make } from "../../../src/inputs.ts";
import type { Action, Outcome } from "../../../src/actions.ts";
import type { Thing } from "../../things.ts";
import { createMenu } from "../../menu.ts";
import { Failed, useFailure } from "../../failure.tsx";

export interface PageActionsNeeds {
  act: (action: Action) => Promise<Outcome>;
  shown: () => Thing | null;
  /** Where copies go: the space the page is in. */
  space: () => Thing;
  go: (url: string) => void;
  linkTo: (sub: string) => string;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function pageActions(_o: unknown, n: PageActionsNeeds) {
  return { draw: () => <PageActions n={n} /> };
}

function PageActions(props: { n: PageActionsNeeds }) {
  const { n } = props;
  const menu = createMenu<HTMLButtonElement, HTMLMenuElement>();
  const acting = useFailure();
  const page = () => {
    const p = n.shown();
    return p?.typed?.kind === "page" ? p : null;
  };
  const opened = (out: Outcome) => {
    if (out.ok && out.made !== undefined) n.go(n.linkTo(out.made));
  };
  return (
    <Show when={page()}>
      {(p) => (
        <div class="page-actions">
          <button ref={menu.button} type="button" class="page-actions-open" aria-haspopup="menu" aria-expanded={menu.open()} aria-label="Page actions" onClick={() => { menu.toggle(); }}>
            {n.icon("more")}
          </button>
          <menu ref={menu.panel} popover="manual" class="page-actions-list" role="menu" aria-label="Page actions" data-surface="menu" data-state={menu.open() ? "open" : "closed"}>
            <li role="none">
              <button type="button" role="menuitem" data-menu="sub-page" onClick={() => { menu.set(false); void acting.attempt(n.act(make("page", { in: p().id, props: { title: "Untitled" }, readers: [`read@${p().id}`] }))).then(opened); }}>
                {n.icon("add")} Add a page inside
              </button>
            </li>
            <li role="none">
              <button type="button" role="menuitem" data-menu="duplicate" onClick={() => { menu.set(false); void acting.attempt(n.act({ do: "copy", scope: p().id, in: n.space().id })).then(opened); }}>
                {n.icon("duplicate")} Duplicate
              </button>
            </li>
          </menu>
          <Failed reason={acting.failed()} />
        </div>
      )}
    </Show>
  );
}
