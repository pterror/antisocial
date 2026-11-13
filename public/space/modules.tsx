/**
 * The modules this app offers in compositions, by the names stored compositions use, and how the app
 * wires each: which of its own values, and which values from other entries, it hands the module.
 * Modules know nothing of this table or of each other.
 */
import { module, type Table } from "./compose.tsx";
import { about } from "./modules/about.tsx";
import { blocks } from "./modules/blocks.tsx";
import { byline, decodeByline } from "./modules/byline.tsx";
import { channels, channelTarget, decodeChannels } from "./modules/channels.tsx";
import { composer, decodeComposer } from "./modules/composer.tsx";
import { embeds } from "./modules/embeds.tsx";
import { decodeFeed, feed } from "./modules/feed.tsx";
import { decodeGraph, graph } from "./modules/graph.tsx";
import { heading } from "./modules/heading.tsx";
import { decodeLinks, links } from "./modules/links.tsx";
import { media } from "./modules/media.tsx";
import { decodeMembers, members } from "./modules/members.tsx";
import { pins } from "./modules/pins.tsx";
import { profile, profileTarget } from "./modules/profile.tsx";
import { decodeReactions, oneValue, reactions } from "./modules/reactions.tsx";
import { decodeRepost, repost } from "./modules/repost.tsx";
import { decodeSort, sort } from "./modules/sort.tsx";
import { spaces, decodeSpaces } from "./modules/spaces.tsx";
import { decodeStories, stories } from "./modules/stories.tsx";
import { table } from "./modules/table.tsx";
import { decodeThread, thread } from "./modules/thread.tsx";
import { title } from "./modules/title.tsx";
import { decodeTree, tree, treeTarget } from "./modules/tree.tsx";

const none = () => ({});

export const Sort = module({ decode: decodeSort, make: (o, app) => sort(o, { order: { get: () => app.order.get() ?? o.choices[0] ?? "newest", set: app.order.set }, focused: () => app.focus !== null }) });

export const Reactions = module({ decode: decodeReactions, make: (o, app) => reactions(o, { s: app.s }) });

export const Composer = module({ decode: decodeComposer, make: (o, app, of) => composer(o, {
  s: app.s,
  space: () => app.space,
  into: () => (of(Feed)?.source === "followed" ? app.me.posts : (app.shown?.id ?? null)),
  posts: () => app.me.posts,
  focused: () => app.focus !== null,
  keyed: of(Feed)?.keys === true,
}) });

export const Feed = module({ decode: decodeFeed, make: (o, app, of) => {
  const sorting = of(Sort);
  const reacting = of(Reactions);
  return feed(o, {
    s: app.s,
    mine: () => app.me,
    shown: () => app.shown,
    focus: () => app.focus,
    order: () => (sorting === undefined ? o.order : (app.order.get() ?? sorting.choices[0] ?? o.order)),
    like: reacting === undefined ? null : (oneValue(reacting, { s: app.s })?.toggle ?? null),
    linkTo: app.links.focus,
    up: app.links.up,
    drawItem: app.drawItem,
  });
} });

export const MODULES: Table = {
  spaces: module({ decode: decodeSpaces, make: (o, app) => spaces(o, { s: app.s, space: () => app.space, me: () => app.me.id, linkTo: app.links.space }) }),
  channels: module({ decode: decodeChannels, target: channelTarget, make: (o, app) => channels(o, { s: app.s, space: () => app.space, shown: () => app.shown?.id ?? null, linkTo: app.links.sub }) }),
  title: module({ decode: none, make: (o, app) => title(o, { shown: () => app.shown, me: () => app.s.as }) }),
  profile: module({ decode: none, target: profileTarget, make: (o, app) => profile(o, { s: app.s, space: () => app.space, follows: () => app.me.follows }) }),
  feed: Feed,
  sort: Sort,
  composer: Composer,
  byline: module({ decode: decodeByline, make: (o, app) => byline(o, { linkTo: app.links.focus }) }),
  heading: module({ decode: none, make: (o, app) => heading(o, { focus: () => app.focus, linkTo: app.links.focus }) }),
  reactions: Reactions,
  thread: module({ decode: decodeThread, make: (o, app, of) => thread(o, {
    s: app.s,
    space: () => app.space,
    focus: () => app.focus,
    panel: app.panel,
    linkTo: app.links.focus,
    drawItem: app.drawItem,
    enter: of(Composer)?.enter ?? "newline",
    replyOrder: of(Sort) === undefined ? "oldest" : "top",
  }) }),
  repost: module({ decode: decodeRepost, make: (o, app) => repost(o, { s: app.s, posts: () => app.me.posts, drawItem: app.drawItem }) }),
  media: module({ decode: none, make: (o, app, of) => {
    const reacting = of(Reactions);
    return media(o, { s: app.s, activate: reacting === undefined ? null : (oneValue(reacting, { s: app.s })?.set ?? null) });
  } }),
  embeds: module({ decode: none, make: (o, app) => embeds(o, { s: app.s }) }),
  pins: module({ decode: none, make: (o, app) => pins(o, { shown: () => app.shown }) }),
  members: module({ decode: decodeMembers, make: (o, app) => members(o, { space: () => app.space }) }),
  about: module({ decode: none, make: (o, app) => about(o, { space: () => app.space }) }),
  stories: module({ decode: decodeStories, make: (o, app) => stories(o, { s: app.s }) }),
  tree: module({ decode: decodeTree, target: treeTarget, make: (o, app) => tree(o, { s: app.s, space: () => app.space, shown: () => app.shown, linkTo: app.links.sub, linkToSpace: app.links.space }) }),
  blocks: module({ decode: none, make: (o, app) => blocks(o, { s: app.s, space: () => app.space, shown: () => app.shown, linkTo: app.links.sub }) }),
  table: module({ decode: none, make: (o, app) => table(o, { shown: () => app.shown, linkTo: app.links.sub }) }),
  links: module({ decode: decodeLinks, make: (o, app) => links(o, { s: app.s, shown: () => app.shown, linkTo: app.links.sub }) }),
  graph: module({ decode: decodeGraph, make: (o, app) => graph(o, { s: app.s, space: () => app.space, shown: () => app.shown, linkTo: app.links.sub }) }),
};
