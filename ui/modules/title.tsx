/** The shown place's name and topic, or a fixed heading. A conversation can be given a name. */
import { createSignal, Match, Show, Switch, type JSX } from "solid-js";
import type { Row } from "../../client/index.ts";
import { Failed, useFailure, type Answered } from "../../public/failure.tsx";
import { opt, options } from "../../public/space/options.ts";
import { called, kindOf, topic } from "../item.ts";

export const titleOptions = options({
  /** A fixed heading instead of the place's name. */
  text: opt.textOrNone(),
  /** Whoever may name what's shown can do it here. */
  rename: opt.bool(false),
  /** The heading while nothing is shown (a chat's home before a conversation is chosen), or none. */
  empty: opt.textOrNone(),
});

export type TitleOptions = ReturnType<typeof titleOptions.decode>;

export interface TitleNeeds {
  shown: () => Row | null;
  nameOf: (place: Row) => string;
  /** Whether the viewer may name what's shown. */
  mayRename: () => boolean;
  rename: (place: Row, name: string) => Promise<Answered>;
  /** The icon a place is marked by before its name, as the list it's chosen from marks it (a channel's "#", an announcement channel's megaphone); null for none. */
  mark: (place: Row) => string | null;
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
        const name = () => n.nameOf(t());
        const kind = () => kindOf(t().item);
        return (
          <header class="title">
            <Show when={n.mark(t())} keyed>{(m) => <span class="title-mark" data-mark={m}>{n.icon(m)}</span>}</Show>
            <Switch
              fallback={
                <h1 class="title-name" data-kind={kind()}>
                  {name()}
                </h1>
              }
            >
              <Match when={editing()}>
                <input
                  ref={(el) => { queueMicrotask(() => { el.select(); }); }}
                  class="title-rename"
                  aria-label="Conversation name"
                  value={called(t().item)}
                  placeholder={name()}
                  onBlur={() => { setEditing(false); }}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setEditing(false);
                    if (e.key !== "Enter") return;
                    const value = e.currentTarget.value.trim();
                    const place = t();
                    setEditing(false);
                    void renaming.attempt(n.rename(place, value));
                  }}
                />
              </Match>
              <Match when={o.rename && n.mayRename()}>
                <h1 class="title-heading">
                  <button type="button" class="title-name" data-kind={kind()} title="Rename" onClick={() => { setEditing(true); }}>
                    {name()}
                  </button>
                </h1>
              </Match>
            </Switch>
            <Show when={topic(t().item) !== ""}>
              <p class="title-topic">{topic(t().item)}</p>
            </Show>
            <Failed reason={renaming.failed()} />
          </header>
        );
      }}
    </Show>
  );
}
