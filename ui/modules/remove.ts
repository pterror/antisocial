/** Removing something said, for everybody: by whoever wrote it, and by those who keep order where it is. It's offered in the item's menu. */
import type { Key, Row } from "../../client/index.ts";
import type { Question } from "../../public/confirm.tsx";
import type { Answered } from "../../public/failure.tsx";
import { opt, options } from "../../public/space/options.ts";
import { kindOf, refers } from "../item.ts";
import type { MoreAction } from "./person-actions.tsx";

export const removeOptions = options({
  label: opt.text("Delete"),
  /** What it's called for something somebody else wrote; none: the same. */
  theirs: opt.textOrNone(),
  /** What an item is, for `{what}`, and one that answers another; none: the same. */
  what: opt.text("post"),
  answer: opt.textOrNone(),
  /** The question first, with `{label}` and `{what}`. */
  title: opt.text("{label} {what}?"),
  body: opt.text("It's gone for everyone, and can't be brought back."),
  /** Added where a thread was started from it, which goes with it. */
  thread: opt.textOrNone(),
});

export type RemoveOptions = ReturnType<typeof removeOptions.decode>;

export interface RemoveNeeds {
  me: Key;
  /** Whether the viewer may remove something somebody else wrote. */
  may: (item: Key) => () => boolean;
  hasThread: (item: Row) => boolean;
  /** Null where nothing asks. */
  ask: ((q: Question) => Promise<boolean>) | null;
  remove: (item: Key) => Promise<Answered>;
}

export function removing(o: RemoveOptions, n: RemoveNeeds) {
  return (row: Row): MoreAction | null => {
    if (kindOf(row.item) !== "message" || row.waiting !== undefined) return null;
    const mine = row.item?.author === n.me;
    const label = mine ? o.label : (o.theirs ?? o.label);
    const { ask } = n;
    const question = (): Question => {
      const what = refers(row.item, "reply").length > 0 ? (o.answer ?? o.what) : o.what;
      const said = (s: string) => s.replaceAll("{label}", label).replaceAll("{what}", what);
      return { title: said(o.title), body: [said(o.body), ...(o.thread !== null && n.hasThread(row) ? [o.thread] : [])].join(" "), yes: label, grave: true };
    };
    return {
      label,
      ...(mine ? {} : { may: n.may(row.thing) }),
      ...(ask === null ? {} : { ask: () => ask(question()) }),
      run: () => n.remove(row.thing),
    };
  };
}
