import { createMemo, type JSX } from "solid-js";
import { NOBODY, type Key } from "../../client/index.ts";
import { readyValue } from "../../public/space/read.ts";
import { module, shared, type App, type Of } from "../compose.tsx";
import { createTimeline, createView } from "../live.ts";
import { FollowButton, following, followingOptions, FollowRequests, type FollowingNeeds, type FollowingOptions } from "../modules/following.tsx";
import { askIn } from "../parts/ask.ts";
import { FIRST } from "../parts/feeds.ts";
import { createProfile } from "../parts/profiles.ts";

declare module "../compose.tsx" {
  interface Loans {
    /** The site's button following a person. */
    follow: (who: Key) => JSX.Element;
  }
}

/** Whether the viewer said their page is private. Nothing the server gives says how it is now, so it's kept as a setting beside doing it. */
const PRIVATE = "private";

function Button(props: { o: FollowingOptions; app: App; of: Of; who: Key }) {
  const { app, who } = props;
  const profile = createProfile(app.client, () => who);
  return (
    <FollowButton
      o={props.o}
      n={{
        state: () => (who === app.me ? null : (readyValue(profile())?.follow ?? null)),
        name: () => app.people.who(who).name,
        follow: (yes) => app.act("follow", { place: who, yes }),
        confirm: askIn(app, props.of),
      }}
    />
  );
}

const asking = shared((app): Pick<FollowingNeeds, "requests" | "answer" | "person"> => {
  const all = createView<{ what: string; person: Key }>(app.client, () => (app.me === NOBODY ? null : { view: "requests" }));
  return {
    requests: createMemo(() => all.rows().filter((r) => r.what === "follow").map((r) => app.people.who(r.person))),
    answer: (who, yes) => (yes ? app.act("approve", { person: who }) : app.act("ignore", { who })),
    person: (id) => app.links.person(id),
  };
});

export default module({
  decode: followingOptions.decode,
  about: { label: "Following", description: "How the site follows people: its words, the button for the person shown, requests to follow, and a private page.", places: "layout", fields: followingOptions.fields },
  lends: {
    follow: (o, app, of) => (who) => <Button o={o} app={app} of={of} who={who} />,
    source: (_o, app) => ({ name: "followed", open: () => ({ list: createTimeline(app.client, () => (app.me === NOBODY ? null : { view: "feed", args: {} }), FIRST), of: () => (app.me === NOBODY ? null : app.me) }) }),
    noticeList: (o, app, of) => ({ name: "follow-requests", draw: () => <FollowRequests o={o} n={asking(app, of)} /> }),
  },
  make: (o, app, of) => {
    const kept = app.setting(PRIVATE);
    return following(o, {
      ...asking(app, of),
      button: () => (app.space.item?.author == null ? <Button o={o} app={app} of={of} who={app.space.thing} /> : null),
      isPrivate: () => (app.me === NOBODY ? null : kept.get() === true),
      setPrivate: async (yes) => {
        const done = await app.act("go_private", { yes });
        return done.ok ? kept.set(yes ? true : null) : done;
      },
    });
  },
});
