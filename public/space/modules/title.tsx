/** The shown space's name and topic, or a fixed heading. A conversation named by its people can be given a name. */
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import type { Action, Outcome } from "../../../src/actions.ts";
import type { Thing } from "../../things.ts";
import { opt, options, type Obj } from "../options.ts";
import { nameIn } from "../people.ts";
import { Failed, useFailure } from "../../failure.tsx";

export interface TitleOptions {
  /** A fixed heading instead of the space's name. */
  text: string | null;
  /** Whoever can write the space can rename it here. */
  rename: boolean;
}

export const titleOptions = options({
  text: opt.textOrNone(),
  rename: opt.bool(false),
});

export const decodeTitle = (o: Obj): TitleOptions => titleOptions.decode(o);

export interface TitleNeeds {
  shown: () => Thing | null;
  me: () => string;
  act: (action: Action) => Promise<Outcome>;
}

export function title(o: TitleOptions, n: TitleNeeds) {
  return { draw: () => <Title o={o} n={n} /> };
}

function Title(props: { o: TitleOptions; n: TitleNeeds }) {
  const { o, n } = props;
  const [editing, setEditing] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const renaming = useFailure();
  useLayoutEffect(() => {
    if (editing) field.current?.select();
  }, [editing]);
  if (o.text !== null) {
    return (
      <header class="title" data-fixed>
        <h1 class="title-name">{o.text}</h1>
      </header>
    );
  }
  const t = n.shown();
  if (t === null) return null;
  const topic = t.typed?.kind === "place" ? t.typed.topic : "";
  const name = nameIn(t, n.me());
  const own = t.typed?.kind === "place" ? t.typed.name : "";
  return (
    <header class="title">
      {editing ? (
        <input
          ref={field}
          class="title-rename"
          aria-label="Conversation name"
          value={own}
          placeholder={name}
          onBlur={() => { setEditing(false); }}
          onKeyDown={(e) => {
            if (e.key === "Escape") setEditing(false);
            if (e.key !== "Enter") return;
            const value = e.currentTarget.value.trim();
            setEditing(false);
            void renaming.attempt(n.act({ do: "set", scope: t.id, prop: "name", value }));
          }}
        />
      ) : o.rename ? (
        <button type="button" class="title-name" data-kind={t.kind} title="Rename" onClick={() => { setEditing(true); }}>
          {name}
        </button>
      ) : (
        <h1 class="title-name" data-kind={t.kind}>
          {name}
        </h1>
      )}
      {topic !== "" && <p class="title-topic">{topic}</p>}
      <Failed reason={renaming.failed} />
    </header>
  );
}
