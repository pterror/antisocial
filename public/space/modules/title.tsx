/** The shown space's name and topic. */
import type { Thing } from "../../things.ts";
import { nameIn } from "../people.ts";

export interface TitleNeeds {
  shown: () => Thing | null;
  me: () => string;
}

export function title(_o: unknown, n: TitleNeeds) {
  return { space: [{ region: "header" as const, draw: () => <Title n={n} /> }] };
}

function Title(props: { n: TitleNeeds }) {
  const t = props.n.shown();
  if (t === null) return null;
  const topic = t.typed?.kind === "place" ? t.typed.topic : "";
  return (
    <header class="title">
      <h1 class="title-name" data-kind={t.kind}>
        {nameIn(t, props.n.me())}
      </h1>
      {topic !== "" && <p class="title-topic">{topic}</p>}
    </header>
  );
}
