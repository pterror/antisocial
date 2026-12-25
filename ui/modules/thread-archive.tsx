/** Closing a thread by hand ("archiving"), or opening it again. One also closes once it has been quiet for as long as it was made to stay open. */
import { Show, type JSX } from "solid-js";
import type { Key } from "../../client/index.ts";
import { Failed, useFailure, type Answered } from "../../public/failure.tsx";
import { opt, options } from "../../public/space/options.ts";

/** Which thread it acts on: the one open beside the list, or the one shown in full. */
export const threadArchiveOptions = options({
  of: opt.choice(["open", "shown"] as const, "open"),
});

export type ThreadArchiveOptions = ReturnType<typeof threadArchiveOptions.decode>;

export interface ThreadArchiveNeeds {
  /** The thread this is for, if one is open. */
  thread: () => Key | null;
  closed: (thread: Key) => boolean;
  close: (thread: Key, yes: boolean) => Promise<Answered>;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function threadArchive(_o: ThreadArchiveOptions, n: ThreadArchiveNeeds) {
  return { draw: () => <Show when={n.thread()} keyed>{(t) => <Archive n={n} thread={t} />}</Show> };
}

function Archive(props: { n: ThreadArchiveNeeds; thread: Key }) {
  const { n } = props;
  const archiving = useFailure();
  const closed = () => n.closed(props.thread);
  return (
    <div class="thread-archive">
      <button type="button" class="thread-archive-toggle" data-archived={closed() ? "" : undefined} onClick={() => void archiving.attempt(n.close(props.thread, !closed()))}>
        {closed() ? n.icon("unarchive", "Unarchive Thread") : n.icon("archive", "Archive Thread")}
      </button>
      <Failed reason={archiving.failed()} />
    </div>
  );
}
