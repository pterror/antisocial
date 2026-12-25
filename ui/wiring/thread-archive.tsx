import { module } from "../compose.tsx";
import { threadArchive, threadArchiveOptions } from "../modules/thread-archive.tsx";
import { threadFor, threadsHere } from "../parts/threads.ts";

export default module({
  decode: threadArchiveOptions.decode,
  about: { label: "Archive a thread", description: "Archiving a thread by hand, or taking it out of the archive.", places: "layout", fields: threadArchiveOptions.fields },
  make: (o, app, of) => {
    const threads = threadsHere(app, of);
    return threadArchive(o, { thread: threadFor(app, o.of), closed: (id) => threads.row(id)?.closed === true, close: (channel, yes) => app.act("close_channel", { channel, yes }), icon: app.icon });
  },
});
