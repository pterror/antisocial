/**
 * Archiving a thread by hand, or taking it out of the archive: a set of the thread's `archived`,
 * which anyone who may write the thread may make. A thread also reads as archived once it has been
 * quiet for as long as it was made to stay open; nothing archives it then, its readers see it so.
 */
import { Show, type JSX } from "solid-js";
import type { Action, Outcome } from "../../../src/actions.ts";
import type { Thing } from "../../things.ts";
import { Failed, useFailure } from "../../failure.tsx";
import { opt, options, type Obj } from "../options.ts";
import { archiveAction, isArchived } from "../threads.ts";

/** Which thread it acts on: the one open beside the list, or the one shown in full. */
export const threadArchiveOptions = options({
  of: opt.choice(["open", "shown"] as const, "open"),
});

export type ThreadArchiveOptions = ReturnType<typeof threadArchiveOptions.decode>;
export const decodeThreadArchive = (o: Obj): ThreadArchiveOptions => threadArchiveOptions.decode(o);

export interface ThreadArchiveNeeds {
  /** The thread this is for, if one is open. */
  thread: () => Thing | null;
  act: (action: Action) => Promise<Outcome>;
  /** The time it is (ms), for what the thread reads as. */
  now: () => number;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function threadArchive(_o: ThreadArchiveOptions, n: ThreadArchiveNeeds) {
  return { draw: () => <Show when={n.thread()}>{(t) => <Archive n={n} thread={t()} />}</Show> };
}

function Archive(props: { n: ThreadArchiveNeeds; thread: Thing }) {
  const { n } = props;
  const archiving = useFailure();
  const archived = () => isArchived(props.thread, n.now());
  return (
    <div class="thread-archive">
      <button type="button" class="thread-archive-toggle" data-archived={archived() ? "" : undefined} onClick={() => void archiving.attempt(n.act(archiveAction(props.thread.id, !archived())))}>
        {archived() ? n.icon("unarchive", "Unarchive Thread") : n.icon("archive", "Archive Thread")}
      </button>
      <Failed reason={archiving.failed()} />
    </div>
  );
}
