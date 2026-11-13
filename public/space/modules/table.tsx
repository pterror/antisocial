/** A database's pages as rows of named props. */
import { titleOf, type Thing } from "../../things.ts";

export interface TableNeeds {
  shown: () => Thing | null;
  linkTo: (sub: string) => string;
}

export function table(_o: unknown, n: TableNeeds) {
  return { space: [{ region: "items" as const, draw: () => <Table n={n} /> }] };
}

/** A database column is a prop the database names; it has no type the core knows, so it shows as text. */
function cellText(r: Thing, column: string): string {
  const v = r.props?.[column];
  return typeof v === "string" || typeof v === "number" ? String(v) : "";
}

function Table(props: { n: TableNeeds }) {
  const t = props.n.shown();
  if (t?.typed?.kind !== "place" || t.typed.place !== "database") return null;
  const columns = t.typed.columns;
  const rows = (t.contains ?? []).filter((r) => r.typed?.kind === "page");
  return (
    <table class="table">
      <caption>{titleOf(t)}</caption>
      <thead>
        <tr>
          {columns.map((c) => (
            <th key={c} scope="col">
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id}>
            {columns.map((c) => (
              <td key={c}>{c === "title" ? <a href={props.n.linkTo(r.id)}>{titleOf(r)}</a> : cellText(r, c)}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
