/** A database's pages as rows, with what each says under the database's columns. */
import { For, Show } from "solid-js";

export interface TableRow {
  readonly id: string;
  readonly name: string;
  /** What it says under a column. */
  cell: (column: string) => string;
}

export interface TableNeeds {
  /** The database shown, where one is, and its columns after the title. */
  database: () => { name: string; columns: readonly string[] } | null;
  rows: () => readonly TableRow[];
  linkTo: (page: string) => string;
}

export function table(_o: unknown, n: TableNeeds) {
  return { draw: () => <Table n={n} /> };
}

function Table(props: { n: TableNeeds }) {
  const { n } = props;
  return (
    <Show when={n.database()}>
      {(db) => (
        <table class="table">
          <caption>{db().name}</caption>
          <thead>
            <tr>
              <th scope="col">title</th>
              <For each={db().columns}>{(c) => <th scope="col">{c}</th>}</For>
            </tr>
          </thead>
          <tbody>
            <For each={n.rows()}>
              {(r) => (
                <tr>
                  <td><a href={n.linkTo(r.id)}>{r.name || "Untitled"}</a></td>
                  <For each={db().columns}>{(c) => <td>{r.cell(c)}</td>}</For>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      )}
    </Show>
  );
}
