/** The shown space's name and topic, or a fixed heading. A conversation named by its people can be given a name. */
import { createSignal, Match, Show, Switch, type JSX } from "solid-js";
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
  /** The heading while nothing is shown (a chat's home before a conversation is chosen), or none. */
  empty: string | null;
}

export const titleOptions = options({
  text: opt.textOrNone(),
  rename: opt.bool(false),
  empty: opt.textOrNone(),
});

export const decodeTitle = (o: Obj): TitleOptions => titleOptions.decode(o);

export interface TitleNeeds {
  shown: () => Thing | null;
  me: () => string;
  act: (action: Action) => Promise<Outcome>;
  /** The icon a place is marked by before its name, as the list it's chosen from marks it (a channel's "#", an announcement channel's megaphone); null for none. */
  mark: (place: Thing) => string | null;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function title(o: TitleOptions, n: TitleNeeds) {
  return { draw: () => <Title o={o} n={n} /> };
}

function Title(props: { o: TitleOptions; n: TitleNeeds }) {
  const { o, n } = props;
  const [editing, setEditing] = createSignal(false);
  const renaming = useFailure();
  if (o.text !== null) {
    return (
      <header class="title" data-fixed>
        <h1 class="title-name">{o.text}</h1>
      </header>
    );
  }
  return (
    <Show when={n.shown()} fallback={o.empty === null ? null : <header class="title"><h1 class="title-name">{o.empty}</h1></header>}>
      {(t) => {
        const topic = () => {
          const typed = t().typed;
          return typed?.kind === "place" ? typed.topic : "";
        };
        const name = () => nameIn(t(), n.me());
        const own = () => {
          const typed = t().typed;
          return typed?.kind === "place" ? typed.name : "";
        };
        return (
          <header class="title">
            <Show when={n.mark(t())} keyed>{(m) => <span class="title-mark" data-mark={m}>{n.icon(m)}</span>}</Show>
            <Switch
              fallback={
                <h1 class="title-name" data-kind={t().kind}>
                  {name()}
                </h1>
              }
            >
              <Match when={editing()}>
                <input
                  ref={(el) => { queueMicrotask(() => { el.select(); }); }}
                  class="title-rename"
                  aria-label="Conversation name"
                  value={own()}
                  placeholder={name()}
                  onBlur={() => { setEditing(false); }}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setEditing(false);
                    if (e.key !== "Enter") return;
                    const value = e.currentTarget.value.trim();
                    const scope = t().id;
                    setEditing(false);
                    void renaming.attempt(n.act({ do: "set", scope, prop: "name", value }));
                  }}
                />
              </Match>
              <Match when={o.rename}>
                <h1 class="title-heading">
                  <button type="button" class="title-name" data-kind={t().kind} title="Rename" onClick={() => { setEditing(true); }}>
                    {name()}
                  </button>
                </h1>
              </Match>
            </Switch>
            <Show when={topic() !== ""}>
              <p class="title-topic">{topic()}</p>
            </Show>
            <Failed reason={renaming.failed()} />
          </header>
        );
      }}
    </Show>
  );
}
