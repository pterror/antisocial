import { createMemo, createSignal, getOwner, runWithOwner, type Accessor } from "solid-js";
import { NOBODY, type Key, type Row } from "../../client/index.ts";
import { module } from "../compose.tsx";
import type { Live } from "../live.ts";
import { stories, storiesOptions } from "../modules/stories.tsx";
import { whoIn } from "../parts/names.ts";
import { takingBack } from "../parts/sending.ts";
import { addStory, createStories, isSeen, pictureOfStory, replyToStory, storiesFollowed } from "../parts/stories.ts";
import { storyViewerCommands } from "../story-viewer.tsx";

export default module({
  decode: storiesOptions.decode,
  about: { label: "Stories", description: "Pictures up for a day by whom the viewer follows, and their own.", places: "layout", fields: storiesOptions.fields },
  commands: storyViewerCommands,
  make: (o, app, of) => {
    const followed = storiesFollowed(app, of);
    const takeBack = takingBack(app, of);
    const own = createStories(app, app.me);
    // Kept once looked at, as they say at once what has been seen; how the server counts it comes later.
    const owner = getOwner();
    const [looked, setLooked] = createSignal<ReadonlyMap<Key, Live<Row>>>(new Map([[app.me, own]]));
    const storiesOf = (person: Key): Accessor<readonly Row[] | null> => {
      const live = looked().get(person) ?? runWithOwner(owner, () => createStories(app, person));
      if (live === undefined) return () => [];
      if (!looked().has(person)) setLooked(new Map([...looked(), [person, live]]));
      return () => (live.ready() ? live.rows() : live.refused() === null ? null : []);
    };
    const seen = (person: Key, unseen: number): boolean => {
      const l = looked().get(person);
      return l?.ready() === true && l.ids().length > 0 ? l.rows().every(isSeen) : unseen === 0;
    };
    const tray = createMemo(() => {
      const all = followed.rows().map((r) => ({ who: r.person, seen: seen(r.person, r.unseen) }));
      return [...all.filter((x) => !x.seen), ...all.filter((x) => x.seen)];
    });
    return stories(o, {
      me: () => (app.me === NOBODY ? null : app.people.who(app.me)),
      own: () => (own.ready() ? own.rows() : null),
      tray,
      who: whoIn(app),
      storiesOf,
      isSeen,
      see: (story) => { if (!isSeen(story)) void app.act("view", { thing: story.thing }); },
      reply: replyToStory(app),
      add: addStory(app, of),
      picture: pictureOfStory,
      takeBack: (story) => takeBack(story.thing),
      provide: app.provide,
      icon: app.icon,
    });
  },
});
