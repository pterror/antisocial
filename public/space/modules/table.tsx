/** A database's pages as rows of named props. */
import { For, Show } from "solid-js";
import { titleOf, type Thing } from "../../things.ts";

export interface TableNeeds {
  shown: () => Thing | null;
  linkTo: (sub: string) => string;
}

export function table(_o: unknown, n: TableNeeds) {
  return { draw: () => <Table n={n} /> };
}

/** A database column is a prop the database names; it has no type the core knows, so it shows as text. */
function cellText(r: Thing, column: string): string {
  const v = r.props?.[column];
  return typeof v === "string" || typeof v === "number" ? String(v) : "";
}

function Table(props: { n: TableNeeds }) {
  const database = () => {
    const t = props.n.shown();
    return t?.typed?.kind === "place" && t.typed.place === "database" ? { t, columns: t.typed.columns } : null;
  };
  return (
    <Show when={database()}>
      {(db) => (
        <table class="table">
          <caption>{titleOf(db().t)}</caption>
          <thead>
            <tr>
              <For each={db().columns}>{(c) => <th scope="col">{c}</th>}</For>
            </tr>
          </thead>
          <tbody>
            <For each={(db().t.contains ?? []).filter((r) => r.typed?.kind === "page")}>
              {(r) => (
                <tr>
                  <For each={db().columns}>{(c) => <td>{c === "title" ? <a href={props.n.linkTo(r.id)}>{titleOf(r)}</a> : cellText(r, c)}</td>}</For>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      )}
    </Show>
  );
}
