/**
 * The modules this app offers in compositions, by the names stored compositions use, and how the app
 * wires each: which of its own values, and which values from other entries, it hands the module.
 * Modules know nothing of this table or of each other. The commands the modules bring are collected
 * here too.
 */
import { module, type Table } from "./compose.tsx";
import { about } from "./modules/about.tsx";
import { blocks } from "./modules/blocks.tsx";
import { byline, decodeByline } from "./modules/byline.tsx";
import { channels, channelsCommands, channelTarget, decodeChannels } from "./modules/channels.tsx";
import { composer, composerCommands, decodeComposer } from "./modules/composer.tsx";
import { embeds } from "./modules/embeds.tsx";
import { decodeFeed, feed, feedCommands } from "./modules/feed.tsx";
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
import { decodeStories, stories, storiesCommands } from "./modules/stories.tsx";
import { table } from "./modules/table.tsx";
import { decodeThread, thread, threadCommands } from "./modules/thread.tsx";
import { title } from "./modules/title.tsx";
import { decodeTree, tree, treeTarget } from "./modules/tree.tsx";

const none = () => ({});

export const Sort = module({ decode: decodeSort, make: (o, app) => sort(o, { order: { get: () => app.order.get() ?? o.choices[0] ?? "newest", set: app.order.set }, focused: () => app.focus !== null }) });

export const Reactions = module({ decode: decodeReactions, make: (o, app) => reactions(o, { act: app.world.act }) });

export const Composer = module({ decode: decodeComposer, make: (o, app, of) => composer(o, {
  act: app.world.act,
  provide: app.provide,
  editor: app.editor,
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
    changes: app.world.changes,
    thing: app.world.thing,
    followed: app.world.followed,
    items: app.world.items,
    held: app.world.held,
    page: app.world.page,
    things: app.world.things,
    provide: app.provide,
    go: app.go,
    mine: () => app.me,
    shown: () => app.shown,
    focus: () => app.focus,
    order: () => (sorting === undefined ? o.order : (app.order.get() ?? sorting.choices[0] ?? o.order)),
    like: reacting === undefined ? null : (oneValue(reacting, { act: app.world.act })?.toggle ?? null),
    linkTo: app.links.focus,
    up: app.links.up,
    drawItem: app.drawItem,
    motion: app.motion,
  });
} });

export const MODULES: Table = {
  spaces: module({ decode: decodeSpaces, make: (o, app) => spaces(o, { changes: app.world.changes, held: app.world.held, space: () => app.space, me: () => app.me.id, linkTo: app.links.space }) }),
  channels: module({ decode: decodeChannels, target: channelTarget, make: (o, app) => channels(o, { changes: app.world.changes, held: app.world.held, me: app.world.me, provide: app.provide, go: app.go, space: () => app.space, shown: () => app.shown?.id ?? null, linkTo: app.links.sub }) }),
  title: module({ decode: none, make: (o, app) => title(o, { shown: () => app.shown, me: app.world.me }) }),
  profile: module({ decode: none, target: profileTarget, make: (o, app) => profile(o, { changes: app.world.changes, thing: app.world.thing, act: app.world.act, me: app.world.me, space: () => app.space, follows: () => app.me.follows }) }),
  feed: Feed,
  sort: Sort,
  composer: Composer,
  byline: module({ decode: decodeByline, make: (o, app) => byline(o, { linkTo: app.links.focus }) }),
  heading: module({ decode: none, make: (o, app) => heading(o, { focus: () => app.focus, linkTo: app.links.focus }) }),
  reactions: Reactions,
  thread: module({ decode: decodeThread, make: (o, app, of) => thread(o, {
    changes: app.world.changes,
    thing: app.world.thing,
    act: app.world.act,
    provide: app.provide,
    editor: app.editor,
    space: () => app.space,
    focus: () => app.focus,
    panel: app.panel,
    linkTo: app.links.focus,
    drawItem: app.drawItem,
    enter: of(Composer)?.enter ?? "newline",
    replyOrder: of(Sort) === undefined ? "oldest" : "top",
  }) }),
  repost: module({ decode: decodeRepost, make: (o, app) => repost(o, { changes: app.world.changes, thing: app.world.thing, act: app.world.act, editor: app.editor, posts: () => app.me.posts, drawItem: app.drawItem }) }),
  media: module({ decode: none, make: (o, app, of) => {
    const reacting = of(Reactions);
    return media(o, { blob: app.world.blob, activate: reacting === undefined ? null : (oneValue(reacting, { act: app.world.act })?.set ?? null) });
  } }),
  embeds: module({ decode: none, make: (o, app) => embeds(o, { act: app.world.act, me: app.world.me }) }),
  pins: module({ decode: none, make: (o, app) => pins(o, { shown: () => app.shown }) }),
  members: module({ decode: decodeMembers, make: (o, app) => members(o, { space: () => app.space }) }),
  about: module({ decode: none, make: (o, app) => about(o, { space: () => app.space }) }),
  stories: module({ decode: decodeStories, make: (o, app) => stories(o, { changes: app.world.changes, held: app.world.held, provide: app.provide }) }),
  tree: module({ decode: decodeTree, target: treeTarget, make: (o, app) => tree(o, { changes: app.world.changes, thing: app.world.thing, held: app.world.held, act: app.world.act, go: app.go, space: () => app.space, shown: () => app.shown, linkTo: app.links.sub, linkToSpace: app.links.space }) }),
  blocks: module({ decode: none, make: (o, app) => blocks(o, { act: app.world.act, editor: app.editor, go: app.go, space: () => app.space, shown: () => app.shown, linkTo: app.links.sub }) }),
  table: module({ decode: none, make: (o, app) => table(o, { shown: () => app.shown, linkTo: app.links.sub }) }),
  links: module({ decode: decodeLinks, make: (o, app) => links(o, { changes: app.world.changes, backlinks: app.world.backlinks, held: app.world.held, act: app.world.act, shown: () => app.shown, linkTo: app.links.sub }) }),
  graph: module({ decode: decodeGraph, make: (o, app) => graph(o, { changes: app.world.changes, graph: app.world.graph, space: () => app.space, shown: () => app.shown, linkTo: app.links.sub }) }),
};

export const MODULE_COMMANDS = [...feedCommands, ...composerCommands, ...channelsCommands, ...threadCommands, ...storiesCommands];
