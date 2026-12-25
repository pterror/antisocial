import { module, none } from "../compose.tsx";
import { called } from "../item.ts";
import { ThreadsUnder } from "../modules/channel-threads.tsx";
import { channelsHere } from "../parts/places.ts";
import { threadsUnder } from "../parts/threads.ts";

export default module({
  decode: none,
  about: { label: "Threads in the channel list", description: "The active threads the viewer joined, under each channel in the channel list.", places: "layout", fields: {} },
  lends: {
    underChannel: (_o, app, of) => {
      const channels = channelsHere(app, of);
      const n = { nameOf: (c: string) => called(channels.row(c)?.item), threads: threadsUnder(app, of), shown: () => app.shown?.thing ?? null, linkTo: (t: string) => app.links.sub(t) };
      return (channel) => <ThreadsUnder n={n} channel={channel} />;
    },
  },
  make: () => ({}),
});
