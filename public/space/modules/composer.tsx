/** Writing something new into the space. */
import { useState } from "preact/hooks";
import { say } from "../../../src/inputs.ts";
import { act, type Session, type Thing } from "../../api.ts";
import { useCommand } from "../../commands.ts";
import { get, type Obj } from "../options.ts";
import { Writer } from "../writer.tsx";

export interface ComposerOptions {
  enter: "submit" | "newline";
  title: boolean;
  limit: number | null;
  label: string;
  region: "nav" | "header" | "lead" | "items" | "trail" | "aside";
}

export const decodeComposer = (o: Obj): ComposerOptions => ({
  enter: get.oneOf(o, "enter", ["submit", "newline"] as const, "newline"),
  title: get.bool(o, "title", false),
  limit: get.intOrNull(o, "limit"),
  label: get.str(o, "label", "Write something"),
  region: get.oneOf(o, "region", ["nav", "header", "lead", "items", "trail", "aside"] as const, "lead"),
});

export interface ComposerNeeds {
  s: Session;
  space: () => Thing;
  /** Where a new item goes; none: nowhere to write. */
  into: () => string | null;
  /** The viewer's own posts, which a post there is open to the readers of. */
  posts: () => string | null;
  /** Whether a single item is shown on its own, when there's nothing to write into. */
  focused: () => boolean;
  /** Whether the compose key is bound here. */
  keyed: boolean;
}

export function composer(o: ComposerOptions, n: ComposerNeeds) {
  return { space: [{ region: o.region, draw: () => <Composer o={o} n={n} /> }] };
}

function Composer(props: { o: ComposerOptions; n: ComposerNeeds }) {
  const { o, n } = props;
  const [text, setText] = useState("");
  const [title, setTitle] = useState("");
  const [focusKey, setFocusKey] = useState(0);
  const into = n.into();
  useCommand("feed.compose", () => { setFocusKey((k) => k + 1); }, () => n.keyed && into !== null);
  if (into === null || n.focused()) return null;
  // A post in someone's own posts is open to their readers; in a shared place, to its writers.
  const own = into === n.posts();
  const space = n.space();
  const send = async () => {
    const out = await act(n.s, say(into, text.trim(), { openTo: own ? into : (space.typed?.kind === "place" ? space.id : into), ...(own ? { writers: [`read@${into}`] } : {}), ...(o.title ? { props: { title: title.trim() } } : {}) }));
    if (out.ok) {
      setText("");
      setTitle("");
    }
  };
  return (
    <Writer label={o.label} value={text} onChange={setText} onSend={() => void send()} enter={o.enter} submit={o.enter === "submit" ? "Send" : "Post"} limit={o.limit} title={o.title ? { value: title, onChange: setTitle } : null} focusKey={focusKey} />
  );
}
