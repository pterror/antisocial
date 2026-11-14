/**
 * The modules this app offers in compositions, by the names stored compositions use, and how the app
 * wires each: which of its own values, and which values from other entries, it hands the module.
 * Modules know nothing of this table or of each other. The commands the modules bring are collected
 * here too, and where each module of a flat (pre-Round 13) composition goes.
 */
import type { Entry, Place } from "../../src/composition.ts";
import { module, type App, type IconFn, type Of, type Table } from "./compose.tsx";
import type { From } from "./surface.tsx";
import { about } from "./modules/about.tsx";
import { account, decodeAccount } from "./modules/account.tsx";
import { avatar, decodeAvatar } from "./modules/avatar.tsx";
import { blocks } from "./modules/blocks.tsx";
import { decodeDocument, document, documentCommands } from "./modules/document.tsx";
import { pageActions } from "./modules/page-actions.tsx";
import { decodeSlashCommands, slashCommands, slashSuggest, turnings } from "./modules/slash-commands.tsx";
import { decodePageLinks, pageLinks, pageLinkSuggest } from "./modules/page-links.tsx";
import { byline, decodeByline } from "./modules/byline.tsx";
import { channelIcon, channels, channelsCommands, channelTarget, decodeChannels } from "./modules/channels.tsx";
import { communityHeader, decodeCommunityHeader } from "./modules/community-header.tsx";
import { composer, composerCommands, decodeComposer } from "./modules/composer.tsx";
import { createSpace, decodeCreateSpace } from "./modules/create-space.tsx";
import { embeds } from "./modules/embeds.tsx";
import { decodeFeed, feed, feedCommands } from "./modules/feed.tsx";
import { decodeGraph, graph } from "./modules/graph.tsx";
import { heading } from "./modules/heading.tsx";
import { decodeItemTools, itemTools } from "./modules/item-tools.tsx";
import { dayDivider } from "./modules/day-divider.tsx";
import { invite } from "./modules/invite.tsx";
import { decodeModeration, moderation } from "./modules/moderation.tsx";
import { confirm } from "./modules/confirm.tsx";
import { decodeSpaceProfile, spaceProfile } from "./modules/space-profile.tsx";
import type { Profile } from "../../src/views.ts";
import type { Picture } from "../../src/kinds.ts";
import type { FlairColours } from "../../src/kinds.ts";
import type { Json, Outcome } from "../../src/actions.ts";
import { createRead, readyValue } from "./read.ts";
import { createAsker, type Asker } from "../confirm.tsx";
import { MEMBERSHIP } from "../../src/membership.ts";
import { decodeLinks, links } from "./modules/links.tsx";
import { media } from "./modules/media.tsx";
import { attachments, decodeAttachments, shownOf, visual } from "./modules/attachments.tsx";
import { decodeVideo, video } from "./modules/video.tsx";
import { decodeVoice, voicePart, voicePlayer } from "./modules/voice.tsx";
import { carousel, decodeCarousel } from "./modules/carousel.tsx";
import { probe } from "./probe.ts";
import { record } from "./record.ts";
import { reduced } from "../motion/motion.ts";
import { decodeEdit, edit } from "./modules/edit.tsx";
import { decodeLinkPreview, linkPreview } from "./modules/link-preview.tsx";
import { decodeMembers, members } from "./modules/members.tsx";
import { decodeModerators, moderators } from "./modules/moderators.tsx";
import { personCard } from "./modules/person-card.tsx";
import { personModal } from "./modules/person-modal.tsx";
import { decodePins, pinning, pins } from "./modules/pins.tsx";
import { decodeProfile, profile, profileTarget } from "./modules/profile.tsx";
import { decodeProfileEditor, profileEditor } from "./modules/profile-editor.tsx";
import { quote } from "./modules/quote.tsx";
import { decodeIncludedBy, includedBy } from "./modules/included-by.tsx";
import { decodeReactions, oneValue, reacting, reactions } from "./modules/reactions.tsx";
import { replyPreview } from "./modules/reply-preview.tsx";
import { decodeRepost, repost } from "./modules/repost.tsx";
import { decodeSiteNav, siteNav } from "./modules/site-nav.tsx";
import { decodeSort, sort } from "./modules/sort.tsx";
import { spaceMenu } from "./modules/space-menu.tsx";
import { createChannel, decodeCreateChannel } from "./modules/create-channel.tsx";
import { encodeComposition, INNER } from "../../src/composition.ts";
import { decodeSpaceSettings, spaceSettings } from "./modules/space-settings.tsx";
import { spaces, decodeSpaces } from "./modules/spaces.tsx";
import { decodeStories, stories, storiesCommands } from "./modules/stories.tsx";
import { table } from "./modules/table.tsx";
import { decodeThread, thread } from "./modules/thread.tsx";
import { threadPanel, threadPanelCommands } from "./modules/thread-panel.tsx";
import { decodeTitle, title } from "./modules/title.tsx";
import { decodeToggle, toggle } from "./modules/toggle.tsx";
import { decodeSkipLink, skipLink } from "./modules/skip-link.tsx";
import { decodeTree, tree, treeTarget } from "./modules/tree.tsx";
import { userPanel } from "./modules/user-panel.tsx";
import { decodeUserSettings, userSettings } from "./modules/user-settings.tsx";
import { whoReacted } from "./modules/who-reacted.tsx";
import { decodeWhoToFollow, whoToFollow } from "./modules/who-to-follow.tsx";
import { decodeMessageSearch, messageSearch, messageSearchCommands } from "./modules/message-search.tsx";
import { decodeNoteSearch, noteSearch } from "./modules/note-search.tsx";
import { decodeSearchBox, searchBox } from "./modules/search-box.tsx";
import { decodeTrends, trends } from "./modules/trends.tsx";
import { decodeSearchPanel, searchPanel } from "./modules/search-panel.tsx";
import { decodeSearchResults, searchResults } from "./modules/search-results.tsx";
import { decodeShareTo, shareTo } from "./modules/share-to.tsx";
import { decodeGallery, gallery, galleryItems } from "./modules/gallery.tsx";
import { postModal } from "./modules/post-modal.tsx";
import { decodeSaved, saved } from "./modules/saved.tsx";
import { decodePersonActions, personActions } from "./modules/person-actions.tsx";
import { decodeMuted, muted } from "./modules/muted.tsx";
import { decodeNotifications, notifications, unseen } from "./modules/notifications.tsx";
import { decodeNotifySettings, notifySettings } from "./modules/notify-settings.tsx";
import { decodeMentions, mentions, mentionSuggest } from "./modules/mentions.tsx";
import { customIn, decodeEmoji, emoji, emojiSettings, emojiSuggest } from "./modules/emoji.tsx";
import { auditLog, auditLogSection, decodeAuditLog } from "./modules/audit-log.tsx";
import { decodeSpaceInvites, spaceInvites, spaceInvitesSection } from "./modules/space-invites.tsx";
import type { CustomEmoji } from "../emoji/emoji.ts";
import type { Suggest } from "../text/editor.tsx";
import { decodeProvenance, provenance } from "./modules/provenance.tsx";
import { decodePoll, poll, pollPart } from "./modules/poll.tsx";
import { decodeEvents, events } from "./modules/events.tsx";
import { decodeHighlights, highlights } from "./modules/highlights.tsx";
import { make, say } from "../../src/inputs.ts";
import { decodePublish, publish } from "./modules/publish.tsx";
import { decodeFollow, follow } from "./modules/follow.tsx";
import { createCounts, createFollowed, createRequests, decodeFollowing, FollowButton, followedKey, following, FollowRequests, readAcross, type FollowingNeeds, type FollowingOptions } from "./modules/following.tsx";
import type { FeedOptions, FeedSource } from "./modules/feed.tsx";
import { decodeLists, listKey, lists } from "./modules/lists.tsx";
import { decodeNotifyFrom, notifyFrom } from "./modules/notify-from.tsx";
import { placeOf } from "./modules/following.tsx";
import type { World } from "../api.ts";
import { decodeExportData, exportData, ExportPanel } from "./modules/export-data.tsx";
import type { ExportApi } from "../../src/export.ts";
import { beingsIn, messages, textOf, titleOf, type Thing } from "../things.ts";
import { placePicture } from "./people.ts";
import { owner } from "../common.tsx";
import { speak } from "../live.ts";
import { createReadState, decodeUnreads, unreads, unreadsCommands, unreadsList, type ReadState } from "./modules/unreads.tsx";
import { decodeTyping, typing, typingSender } from "./modules/typing.tsx";
import { decodePresence, presence, statusOf, type Audience, type Status } from "./modules/presence.tsx";
// Threads, forum channels and labels (Round 20).
import { carried, Chooser, decodeLabels, labels } from "./modules/labels.tsx";
import { decodeLabelFilter, labelFilter } from "./modules/label-filter.tsx";
import { choice, decodeChoice } from "./modules/choice.tsx";
import { decodeThreadSummary, threadSummary } from "./modules/thread-summary.tsx";
import { decodeThreadStart, threadStart } from "./modules/thread-start.tsx";
import { decodeThreadView, threadView, threadViewCommands } from "./modules/thread-view.tsx";
import { decodeThreadJoin, threadJoin } from "./modules/thread-join.tsx";
import { decodeThreadArchive, threadArchive } from "./modules/thread-archive.tsx";
import { channelThreads, ThreadsUnder } from "./modules/channel-threads.tsx";
import { decodeThreadsBrowser, threadsBrowser } from "./modules/threads-browser.tsx";
import { isThread, PARENT } from "./threads.ts";
import { toUrl } from "../urls.ts";
import { colourFor, decodeRoles, roles, rolesIn, rolesSection, type Role } from "./modules/roles.tsx";
import { decodeOnboarding, onboarding } from "./modules/onboarding.tsx";
import { answersIn, hiddenChannels, isAdmin, onboardingIn, type Answers, type Onboarding } from "../../src/onboarding.ts";

const none = () => ({});

/** The icons as the viewer chose them when drawn, since they can change while a module lives. */
const iconOf = (app: App): IconFn => (meaning, label) => app.icon(meaning, label);

/** Whether the viewer may change a space: they made it, it's them, or they hold its admin role. */
const owns = (app: App) => app.space.owner?.id === app.me.id || app.space.id === app.me.id || beingsIn(app.space).some((b) => b.id === app.me.id && b.roles.includes("admin"));

/** Whether the viewer may invite people to the space: they hold its admin role. The node checks again (`holdsAdmin` in src/http.ts). */
const mayInvite = (app: App) => app.space.typed?.kind !== "being" && beingsIn(app.space).some((b) => b.id === app.me.id && b.roles.includes("admin"));

/** Brings an item into view where it's drawn, else goes to it. */
const jumpTo = (app: App) => (id: string) => {
  if (!app.reveal(id)) app.go(app.links.focus(id));
};

/** Opening one of the surfaces over the space, by what it shows. */
const opener = (app: App, what: string) => (id: string, from: From | null = null) => { app.open.set({ what, id, from }); };
const openFor = (app: App, what: string) => {
  const o = app.open.get();
  return o?.what === what ? o : null;
};

export const Sort = module({ decode: decodeSort, make: (o, app) => sort(o, { order: { get: () => app.order.get() ?? o.choices[0] ?? "newest", set: app.order.set }, focused: () => app.focus !== null }) });

/** The things born in the space drawn, read once per space drawn and shared by the parts that find their own kinds among them (emoji, roles, onboarding). */
const itemReads = new WeakMap<App, () => readonly Thing[]>();
const spaceItemsOf = (app: App): (() => readonly Thing[]) => {
  let read = itemReads.get(app);
  if (read === undefined) {
    const loaded = createRead(app.world.changes, app.world.items, () => [app.space.id, 0]);
    read = () => readyValue(loaded()) ?? [];
    itemReads.set(app, read);
  }
  return read;
};

/** The space's own emoji, shared by everything offering or drawing them; none where the composition has no `emoji`. */
const customOf = (app: App, of: Of): (() => readonly CustomEmoji[]) => {
  if ((of(Emoji)?.most ?? 0) === 0) return () => [];
  const items = spaceItemsOf(app);
  return () => customIn(items(), app.world.blob);
};

/** The viewer's own being with its relations, read once per space drawn and shared by what reads it. */
const meReads = new WeakMap<App, () => Thing | null>();
const myBeing = (app: App): (() => Thing | null) => {
  let read = meReads.get(app);
  if (read === undefined) {
    const loaded = createRead(app.world.changes, app.world.thing, () => [app.me.id, 2]);
    read = () => readyValue(loaded());
    meReads.set(app, read);
  }
  return read;
};

/** The viewer's own handle, as their profile gives it. */
const myHandle = (app: App) => (): string | null => {
  const h = myBeing(app)()?.profile?.handle ?? "";
  return h === "" ? null : h;
};

/** The viewer's own places a person can be kept out of. */
const myPlaces = (app: App) => (): string[] => {
  const b = myBeing(app)()?.typed;
  return b?.kind === "being" ? [b.posts, b.follows, b.stories, b.gallery].filter((x): x is string => x !== null) : [];
};

/** The roles the viewer holds in the space drawn and in what it shows. */
const myRoles = (app: App) => (): string[] => [...new Set([app.space, ...(app.shown === null ? [] : [app.shown])].flatMap((t) => beingsIn(t).find((b) => b.id === app.me.id)?.roles ?? []))];

/** Role names held by anyone in the space drawn, for mentioning them. */
const rolesHere = (app: App) => (): string[] => [...new Set(beingsIn(app.space).flatMap((b) => b.roles))].filter((r) => !(MEMBERSHIP as readonly string[]).includes(r) && r !== "admin");

export const Roles = module({ decode: decodeRoles, make: () => roles() });

/** The space's own roles, shared by what shows them; none where the composition has no `roles`. */
const spaceRolesOf = (app: App, of: Of): (() => readonly Role[]) => {
  const o = of(Roles);
  if (o === undefined) return () => [];
  const items = spaceItemsOf(app);
  return () => rolesIn(items(), o.kind, app.space);
};

/** The colour a person's name takes in the space drawn, from the roles they hold there. */
const roleColourOf = (app: App, of: Of) => {
  const own = spaceRolesOf(app, of);
  return (who: { id: string }): string | null => colourFor(own(), beingsIn(app.space).find((b) => b.id === who.id)?.roles ?? []);
};

/** What anyone may mention as a role here: the space's own mentionable roles by name, and roles held with no such role, by their own name. */
const mentionableRoles = (app: App, of: Of) => {
  const read = spaceRolesOf(app, of);
  return (): { word: string; name: string }[] => {
    const own = read();
    return [...own.filter((r) => r.mentionable).map((r) => ({ word: r.key, name: r.name })), ...rolesHere(app)().filter((w) => !own.some((r) => r.key === w)).map((w) => ({ word: w, name: w }))];
  };
};

export const OnboardingDef = module({ decode: decodeOnboarding, make: (o, app, of) => {
  const read = onboardingOf(app, of);
  return onboarding(o, {
    ...read,
    member: () => beingsIn(app.space).some((b) => b.id === app.me.id && b.roles.includes("read")),
    admin: () => isAdmin(app.space, app.me.id),
    space: () => ({ id: app.space.id, name: titleOf(app.space) }),
    me: app.world.me,
    act: app.world.act,
    now: Date.now,
    icon: iconOf(app),
  });
} });

/**
 * The space's onboarding and the viewer's own latest answers to it, read once per space drawn; none
 * where the composition has no `onboarding`. Answers are found through the space's relations to
 * them, each read as the viewer, who can read only their own.
 */
const onboardingReads = new WeakMap<App, { onboarding: () => Onboarding | null; mine: () => Answers | null }>();
const onboardingOf = (app: App, of: Of): { onboarding: () => Onboarding | null; mine: () => Answers | null } => {
  const o = of(OnboardingDef);
  if (o === undefined) return { onboarding: () => null, mine: () => null };
  let read = onboardingReads.get(app);
  if (read === undefined) {
    const items = spaceItemsOf(app);
    const found = () => onboardingIn(items(), app.space);
    const answered = () => (app.space.relations ?? []).filter((r) => r.rel === o.rel).map((r) => r.to.id);
    const things = createRead(app.world.changes, (ids: string) => app.world.things(JSON.parse(ids) as string[], 0), () => (answered().length === 0 ? null : [JSON.stringify(answered())]));
    read = {
      onboarding: found,
      mine: () => {
        const ob = found();
        return ob === null ? null : (answersIn((readyValue(things()) ?? []).filter((t) => t.owner?.id === app.me.id), ob.id).get(app.me.id) ?? null);
      },
    };
    onboardingReads.set(app, read);
  }
  return read;
};

/** The space's places the viewer's own onboarding answers leave out of what they see. */
const hiddenOf = (app: App, of: Of) => {
  const read = onboardingOf(app, of);
  return (): ReadonlySet<string> => {
    const ob = read.onboarding();
    return ob?.enabled !== true || isAdmin(app.space, app.me.id) ? new Set() : hiddenChannels(ob, read.mine());
  };
};

/** An icon as an element, for what the editor draws outside Solid; a meaning no set has draws nothing. */
const iconElementOf = (app: App) => (meaning: string): Element => app.editor.icon?.(meaning) ?? globalThis.document.createElement("span");

/** The page shown, when a page is shown. */
const shownPage = (app: App) => (): string | null => (app.shown?.typed?.kind === "page" ? app.shown.id : null);

/** Pages the viewer holds whose title holds `text`, those starting with it first. */
const pagesLike = (app: App) => async (text: string) => {
  const want = text.toLowerCase();
  const found = (await app.world.held("page", 0)).map((p) => ({ id: p.id, title: titleOf(p) })).filter((p) => p.title.toLowerCase().includes(want));
  return found.sort((a, b) => Number(!a.title.toLowerCase().startsWith(want)) - Number(!b.title.toLowerCase().startsWith(want)));
};

/** What writers in the space suggest: blocks after "/", pages after "[[", people and roles to mention, emoji by name, as the composition offers them. */
const suggestOf = (app: App, of: Of): Suggest[] => {
  const m = of(Mentions);
  const slash = of(SlashCommands);
  const linking = of(PageLinks);
  return [
    ...(slash === undefined ? [] : [slashSuggest(slash, { act: app.world.act, into: shownPage(app), linkTo: (id) => app.links.sub(id), go: app.go, icon: iconElementOf(app) })]),
    ...(linking === undefined ? [] : [pageLinkSuggest(linking, { pages: pagesLike(app), act: app.world.act, from: shownPage(app), linkTo: (id) => app.links.sub(id), icon: iconElementOf(app) })]),
    ...(m === undefined ? [] : [mentionSuggest(m, {
      people: async (prefix) => (await app.world.search({ text: prefix, filters: { kinds: ["being"] }, sort: "relevance", n: 6 })).hits.flatMap((h) => {
        const handle = h.thing.profile?.handle ?? "";
        return handle === "" ? [] : [{ handle, name: h.thing.name ?? "" }];
      }),
      roles: mentionableRoles(app, of),
    })]),
    ...(of(Emoji) === undefined ? [] : [emojiSuggest(customOf(app, of))]),
  ];
};

/** Labels from a place's list on its items: Reddit's post flair, a forum channel's tags. Its settings open by the prop they edit. */
export const Labels = module({ decode: decodeLabels, make: (o, app) => labels(o, { me: app.world.me, place: () => (o.in === "shown" ? app.shown : app.space), act: app.world.act, isOpen: () => openFor(app, `labels:${o.set}`) !== null, close: () => { app.open.set(null); }, icon: iconOf(app) }) });

/** The channel threads are of: what's shown, or, where that's a thread, its channel. */
const channelOf = (app: App): Thing | null => {
  const s = app.shown;
  if (s === null || !isThread(s)) return s;
  const parent = s.relations?.find((r) => r.rel === PARENT)?.to.id;
  return (app.space.contains ?? []).find((c) => c.id === parent) ?? null;
};

/** Where what's written in a thread is opened to: the space's writers, where the space is a place people write in. */
const openToOf = (app: App): string => (app.space.typed?.kind === "place" ? app.space.id : (app.shown?.id ?? app.space.id));

/** The thread open beside the list, read once per space drawn and shared by what acts on it. */
const threadReads = new WeakMap<App, () => Thing | null>();
const openThreadOf = (app: App): (() => Thing | null) => {
  let read = threadReads.get(app);
  if (read === undefined) {
    const loaded = createRead(app.world.changes, app.world.thing, () => {
      const id = app.panel.get();
      return id === null ? null : [id, 2];
    });
    read = () => (app.panel.get() === null ? null : readyValue(loaded()));
    threadReads.set(app, read);
  }
  return read;
};

/** The thread a thread's own tools act on, as their options say: the one open beside the list, or the one shown in full. */
const threadFor = (app: App, of: "open" | "shown"): (() => Thing | null) => (of === "open" ? openThreadOf(app) : () => (app.shown !== null && isThread(app.shown) ? app.shown : null));

export const ThreadStart = module({ decode: decodeThreadStart, make: (o, app, of) => threadStart(o, {
  changes: app.world.changes,
  thing: app.world.thing,
  act: app.world.act,
  editor: app.editor,
  opened: () => {
    const at = openFor(app, "thread-start");
    return at === null ? null : { starter: at.id === "" ? null : at.id };
  },
  close: () => { app.open.set(null); },
  channel: () => channelOf(app),
  openTo: () => openToOf(app),
  open: app.panel.set,
  choose: of(Labels) === undefined ? null : Chooser,
  drawItem: app.drawItem,
  icon: iconOf(app),
}) });

export const ThreadsBrowser = module({ decode: decodeThreadsBrowser, make: (o, app, of) => threadsBrowser(o, { changes: app.world.changes, backlinks: app.world.backlinks, shown: () => channelOf(app), me: app.world.me, now: Date.now, open: app.panel.set, start: of(ThreadStart) === undefined ? null : () => { app.open.set({ what: "thread-start", id: "", from: null }); }, icon: iconOf(app) }) });

export const ChannelThreads = module({ decode: none, make: () => channelThreads() });

export const LabelFilter = module({ decode: decodeLabelFilter, make: (o, app) => labelFilter(o, { place: () => app.shown ?? app.space, filter: app.filter }) });

export const SlashCommands = module({ decode: decodeSlashCommands, make: () => slashCommands() });

export const PageLinks = module({ decode: decodePageLinks, make: () => pageLinks() });

export const Mentions = module({ decode: decodeMentions, make: (o, app, of) => {
  const own = spaceRolesOf(app, of);
  return mentions(o, { myHandle: myHandle(app), myRoles: myRoles(app), shownRoles: () => own().map((r) => ({ word: r.key, name: r.name, colour: r.colour })) });
} });

export const Emoji = module({ decode: decodeEmoji, make: (o, app, of) => emoji(o, { custom: customOf(app, of) }) });

export const Pins = module({ decode: decodePins, make: (o, app) => pins(o, {
  changes: app.world.changes,
  things: app.world.things,
  shown: () => app.shown,
  act: app.world.act,
  isOpen: () => openFor(app, "pins") !== null,
  open: () => { opener(app, "pins")(app.shown?.id ?? app.space.id); },
  close: () => { if (openFor(app, "pins") !== null) app.open.set(null); },
  jump: jumpTo(app),
  icon: iconOf(app),
}) });

export const AuditLog = module({ decode: decodeAuditLog, make: () => auditLog() });

export const SpaceInvites = module({ decode: decodeSpaceInvites, make: () => spaceInvites() });

export const Reactions = module({ decode: decodeReactions, make: (o, app, of) => reactions(o, { act: app.world.act, who: of(WhoReacted) === undefined ? null : (item, prop, from) => { app.open.set({ what: "reactions", id: `${item.id} ${prop}`, from }); }, icon: iconOf(app), custom: customOf(app, of) }) });

export const PersonCard = module({ decode: none, make: (_o, app, of) => personCard(_o, {
  avatarOf: avatarOf(app, of),
  picture: app.world.picture,
  changes: app.world.changes,
  thing: app.world.thing,
  held: app.world.held,
  act: app.world.act,
  me: app.world.me,
  space: () => app.space,
  open: () => openFor(app, "person"),
  close: () => { app.open.set(null); },
  full: opener(app, "person-full"),
  goTo: (chat) => { app.go(app.links.sub(chat)); },
  icon: iconOf(app),
  presence: presenceOf(app, of),
}) });

export const WhoReacted = module({ decode: none, make: (_o, app, of) => whoReacted(_o, {
  avatarOf: avatarOf(app, of),
  changes: app.world.changes,
  markers: app.world.markers,
  open: () => {
    const o = openFor(app, "reactions");
    if (o === null) return null;
    const [item = "", prop = ""] = o.id.split(" ");
    return { item, prop };
  },
  close: () => { app.open.set(null); },
  person: (id) => {
    if (of(PersonCard) !== undefined) app.open.set({ what: "person", id, from: null });
    else app.open.set(null);
  },
  icon: iconOf(app),
}) });

/** Showing a person: their card where the composition has one, else their page on the site, if it has one. */
const person = (app: App, of: <O>(d: import("./compose.tsx").Def<O>) => O | undefined) => (id: string, from: From | null) => {
  if (of(PersonCard) !== undefined) {
    app.open.set({ what: "person", id, from });
    return;
  }
  const to = app.links.person(id);
  if (to !== null) app.go(to);
};

/** The being a handle or a name finds, as the viewer may read it. */
const findPerson = (app: App) => async (text: string): Promise<string | null> => (text === "" ? null : ((await app.world.search({ text: text.replace(/^@/, ""), filters: { kinds: ["being"] }, sort: "relevance", n: 1 })).hits[0]?.id ?? null));

export const ProfileEditor = module({ decode: decodeProfileEditor, make: (o, app) => profileEditor(o, { upload: uploadOf(app), picture: app.world.picture, changes: app.world.changes, thing: app.world.thing, backlinks: app.world.backlinks, findPerson: findPerson(app), act: app.world.act, me: app.world.me, isOpen: () => openFor(app, "edit-profile") !== null, close: () => { app.open.set(null); }, editLook: () => app.tools.editLook, icon: iconOf(app) }) });

export const ThreadPanel = module({ decode: none, make: (_o, app) => threadPanel(_o, { changes: app.world.changes, thing: app.world.thing, act: app.world.act, provide: app.provide, editor: app.editor, space: () => app.space, panel: app.panel, drawItem: app.drawItem, icon: iconOf(app) }) });

export const SpaceSettings = module({ decode: decodeSpaceSettings, make: (o, app, of) => spaceSettings(o, {
  upload: uploadOf(app),
  picture: app.world.picture,
  space: () => app.space,
  act: app.world.act,
  isOpen: () => openFor(app, "space-settings") !== null,
  close: () => { app.open.set(null); },
  editLook: () => app.tools.editLook,
  editLayout: () => app.tools.editLayout,
  more: () => of.all(Labels).filter((f, i, all) => all.findIndex((x) => x.set === f.set) === i).map((f) => ({ label: f.title, open: () => { opener(app, `labels:${f.set}`)(app.space.id); } })),
  sections: () => [
    ...of.all(Roles).map((r) => ({ label: r.title, draw: rolesSection(r, { roles: spaceRolesOf(app, of), space: () => app.space, act: app.world.act, avatarOf: avatarOf(app, of), nameOf: nameOf(app, of), icon: iconOf(app) }) })),
    ...of.all(Emoji).filter((e) => e.most > 0).map((e) => ({ label: e.title, draw: emojiSettings(e, { custom: customOf(app, of), space: () => app.space.id, act: app.world.act, icon: iconOf(app) }) })),
    ...of.all(SpaceInvites).map((v) => ({ label: v.title, draw: spaceInvitesSection(v, { changes: app.world.changes, invites: app.world.invites, revoke: app.world.revokeInvite, act: app.world.act, space: () => app.space.id, now: Date.now, icon: iconOf(app) }) })),
    ...of.all(AuditLog).map((a) => ({ label: a.title, draw: auditLogSection(a, { changes: app.world.changes, audit: app.world.audit, space: () => app.space.id, icon: iconOf(app) }) })),
  ],
  icon: iconOf(app),
}) });

export const ExportData = module({ decode: decodeExportData, make: () => exportData() });

/** The export reads through the page's own reads: the same endpoints a program's export uses (src/export.ts `httpExportApi`). */
const exportApiOf = (app: App): ExportApi => ({
  things: (ids, depth) => app.world.things(ids, depth),
  items: (scope) => app.world.items(scope, 0),
  held: (kind) => app.world.held(kind, 0),
  blob: async (scope, prop) => {
    const r = await fetch(app.world.blob(scope, prop));
    return r.ok ? new Uint8Array(await r.arrayBuffer()) : null;
  },
});

export const UserSettings = module({ decode: decodeUserSettings, make: (o, app, of) => userSettings(o, {
  more: () => {
    const exporting = of(ExportData);
    return exporting === undefined ? [] : [{ label: exporting.label, draw: () => <ExportPanel o={exporting} n={{ api: exportApiOf(app), me: () => ({ id: app.me.id, name: app.me.name }), icon: iconOf(app) }} /> }];
  }, upload: uploadOf(app), picture: app.world.picture, changes: app.world.changes, thing: app.world.thing, backlinks: app.world.backlinks, findPerson: findPerson(app), act: app.world.act, me: app.world.me, isOpen: () => openFor(app, "user-settings") !== null, close: () => { app.open.set(null); }, density: app.setting(o.density), icon: iconOf(app) }) });

/** The question the space's actions ask before going ahead, one per space drawn. */
const askers = new WeakMap<App, Asker>();
const askerOf = (app: App): Asker => {
  let a = askers.get(app);
  if (a === undefined) {
    a = createAsker();
    askers.set(app, a);
  }
  return a;
};

/**
 * How members are shown in the space drawn, by the profiles they present for it, read once per space
 * drawn and shared by the modules showing names. Made while modules are made, so the read lives as
 * long as they do, not as long as whichever item first asked.
 */
const profileReads = new WeakMap<App, () => Readonly<Record<string, Profile>>>();
const spaceProfilesOf = (app: App): (() => Readonly<Record<string, Profile>>) => {
  let read = profileReads.get(app);
  if (read === undefined) {
    const loaded = createRead(app.world.changes, app.world.profiles, () => [app.space.id]);
    read = () => readyValue(loaded()) ?? {};
    profileReads.set(app, read);
  }
  return read;
};

/** The name a space shows a person by: the one their profile for it gives, where the composition offers such profiles, else their own. */
const nameOf = (app: App, of: Of): ((who: { id: string; name: string }) => string) => {
  if (of(SpaceProfile) === undefined) return (who) => who.name;
  const profiles = spaceProfilesOf(app);
  return (who) => {
    const here = profiles()[who.id];
    return here?.here === true && here.name !== "" ? here.name : who.name;
  };
};

/**
 * Where a person's picture is served as the space drawn shows them: their profile's for it, where the
 * composition offers such profiles (a server avatar), else their own.
 */
const avatarOf = (app: App, of: Of): ((who: { id: string; avatar?: Picture }) => string | null) => {
  const profiles = of(SpaceProfile) === undefined ? null : spaceProfilesOf(app);
  return (who) => {
    const p = profiles?.()[who.id]?.avatar ?? who.avatar;
    return p === undefined ? null : app.world.picture(p);
  };
};

/** Where the picture a place is shown by is served, as the space drawn shows its people: one operation for every list of places. */
const placePictureOf = (app: App, of: Of): ((place: Thing) => string | null) => {
  const avatar = avatarOf(app, of);
  return (place) => placePicture(place, app.me.id, { picture: app.world.picture, avatarOf: avatar });
};

/** Uploading bytes as a thing's prop, for the parts that change pictures. */
const uploadOf = (app: App) => (scope: string, prop: string, file: Blob, progress: (sent: number, total: number) => void) => app.world.upload(scope, prop, file, progress);

/** The flair a person's profile for the space drawn gives them, with its colours, where the composition offers such profiles. */
const flairOf = (app: App, of: Of): ((who: { id: string }) => { text: string; colours: FlairColours | null } | null) => {
  if (of(SpaceProfile) === undefined) return () => null;
  const profiles = spaceProfilesOf(app);
  return (who) => {
    const p = profiles()[who.id];
    return p === undefined || p.flair === "" ? null : { text: p.flair, colours: p.flairColours ?? null };
  };
};

export const SpaceProfile = module({ decode: decodeSpaceProfile, make: (o, app, of) => {
  const profiles = spaceProfilesOf(app);
  const mine = createRead(app.world.changes, app.world.thing, () => {
    const here = profiles()[app.me.id];
    return here?.here === true && here.id !== null ? [here.id, 0] : null;
  });
  return spaceProfile(o, {
    space: () => ({ id: app.space.id, name: titleOf(app.space) }),
    me: app.world.me,
    mine: () => readyValue(mine()) ?? null,
    shownAs: () => {
      const general = myBeing(app)()?.profile?.avatar;
      return { name: nameOf(app, of)({ id: app.me.id, name: app.me.name }), avatar: avatarOf(app, of)(general === undefined ? { id: app.me.id } : { id: app.me.id, avatar: general }) };
    },
    upload: uploadOf(app),
    act: app.world.act,
    isOpen: () => openFor(app, "space-profile") !== null,
    open: () => { opener(app, "space-profile")(app.me.id); },
    close: () => { app.open.set(null); },
    icon: iconOf(app),
  });
} });

export const Confirm = module({ decode: none, make: (_o, app) => confirm(_o, { dialog: () => askerOf(app).Dialog() }) });

export const Moderation = module({ decode: decodeModeration, make: (o, app, of) => moderation(o, {
  members: () => beingsIn(app.space).filter((b) => b.id !== app.me.id && b.roles.some((r) => (MEMBERSHIP as readonly string[]).includes(r))),
  space: () => app.space.id,
  act: app.world.act,
  rolesOf: async (member) => beingsIn(await app.world.thing(app.space.id, 0)).find((b) => b.id === member)?.roles ?? [],
  confirm: of(Confirm) === undefined ? null : (q) => askerOf(app).ask(q),
  name: () => titleOf(app.space),
  isOpen: () => openFor(app, "moderation") !== null,
  close: () => { app.open.set(null); },
  icon: iconOf(app),
}) });

export const Invite = module({ decode: none, make: (_o, app) => invite(_o, { invite: () => app.world.invite(app.space.id), name: () => titleOf(app.space), isOpen: () => openFor(app, "invite") !== null, close: () => { app.open.set(null); }, icon: iconOf(app) }) });

/** Players and an arrangement lent to `attachments`, and a part lent to the composer; none draws anything of its own. */
export const Video = module({ decode: decodeVideo, make: () => ({}) });
export const Voice = module({ decode: decodeVoice, make: () => ({}) });
export const Carousel = module({ decode: decodeCarousel, make: () => ({}) });

/** One of the viewer's own places, by which. */
const ownPlace = (app: App) => (place: "posts" | "gallery"): string | null => {
  if (place === "posts") return app.me.posts;
  const b = myBeing(app)()?.typed;
  return b?.kind === "being" ? b.gallery : null;
};

/** An item as a grid tiles it: its first picture or video (a video by the frame that stands for it), and how many it holds. */
const tiledOf = (app: App) => (item: Thing): { src: string | null; type: string | null; count: number } => {
  const t = item.typed;
  if (t?.kind !== "message") return { src: null, type: null, count: 0 };
  const media = shownOf(item).filter(visual);
  const count = media.length + (t.image === null ? 0 : 1);
  if (t.image !== null) return { src: app.world.blob(item.id, "image"), type: t.image.type, count };
  const first = media[0];
  if (first === undefined) return { src: null, type: null, count };
  const src = !first.ready ? null : first.type.startsWith("image/") ? app.world.blob(item.id, first.prop) : first.poster === null ? null : app.world.blob(item.id, first.poster);
  return { src, type: first.type, count };
};

export const Poll = module({ decode: decodePoll, make: (o, app) => poll(o, { changes: app.world.changes, voters: (item, prop, before) => app.world.markers(item, prop, before), act: app.world.act, me: app.world.me, icon: iconOf(app) }) });

export const Composer = module({ decode: decodeComposer, make: (o, app, of) => composer(o, {
  act: app.world.act,
  provide: app.provide,
  editor: app.editor,
  space: () => app.space,
  into: () => app.shown?.id ?? null,
  name: () => (app.shown === null ? "" : app.shown.kind === "place.channel" ? `#${app.shown.typed?.kind === "place" ? app.shown.typed.name : ""}` : (app.shown.typed?.kind === "place" && app.shown.typed.name !== "" ? app.shown.typed.name : beingsIn(app.shown).filter((b) => b.id !== app.me.id).map((b) => b.name).join(", "))),
  own: ownPlace(app),
  focused: () => app.focus !== null,
  keyed: of(Feed)?.keys === true,
  replying: app.replying,
  changes: app.world.changes,
  thing: app.world.thing,
  me: () => {
    const avatar = myBeing(app)()?.profile?.avatar;
    return avatar === undefined ? { id: app.me.id, name: app.me.name } : { id: app.me.id, name: app.me.name, avatar };
  },
  avatarOf: avatarOf(app, of),
  isOpen: () => openFor(app, "compose") !== null,
  close: () => { app.open.set(null); },
  suggest: suggestOf(app, of),
  icon: iconOf(app),
  upload: (scope, prop, file, progress) => app.world.upload(scope, prop, file, progress),
  probe,
  parts: [...of.all(Poll).slice(0, 1).map((p) => () => pollPart(p, { icon: iconOf(app) })), ...of.all(Voice).slice(0, 1).map((v) => () => voicePart(v, { record, icon: iconOf(app) }))],
  typing: typingOf(app, of),
}) });

export const Feed = module({ decode: decodeFeed, make: (o, app, of) => {
  const sorting = of(Sort);
  const liking = of(Reactions);
  return feed(o, {
    changes: app.world.changes,
    thing: app.world.thing,
    source: sourceOf(app, of, o),
    page: app.world.page,
    things: app.world.things,
    provide: app.provide,
    go: app.go,
    mine: () => app.me,
    shown: () => app.shown,
    focus: () => app.focus,
    order: () => (sorting === undefined ? o.order : (app.order.get() ?? sorting.choices[0] ?? o.order)),
    like: liking === undefined ? null : (oneValue(liking, { act: app.world.act })?.toggle ?? null),
    linkTo: (id) => app.links.focus(id),
    up: () => app.links.up(),
    only: app.tab.get,
    keep: () => {
      const f = of(LabelFilter) === undefined ? null : app.filter.get();
      return f === null ? null : (t: Thing) => carried(t, f.prop).some((v) => f.values.includes(v));
    },
    drawItem: app.drawItem,
    motion: app.motion,
    reached: of(Unreads) === undefined ? null : readStateOf(app).reached,
    startAt: of(Unreads) === undefined ? null : async (place) => (await readStateOf(app).opened(place))?.first?.item ?? null,
    say: (t) => { speak(`${nameOf(app, of)(owner(t))}: ${textOf(t)}`); },
  });
} });

/** Where a place lies, in words: a channel with its server ("#general · pond people"), a conversation by who's in it. */
const placeName = (app: App) => (place: Thing): string => {
  const name = place.typed?.kind === "place" ? place.typed.name : titleOf(place);
  if (place.kind === "place.channel") return app.space.kind === "place.server" && (app.space.contains ?? []).some((c) => c.id === place.id) ? `#${name} · ${titleOf(app.space)}` : `#${name}`;
  if (name !== "" && place.kind !== "place.chat") return name;
  const others = beingsIn(place).filter((b) => b.id !== app.me.id).map((b) => b.name);
  return name !== "" ? name : others.length > 0 ? others.join(", ") : "a conversation";
};

/** The viewer's setting saying when they last looked at their notifications (ms). */
const SEEN = "notify.seen";

/** How many notices came since the viewer last looked, read once per space drawn, where something shows the count. */
const badgeOf = (app: App, wanted: boolean, within: readonly string[], heard: readonly string[]): ((name: string) => number) => {
  if (!wanted) return () => 0;
  const loaded = createRead(app.world.changes, app.world.notices, () => [JSON.stringify(heard), JSON.stringify(within), 60]);
  return (name) => (name === "notifications" ? unseen(readyValue(loaded())?.notices ?? [], app.setting(SEEN).get()) : 0);
};

/** The viewer's saved container, read once per space drawn and shared by every button and list. */
const savedReads = new WeakMap<App, () => Thing | null>();
const savedOf = (app: App): (() => Thing | null) => {
  let read = savedReads.get(app);
  if (read === undefined) {
    const loaded = createRead(app.world.changes, app.world.thing, () => {
      const id = app.setting("saved").get();
      return typeof id === "string" ? [id, 2] : null;
    });
    read = () => readyValue(loaded());
    savedReads.set(app, read);
  }
  return read;
};

/** The bytes of a blob as the viewer may read them, through the same endpoint any program reads them by; null when they may not. */
const blobOf = (app: App) => async (scope: string, prop: string): Promise<Blob | null> => {
  try {
    const r = await fetch(app.world.blob(scope, prop));
    return r.ok ? await r.blob() : null;
  } catch {
    return null;
  }
};

/** An item's first picture: its image, else its first attached picture or the frame standing for its first video, once they've arrived. */
const pictureOf = (app: App) => (item: Thing): string | null => tiledOf(app)(item).src;

/* --- Following: one relation read by the button, counts, suggestions, notices and feeds of every site. --- */

/** Following as the composition's `following` entry says; without one, following people through their posts. */
const followingOf = (of: Of): FollowingOptions => of(Following) ?? decodeFollowing({});

/** The person whose space is shown, where it's a person's and not the viewer's. */
const shownPerson = (app: App): { id: string; name: string } | null => (app.space.kind === "being" && app.space.id !== app.me.id ? { id: app.space.id, name: titleOf(app.space) } : null);

/** Things by their ids joined with spaces, one function per world so answers are kept between the parts that ask. */
const joinedReads = new WeakMap<World, (joined: string, depth: number) => Promise<Thing[]>>();
const thingsJoinedOf = (app: App): ((joined: string, depth: number) => Promise<Thing[]>) => {
  const w = app.world;
  let read = joinedReads.get(w);
  if (read === undefined) {
    read = (joined, depth) => w.things(joined.split(" "), depth);
    joinedReads.set(w, read);
  }
  return read;
};

const followingNeedsOf = new WeakMap<App, FollowingNeeds>();
const followingNeeds = (app: App, of: Of): FollowingNeeds => {
  let n = followingNeedsOf.get(app);
  if (n === undefined) {
    n = {
      changes: app.world.changes,
      thing: app.world.thing,
      things: thingsJoinedOf(app),
      backlinks: app.world.backlinks,
      act: app.world.act,
      me: app.world.me,
      mine: () => app.me.follows,
      shown: () => shownPerson(app),
      placeOpen: () => app.shown !== null,
      find: async (text) => {
        const hit = text === "" ? undefined : (await app.world.search({ text: text.replace(/^@/, ""), filters: { kinds: ["being"] }, sort: "relevance", n: 1 })).hits[0];
        const shownAs = hit?.thing.profile?.name ?? "";
        return hit === undefined ? null : { id: hit.id, name: shownAs === "" ? (hit.thing.name ?? "") : shownAs };
      },
      message: async (who) => {
        const made = await conversationWith(app, who);
        if (made.ok) app.go(app.links.sub(made.chat));
        return made.ok ? { ok: true } : made;
      },
      confirm: of(Confirm) === undefined ? null : (q) => askerOf(app).ask(q),
      setting: app.setting,
      person: (id) => app.links.person(id),
      avatarOf: avatarOf(app, of),
      icon: iconOf(app),
    };
    followingNeedsOf.set(app, n);
  }
  return n;
};

/** The site's follow button for one person, for every part that offers to follow. */
const followButton = (app: App, of: Of) => (who: { id: string; name: string }) => <FollowButton o={followingOf(of)} n={followingNeeds(app, of)} who={who.id} name={who.name} />;

/** Reads of the newest items across what something relates to, one function per world so a feed drawn again has its answer at once. */
const acrossReads = new WeakMap<World, (key: string, depth: number) => Promise<Thing[]>>();
const acrossOf = (app: App): ((key: string, depth: number) => Promise<Thing[]>) => {
  const w = app.world;
  let read = acrossReads.get(w);
  if (read === undefined) {
    read = readAcross(w.across);
    acrossReads.set(w, read);
  }
  return read;
};

/** Every held container of a kind's messages, one read per world. */
const heldReads = new WeakMap<World, (kind: string, depth: number) => Promise<Thing[]>>();
const heldMessagesOf = (app: App): ((kind: string, depth: number) => Promise<Thing[]>) => {
  const w = app.world;
  let read = heldReads.get(w);
  if (read === undefined) {
    read = async (kind, depth) => (await w.held(kind, depth)).flatMap(messages);
    heldReads.set(w, read);
  }
  return read;
};

/** The source a feed's `source` option names: what's shown, what the viewer follows as the composition's following says, every held container of a kind, or one a part of the composition brings (the list shown, from `lists`). */
const sourceOf = (app: App, of: Of, o: FeedOptions): FeedSource => {
  if (o.source === "list") {
    const l = of(Lists) ?? decodeLists({});
    return {
      read: acrossOf(app),
      ask: () => {
        const key = listKey(l, app.space);
        return key === null ? null : { key, container: null };
      },
    };
  }
  if (o.source === "followed") {
    const f = followingOf(of);
    return { read: acrossOf(app), ask: () => ({ key: followedKey(f, app.me.follows, app.me.id), container: null }) };
  }
  if (o.source === "held") return { read: heldMessagesOf(app), ask: () => ({ key: o.kinds[0] ?? "", container: null }) };
  return {
    read: app.world.items,
    ask: () => {
      const s = app.shown;
      return s === null ? null : { key: s.id, container: s.id };
    },
  };
};

export const Following = module({ decode: decodeFollowing, make: (o, app, of) => following(o, followingNeeds(app, of)) });

export const Lists = module({ decode: decodeLists, make: (o, app) => lists(o, {
  changes: app.world.changes,
  thing: app.world.thing,
  act: app.world.act,
  me: app.world.me,
  mine: () => placeOf(myBeing(app)(), "lists"),
  space: () => app.space,
  adding: () => (openFor(app, "lists") === null ? null : shownPerson(app)),
  close: () => { app.open.set(null); },
  linkTo: (id) => app.links.sub(id),
  go: app.go,
  icon: iconOf(app),
}) });

/** The items of what's shown, in the gallery's order, read once per space drawn for the modal to step through. */
const amongReads = new WeakMap<App, () => readonly string[]>();
const amongOf = (app: App): (() => readonly string[]) => {
  let read = amongReads.get(app);
  if (read === undefined) {
    const loaded = createRead(app.world.changes, app.world.items, () => (app.shown === null ? null : [app.shown.id, 0]));
    read = () => galleryItems(readyValue(loaded()) ?? []).map((t) => t.id);
    amongReads.set(app, read);
  }
  return read;
};

/* --- Read state, typing and presence: each module's shared reads, one per space drawn, and its entries. --- */

/** The viewer's read state, made once per space drawn and shared by what moves or shows it. */
const readStates = new WeakMap<App, ReadState>();
const readStateOf = (app: App): ReadState => {
  let s = readStates.get(app);
  if (s === undefined) {
    s = createReadState({ unreads: app.world.unreads, keep: app.keep });
    readStates.set(app, s);
  }
  return s;
};

export const Unreads = module({ decode: decodeUnreads, make: (o, app) => unreads(o, {
  changes: app.world.changes,
  state: readStateOf(app),
  shown: () => app.shown,
  places: () => (app.space.contains ?? []).filter((c) => c.kind?.startsWith("place.") === true).map((c) => c.id),
  busy: () => app.open.get() !== null || app.replying.get() !== null || app.editing.get() !== null || app.panel.get() !== null,
  provide: app.provide,
  icon: iconOf(app),
}) });

/** What a list of places is handed to show what's unread in them, where the composition keeps read state. */
const unreadCounts = (app: App, of: Of) => (of(Unreads) === undefined ? null : (scopes: string, kinds = "[]") => app.world.unreads(scopes, kinds));

/** The name a person is shown by in the space drawn, by id, from the people in it and what's shown. */
const nameById = (app: App, of: Of) => {
  const named = nameOf(app, of);
  return (id: string): string => {
    const b = [...beingsIn(app.space), ...(app.shown === null ? [] : beingsIn(app.shown))].find((x) => x.id === id);
    return b === undefined ? "Someone" : named(b);
  };
};

export const Typing = module({ decode: decodeTyping, make: (o, app, of) => typing(o, { signalChanges: app.world.signalChanges, signals: app.world.signals, shown: () => app.shown, me: app.world.me, nameOf: nameById(app, of) }) });

/** What a composer is handed to say the viewer is typing, one per space drawn, where the composition shows typing. */
const typingSenders = new WeakMap<App, (place: string, text: string) => void>();
const typingOf = (app: App, of: Of): ((place: string, text: string) => void) | null => {
  const o = of(Typing);
  if (o === undefined) return null;
  let s = typingSenders.get(app);
  if (s === undefined) {
    s = typingSender(o, { signal: (scope, payload) => app.world.signal(scope, payload) });
    typingSenders.set(app, s);
  }
  return s;
};

/** Input from the viewer anywhere on the page. */
const activity = (listener: () => void): (() => void) => {
  const events = ["pointerdown", "keydown", "wheel"] as const;
  for (const e of events) globalThis.document.addEventListener(e, listener, { passive: true });
  return () => {
    for (const e of events) globalThis.document.removeEventListener(e, listener);
  };
};

const PRESENCE = "presence";

/** The scope an audience of the viewer's status stands for in the space drawn. */
const audienceOf = (app: App) => (to: Audience): string | null => (to === "me" ? app.me.id : to === "space" ? app.space.id : (app.shown?.id ?? null));

export const Presence = module({ decode: decodePresence, make: (o, app) => presence(o, { audience: audienceOf(app), chosen: () => app.setting(PRESENCE).get(), signal: (scope, payload) => app.world.signal(scope, payload), activity }) });

/**
 * Each shown person's status, from the signals the viewer hears: one read per space drawn, of the
 * beings of everyone in the space, what's shown, the viewer and an open card, and of the space and
 * what's shown where the composition says statuses to them.
 */
const presenceReads = new WeakMap<App, (id: string) => Status>();
const presenceOf = (app: App, of: Of): ((id: string) => Status) | null => {
  if (of(Presence) === undefined) return null;
  let read = presenceReads.get(app);
  if (read === undefined) {
    const loaded = createRead(app.world.signalChanges, app.world.signals, () => {
      const card = openFor(app, "person")?.id;
      const heard = of.all(Presence).flatMap((p) => p.to.filter((to) => to !== "me").flatMap((to) => audienceOf(app)(to) ?? []));
      const ids = new Set([app.me.id, ...beingsIn(app.space).map((b) => b.id), ...(app.shown === null ? [] : beingsIn(app.shown).map((b) => b.id)), ...(card === undefined ? [] : [card]), ...heard]);
      return [[...ids].sort().join(",")] as const;
    });
    read = (id) => statusOf(Object.values(readyValue(loaded()) ?? {}).flat(), id);
    presenceReads.set(app, read);
  }
  return read;
};

/** The viewer's status for the user panel: as they chose it, or as their signals say (idle) where they're seen. */
const myStatus = (app: App, of: Of) => {
  const o = of(Presence);
  const status = presenceOf(app, of);
  if (o === undefined || status === null) return null;
  const chosen = () => {
    const c = app.setting(PRESENCE).get();
    return typeof c === "string" ? c : "online";
  };
  return {
    shown: () => (chosen() === "invisible" ? "offline" : status(app.me.id) === "offline" ? chosen() : status(app.me.id)),
    chosen,
    choices: o.choices,
    choose: (s: string) => app.setting(PRESENCE).set(s),
  };
};

/** The conversation the viewer has with one person alone, made first where there's none. */
const conversationWith = async (app: App, to: string): Promise<{ ok: true; chat: string } | { ok: false; reason: string }> => {
  const me = app.me.id;
  const chats = await app.world.held("place.chat", 2);
  const alone = chats.find((c) => {
    const people = beingsIn(c).map((b) => b.id);
    return people.length === 2 && people.includes(me) && people.includes(to);
  });
  if (alone !== undefined) return { ok: true, chat: alone.id };
  const made = await app.world.act(make("place.chat", { props: { name: "" }, readers: [to], writers: [me, to] }));
  if (!made.ok) return made;
  return made.made === undefined ? { ok: false, reason: "the conversation wasn't made" } : { ok: true, chat: made.made };
};

/**
 * Writing to one person about one of their things (a story): in the conversation the viewer has with
 * them alone, made first where there's none. The message answers the thing (`replyTo`).
 */
const answerPrivately = (app: App) => async (to: string, about: Thing, text: string): Promise<Outcome> => {
  const c = await conversationWith(app, to);
  return c.ok ? app.world.act(say(c.chat, text, { openTo: c.chat, props: { replyTo: about.id } })) : c;
};
const PostModal = module({ decode: none, make: (_o, app) => postModal(_o, {
  changes: app.world.changes,
  thing: app.world.thing,
  open: () => openFor(app, "post")?.id ?? null,
  among: amongOf(app),
  go: (id) => { app.open.set({ what: "post", id, from: null }); },
  close: () => { app.open.set(null); },
  drawItem: app.drawItem,
  icon: iconOf(app),
}) });

/** A composition a channel can carry as its own, by its name among the inner compositions. */
const innerComposition = (name: string): Json | null => (Object.hasOwn(INNER, name) ? encodeComposition(INNER[name as keyof typeof INNER]) : null);

export const CreateChannel = module({ decode: decodeCreateChannel, make: (o, app) => createChannel(o, {
  space: () => app.space,
  act: app.world.act,
  bytes: blobOf(app),
  attach: (scope, prop, bytes) => app.world.upload(scope, prop, bytes, () => undefined),
  composition: innerComposition,
  opened: () => {
    const at = openFor(app, "create-channel");
    return at === null ? null : { list: at.id };
  },
  close: () => { app.open.set(null); },
  goTo: (channel) => { app.go(app.links.sub(channel)); },
  icon: iconOf(app),
}) });

/** Opening the create-channel dialog from `list` (a channel list's name, or none), where the composition has it. */
const createChannelOf = (app: App, of: Of): ((list: string) => void) | null => (of(CreateChannel) === undefined ? null : (list) => { app.open.set({ what: "create-channel", id: list, from: null }); });

export const Channels = module({ decode: decodeChannels, target: channelTarget, make: (o, app, of) => {
  const under = { changes: app.world.changes, backlinks: app.world.backlinks, me: app.world.me, shown: () => app.shown?.id ?? null, linkTo: (id: string) => app.links.sub(id), now: Date.now, icon: iconOf(app) };
  return channels(o, { avatarOf: avatarOf(app, of), pictureOf: placePictureOf(app, of), changes: app.world.changes, held: app.world.held, act: app.world.act, me: app.world.me, provide: app.provide, go: app.go, space: () => app.space, shown: () => app.shown?.id ?? null, linkTo: (id) => app.links.sub(id), icon: iconOf(app), under: of(ChannelThreads) === undefined ? null : (c) => <ThreadsUnder n={under} channel={c} />, unreads: unreadCounts(app, of), add: createChannelOf(app, of), hidden: hiddenOf(app, of) });
} });

/** The icon a place is marked by wherever it's named, as the space's channel list marks it; none where the space has no list. */
const placeMarkOf = (of: Of) => (place: Thing): string | null => {
  const c = of(Channels);
  return c === undefined ? null : channelIcon(c, place);
};
const FollowInto = module({ decode: decodeFollow, make: (o, app) => follow(o, { changes: app.world.changes, held: app.world.held, things: app.world.things, items: app.world.items, act: app.world.act, me: app.world.me, shown: () => app.shown, space: () => app.space, isOpen: () => openFor(app, "follow") !== null, open: () => { app.open.set({ what: "follow", id: app.shown?.id ?? "", from: null }); }, close: () => { app.open.set(null); }, icon: iconOf(app) }) });

export const MODULES: Table = {
  unreads: Unreads,
  typing: Typing,
  presence: Presence,
  // Threads, forum channels and labels (Round 20). `post-flair` is labels by its earlier name.
  "post-flair": Labels,
  labels: Labels,
  "label-filter": LabelFilter,
  choice: module({ decode: decodeChoice, make: (o, app) => choice(o, { setting: app.setting(o.setting), icon: iconOf(app) }) }),
  "thread-summary": module({ decode: decodeThreadSummary, make: (o, app) => threadSummary(o, { open: app.panel.set, all: null, picture: pictureOf(app), icon: iconOf(app) }) }),
  "thread-start": ThreadStart,
  "thread-view": module({ decode: decodeThreadView, make: (o, app, of) => threadView(o, { changes: app.world.changes, thing: app.world.thing, act: app.world.act, provide: app.provide, editor: app.editor, panel: app.panel, openTo: () => openToOf(app), linkTo: (id) => app.links.sub(id), suggest: suggestOf(app, of), drawItem: app.drawItem, icon: iconOf(app) }) }),
  "thread-join": module({ decode: decodeThreadJoin, make: (o, app) => threadJoin(o, { changes: app.world.changes, markers: app.world.markers, thread: threadFor(app, o.of), me: app.world.me, act: app.world.act, icon: iconOf(app) }) }),
  "thread-archive": module({ decode: decodeThreadArchive, make: (o, app) => threadArchive(o, { thread: threadFor(app, o.of), act: app.world.act, now: Date.now, icon: iconOf(app) }) }),
  "threads-browser": ThreadsBrowser,
  "channel-threads": ChannelThreads,
  gallery: module({ decode: decodeGallery, make: (o, app) => gallery(o, { changes: app.world.changes, items: app.world.items, shown: () => app.shown, tiled: tiledOf(app), tab: app.tab.get, open: (id) => { app.open.set({ what: "post", id, from: null }); }, icon: iconOf(app) }) }),
  "post-modal": PostModal,
  saved: module({ decode: decodeSaved, make: (o, app) => saved(o, { changes: app.world.changes, thing: app.world.thing, things: app.world.things, act: app.world.act, setting: app.setting("saved"), container: savedOf(app), drawItem: app.drawItem, icon: iconOf(app) }) }),
  "person-actions": module({ decode: decodePersonActions, make: (o, app, of) => personActions(o, {
    me: app.world.me,
    shownPerson: () => (app.space.kind === "being" && app.space.id !== app.me.id ? { id: app.space.id, name: app.space.name ?? "" } : null),
    setting: app.setting,
    restricted: () => (myBeing(app)()?.relations ?? []).filter((r) => r.rel === "restricts").map((r) => r.to.id),
    personMore: (who) => of.all(Lists).filter((l) => l.part === "dialog").slice(0, 1).map((l) => ({ label: l.entry.replaceAll("{name}", who.name), run: () => { app.open.set({ what: "lists", id: who.id, from: null }); return Promise.resolve({ ok: true as const }); } })),
    places: myPlaces(app),
    act: app.world.act,
    more: (() => {
      const p = of(Pins);
      const entry = p === undefined ? null : pinning(p, { act: app.world.act, shown: () => app.shown });
      return (item: Thing) => {
        const e = entry?.(item) ?? null;
        return e === null ? [] : [e];
      };
    })(),
    icon: iconOf(app),
  }) }),
  muted: module({ decode: decodeMuted, make: (o) => muted(o) }),
  notifications: module({ decode: decodeNotifications, make: (o, app, of) => {
    const u = of(Unreads);
    const unreadDraw = u === undefined ? null : unreadsList(u, { changes: app.world.changes, state: readStateOf(app), items: app.world.items, placeName: placeName(app), linkTo: (id) => app.links.sub(id), drawItem: app.drawItem, icon: iconOf(app) });
    const f = followingOf(of);
    const requests = createRequests(f, followingNeeds(app, of));
    const requestsDraw = () => <FollowRequests o={f} n={followingNeeds(app, of)} />;
    return notifications(o, {
      avatarOf: avatarOf(app, of),
      changes: app.world.changes,
      notices: app.world.notices,
      thing: app.world.thing,
      seen: app.setting(SEEN),
      drawItem: app.drawItem,
      linkTo: (id) => app.links.focus(id),
      icon: iconOf(app),
      follow: followButton(app, of),
      pending: (by) => requests.list().some((r) => r.id === by),
      person: (id) => app.links.person(id),
      picture: pictureOf(app),
      lists: (name) => (name === "unreads" ? unreadDraw : name === "follow-requests" ? requestsDraw : null),
    });
  } }),
  "notify-settings": module({ decode: decodeNotifySettings, make: (o, app) => notifySettings(o, { setting: app.setting("notify"), mutes: app.setting("notify.mute"), now: Date.now, space: () => ({ id: app.space.id, name: titleOf(app.space) }), shown: () => (app.shown === null ? null : { id: app.shown.id, name: placeName(app)(app.shown) }), icon: iconOf(app) }) }),
  mentions: Mentions,
  emoji: Emoji,
  "share-to": module({ decode: decodeShareTo, make: (o, app, of) => shareTo(o, { changes: app.world.changes, held: app.world.held, thing: app.world.thing, act: app.world.act, bytes: blobOf(app), attach: (scope, prop, bytes) => app.world.upload(scope, prop, bytes, () => undefined), sharing: () => openFor(app, "share-to")?.id ?? null, open: (item) => { app.open.set({ what: "share-to", id: item, from: null }); }, close: () => { app.open.set(null); }, here: () => app.shown, placeName: placeName(app), pictureOf: placePictureOf(app, of), icon: iconOf(app) }) }),
  poll: Poll,
  events: module({ decode: decodeEvents, make: (o, app) => events(o, {
    changes: app.world.changes,
    items: app.world.items,
    thing: app.world.thing,
    space: () => ({ id: app.space.id, places: (app.space.contains ?? []).map((c) => ({ id: c.id, name: titleOf(c), kind: c.kind ?? "" })) }),
    act: app.world.act,
    upload: (scope, prop, file, progress) => app.world.upload(scope, prop, file, progress),
    blob: app.world.blob,
    voters: (item, prop) => app.world.markers(item, prop),
    link: () => new URL(app.links.space(app.space.id), location.href).href,
    me: app.world.me,
    icon: iconOf(app),
  }) }),
  publish: module({ decode: decodePublish, make: (o, app, of) => publish(o, { shown: () => app.shown, me: app.world.me, act: app.world.act, confirm: of(Confirm) === undefined ? null : (q) => askerOf(app).ask(q), icon: iconOf(app) }) }),
  // Discord's announcement follow; `follow` is its earlier name.
  "follow-into": FollowInto,
  follow: FollowInto,
  following: Following,
  lists: Lists,
  "notify-from": module({ decode: decodeNotifyFrom, make: (o, app) => notifyFrom(o, { setting: app.setting("notify.from") }) }),
  provenance: module({ decode: decodeProvenance, make: (o, app) => provenance(o, { changes: app.world.changes, thing: app.world.thing, reveal: app.reveal, icon: iconOf(app) }) }),
  spaces: module({ decode: decodeSpaces, make: (o, app, of) => spaces(o, { changes: app.world.changes, held: app.world.held, space: () => app.space, me: () => app.me.id, linkTo: (id) => app.links.space(id), logo: () => app.logo(), pictureOf: placePictureOf(app, of), unreads: unreadCounts(app, of) }) }),
  "create-space": module({ decode: decodeCreateSpace, make: (o, app) => createSpace(o, { act: app.world.act, myName: () => app.me.name, goTo: (id) => { app.go(app.links.space(id)); }, icon: iconOf(app) }) }),
  "space-menu": module({ decode: none, make: (o, app, of) => spaceMenu(o, { space: () => app.space, owns: () => owns(app) && of(SpaceSettings) !== undefined, settings: () => { opener(app, "space-settings")(app.space.id); }, invite: () => (of(Invite) !== undefined && mayInvite(app) ? () => { opener(app, "invite")(app.space.id); } : null), removePeople: () => (of(Moderation) !== undefined && mayInvite(app) ? () => { opener(app, "moderation")(app.space.id); } : null), profile: () => (of(SpaceProfile) === undefined ? null : () => { opener(app, "space-profile")(app.me.id); }), createChannel: () => { const open = createChannelOf(app, of); return open === null ? null : () => { open(""); }; }, icon: iconOf(app) }) }),
  "create-channel": CreateChannel,
  channels: Channels,
  "user-panel": module({ decode: none, make: (_o, app, of) => userPanel(_o, { avatarOf: avatarOf(app, of), changes: app.world.changes, thing: app.world.thing, me: app.world.me, settings: () => { if (of(UserSettings) !== undefined) opener(app, "user-settings")(app.me.id); }, status: myStatus(app, of), icon: iconOf(app) }) }),
  title: module({ decode: decodeTitle, make: (o, app, of) => title(o, { shown: () => app.shown, me: app.world.me, act: app.world.act, mark: placeMarkOf(of), icon: iconOf(app) }) }),
  toggle: module({ decode: decodeToggle, make: (o, app) => toggle(o, { setting: app.setting(o.setting), icon: iconOf(app) }) }),
  "skip-link": module({ decode: decodeSkipLink, make: (o) => skipLink(o) }),
  profile: module({ decode: decodeProfile, target: profileTarget, make: (o, app, of) => profile(o, {
    avatarOf: avatarOf(app, of),
    picture: app.world.picture,
    me: app.world.me,
    space: () => app.space,
    shown: () => app.shown,
    follow: followButton(app, of),
    counts: (who) => createCounts(followingOf(of), followingNeeds(app, of), who),
    tab: app.tab,
    edit: () => { if (of(ProfileEditor) !== undefined) opener(app, "edit-profile")(app.me.id); },
    back: () => app.links.named("home"),
    icon: iconOf(app),
  }) }),
  "profile-editor": ProfileEditor,
  feed: Feed,
  sort: Sort,
  composer: Composer,
  avatar: module({ decode: decodeAvatar, make: (o, app, of) => avatar(o, { person: person(app, of), avatarOf: avatarOf(app, of) }) }),
  byline: module({ decode: decodeByline, make: (o, app, of) => byline(o, { linkTo: (id) => app.links.focus(id), person: person(app, of), nameOf: nameOf(app, of), flairOf: flairOf(app, of), avatarOf: avatarOf(app, of), colourOf: roleColourOf(app, of) }) }),
  heading: module({ decode: none, make: (o, app) => heading(o, { focus: () => app.focus, linkTo: (id) => app.links.focus(id) }) }),
  reactions: Reactions,
  "who-reacted": WhoReacted,
  "day-divider": module({ decode: none, make: () => dayDivider() }),
  "reply-preview": module({ decode: none, make: (_o, app, of) => replyPreview(_o, { changes: app.world.changes, thing: app.world.thing, reveal: app.reveal, avatarOf: avatarOf(app, of) }) }),
  "item-tools": module({ decode: decodeItemTools, make: (o, app, of) => {
    const r = of(Reactions);
    const c = of(Composer);
    return itemTools(o, {
      reacting: r === undefined || r.values.length < 2 ? null : { ...reacting(r, { act: app.world.act }), prop: r.prop },
      custom: customOf(app, of),
      reply: c?.replies === true ? app.replying.set : null,
      thread: of(ThreadPanel) !== undefined ? app.panel.set : of(ThreadStart) !== undefined ? (id) => { app.open.set({ what: "thread-start", id, from: null }); } : null,
      icon: iconOf(app),
    });
  } }),
  thread: module({ decode: decodeThread, make: (o, app, of) => thread(o, {
    changes: app.world.changes,
    thing: app.world.thing,
    act: app.world.act,
    editor: app.editor,
    space: () => app.space,
    focus: () => app.focus,
    panel: app.panel,
    linkTo: (id) => app.links.focus(id),
    open: of(PostModal) === undefined ? null : (id) => { app.open.set({ what: "post", id, from: null }); },
    drawItem: app.drawItem,
    enter: of(Composer)?.enter ?? "newline",
    replyOrder: of(Sort) === undefined ? "oldest" : "top",
    icon: iconOf(app),
  }) }),
  "thread-panel": ThreadPanel,
  repost: module({ decode: decodeRepost, make: (o, app) => repost(o, { act: app.world.act, editor: app.editor, posts: () => app.me.posts, icon: iconOf(app) }) }),
  quote: module({ decode: none, make: (_o, app) => quote(_o, { changes: app.world.changes, thing: app.world.thing, drawItem: app.drawItem }) }),
  "included-by": module({ decode: decodeIncludedBy, make: (o, app, of) => includedBy(o, { person: (id) => { person(app, of)(id, null); }, icon: iconOf(app) }) }),
  media: module({ decode: none, make: (o, app, of) => {
    const liking = of(Reactions);
    return media(o, { blob: app.world.blob, activate: liking === undefined ? null : (oneValue(liking, { act: app.world.act })?.set ?? null) });
  } }),
  embeds: module({ decode: none, make: (o, app) => embeds(o, { act: app.world.act, me: app.world.me }) }),
  attachments: module({ decode: decodeAttachments, make: (o, app, of) => attachments(o, {
    file: (item, prop, name, download) => app.world.file(item, prop, name, download),
    blob: app.world.blob,
    players: [...of.all(Voice).slice(0, 1).map((v) => voicePlayer(v, { icon: iconOf(app) })), ...of.all(Video).slice(0, 1).map((v) => video(v, { still: reduced, icon: iconOf(app) }).player)],
    arrange: of.all(Carousel).slice(0, 1).map((c) => carousel(c, { still: reduced, icon: iconOf(app) }).arrange)[0] ?? null,
    icon: iconOf(app),
  }) }),
  video: Video,
  voice: Voice,
  carousel: Carousel,
  edit: module({ decode: decodeEdit, make: (o, app) => edit(o, { act: app.world.act, me: app.world.me, edits: app.world.edits, changes: app.world.changes, editing: app.editing, editor: app.editor, icon: iconOf(app) }) }),
  "link-preview": module({ decode: decodeLinkPreview, make: (o, app) => linkPreview(o, { preview: app.world.preview, image: app.world.previewImage }) }),
  pins: Pins,
  "audit-log": AuditLog,
  "space-invites": SpaceInvites,
  members: module({ decode: decodeMembers, make: (o, app, of) => {
    const own = spaceRolesOf(app, of);
    return members(o, { space: () => app.space, shown: () => app.shown, person: person(app, of), nameOf: nameOf(app, of), avatarOf: avatarOf(app, of), presence: presenceOf(app, of), listed: () => own().filter((r) => r.hoist).map((r) => ({ key: r.key, name: r.name })), colourOf: (held) => colourFor(own(), held) });
  } }),
  roles: Roles,
  onboarding: OnboardingDef,
  "person-card": PersonCard,
  "person-modal": module({ decode: none, make: (_o, app, of) => personModal(_o, { avatarOf: avatarOf(app, of), picture: app.world.picture, pictureOf: placePictureOf(app, of), changes: app.world.changes, thing: app.world.thing, held: app.world.held, me: app.world.me, open: () => openFor(app, "person-full")?.id ?? null, close: () => { app.open.set(null); }, linkToSpace: (id) => app.links.space(id), icon: iconOf(app) }) }),
  "space-settings": SpaceSettings,
  invite: Invite,
  moderation: Moderation,
  confirm: Confirm,
  "space-profile": SpaceProfile,
  "user-settings": UserSettings,
  "export-data": ExportData,
  "community-header": module({ decode: decodeCommunityHeader, make: (o, app, of) => communityHeader(o, { space: () => app.space, me: app.world.me, act: app.world.act, owns: () => owns(app) && of(SpaceSettings) !== undefined, settings: () => { opener(app, "space-settings")(app.space.id); }, icon: iconOf(app), picture: app.world.picture }) }),
  moderators: module({ decode: decodeModerators, make: (o, app, of) => moderators(o, { space: () => app.space, person: (id) => app.links.person(id), avatarOf: avatarOf(app, of) }) }),
  about: module({ decode: none, make: (o, app) => about(o, { space: () => app.space }) }),
  stories: module({ decode: decodeStories, make: (o, app, of) => stories(o, {
    changes: app.world.changes,
    held: app.world.held,
    me: () => {
      const b = myBeing(app)()?.typed;
      return { id: app.me.id, name: app.me.name, place: b?.kind === "being" ? b.stories : null };
    },
    act: app.world.act,
    upload: (scope, prop, file, progress) => app.world.upload(scope, prop, file, progress),
    picture: pictureOf(app),
    seen: app.setting("stories.seen"),
    reply: answerPrivately(app),
    provide: app.provide,
    icon: iconOf(app),
    avatarOf: avatarOf(app, of),
  }) }),
  highlights: module({ decode: decodeHighlights, make: (o, app, of) => highlights(o, {
    changes: app.world.changes,
    items: app.world.items,
    things: app.world.things,
    person: () => {
      const b = app.space.typed;
      return b?.kind === "being" ? { id: app.space.id, name: titleOf(app.space), place: b.stories, mine: app.space.id === app.me.id } : null;
    },
    act: app.world.act,
    picture: pictureOf(app),
    avatarOf: avatarOf(app, of),
    reply: answerPrivately(app),
    provide: app.provide,
    icon: iconOf(app),
  }) }),
  "site-nav": module({ decode: decodeSiteNav, make: (o, app, of) => siteNav(o, { linkTo: (id) => app.links.named(id), current: () => app.page, act: of.all(Composer).some((c) => c.surface === "dialog") ? () => { opener(app, "compose")(app.me.id); } : of(Composer) === undefined ? () => { const home = app.links.named("home"); if (home !== null) app.go(home); } : null, logo: () => app.logo(), badge: badgeOf(app, o.items.includes("notifications"), o.notices, o.heard), icon: iconOf(app), setting: app.setting }) }),
  account: module({ decode: decodeAccount, make: (o, app, of) => account(o, { avatarOf: avatarOf(app, of), changes: app.world.changes, thing: app.world.thing, me: app.world.me, accounts: () => app.here.beings, switchTo: (id) => { app.here.switchTo(id); }, icon: iconOf(app) }) }),
  "who-to-follow": module({ decode: decodeWhoToFollow, make: (o, app, of) => whoToFollow(o, { avatarOf: avatarOf(app, of), changes: app.world.changes, held: app.world.held, me: app.world.me, followed: createFollowed(followingOf(of), followingNeeds(app, of)), follow: followButton(app, of), person: (id) => app.links.person(id) }) }),
  tree: module({ decode: decodeTree, target: treeTarget, make: (o, app) => tree(o, { changes: app.world.changes, thing: app.world.thing, held: app.world.held, act: app.world.act, go: app.go, space: () => app.space, shown: () => app.shown, linkTo: (id) => app.links.sub(id), linkToSpace: (id) => app.links.space(id) }) }),
  blocks: module({ decode: none, make: (o, app) => blocks(o, { act: app.world.act, editor: app.editor, go: app.go, space: () => app.space, shown: () => app.shown, linkTo: (id) => app.links.sub(id) }) }),
  document: module({ decode: decodeDocument, make: (o, app, of) => {
    const slash = of(SlashCommands);
    return document(o, { act: app.world.act, editor: app.editor, shown: () => app.shown, suggest: suggestOf(app, of), turnings: () => (slash === undefined ? [] : turnings(slash)), pages: pagesLike(app), go: app.go, icon: iconOf(app) });
  } }),
  "slash-commands": SlashCommands,
  "page-links": PageLinks,
  "page-actions": module({ decode: none, make: (o, app) => pageActions(o, { act: app.world.act, shown: () => app.shown, space: () => app.space, go: app.go, linkTo: (id) => app.links.sub(id), icon: iconOf(app) }) }),
  table: module({ decode: none, make: (o, app) => table(o, { shown: () => app.shown, linkTo: (id) => app.links.sub(id) }) }),
  links: module({ decode: decodeLinks, make: (o, app) => links(o, { changes: app.world.changes, backlinks: app.world.backlinks, held: app.world.held, act: app.world.act, shown: () => app.shown, linkTo: (id) => app.links.sub(id) }) }),
  "message-search": module({ decode: decodeMessageSearch, make: (o, app) => messageSearch(o, {
    query: app.query,
    person: async (handle) => (await app.world.search({ text: handle, filters: { kinds: ["being"] }, sort: "relevance", n: 1 })).hits[0]?.id ?? null,
    channels: () => (app.space.contains ?? []).filter((c) => c.kind === "place.channel").map((c) => ({ id: c.id, name: titleOf(c) })),
    provide: app.provide,
  }) }),
  "search-panel": module({ decode: decodeSearchPanel, make: (o, app, of) => searchPanel(o, {
    avatarOf: avatarOf(app, of),
    search: app.world.search,
    query: { get: app.query.get, set: () => { app.query.set(null); } },
    scope: () => (app.space.kind === "place.server" ? app.space.id : null),
    nameOf: (id) => { const c = (app.space.contains ?? []).find((x) => x.id === id); return c === undefined ? "" : titleOf(c); },
    hitUrl: (hit) => { const into = hit.within[0]; return into === undefined ? null : app.links.sub(into.id); },
  }) }),
  "search-results": module({ decode: decodeSearchResults, make: (o, app, of) => searchResults(o, {
    avatarOf: avatarOf(app, of),
    pictureOf: placePictureOf(app, of),
    search: app.world.search,
    query: () => null,
    linkTo: (text, tab) => toUrl({ app: "search", q: text, tab }),
    scope: () => app.space.id,
    hitUrl: (hit) => app.links.focus(hit.id),
    drawItem: app.drawItem,
    blob: app.world.blob,
    me: () => app.me.id,
  }) }),
  trends: module({ decode: decodeTrends, make: (o, app) => trends(o, { changes: app.world.changes, trends: app.world.trends, linkTo: (term) => toUrl({ app: "search", q: term, tab: null }) }) }),
  "search-box": module({ decode: decodeSearchBox, make: (o, app, of) => searchBox(o, {
    avatarOf: avatarOf(app, of),
    search: app.world.search,
    initial: () => "",
    linkTo: (text) => toUrl({ app: "search", q: text, tab: null }),
    person: (id) => app.links.person(id) ?? toUrl({ app: "search", q: id, tab: "people" }),
    go: app.go,
  }) }),
  "note-search": module({ decode: decodeNoteSearch, make: (o, app) => noteSearch(o, {
    search: app.world.search,
    space: () => app.space,
    nameOf: (id) => { const c = (app.space.contains ?? []).find((x) => x.id === id); return c === undefined ? "" : titleOf(c); },
    linkTo: (id) => app.links.sub(id),
  }) }),
  graph: module({ decode: decodeGraph, make: (o, app) => graph(o, { changes: app.world.changes, graph: app.world.graph, space: () => app.space, shown: () => app.shown, linkTo: (id) => app.links.sub(id) }) }),
};

export const MODULE_COMMANDS = [...feedCommands, ...messageSearchCommands, ...composerCommands, ...channelsCommands, ...threadPanelCommands, ...storiesCommands, ...threadViewCommands, ...unreadsCommands, ...documentCommands];

/**
 * Where each module of a flat composition (stored before Round 13) goes in the standard layout: the
 * region it drew into then, or the one its `region` option named. A flat `thread` shown as a panel
 * becomes the thread link in each item and the panel beside the list; a flat `repost`, the action
 * and the quoted post.
 */
export const FLAT_PLACES: Place = (e: Entry) => {
  const at = (region: string, entry: Entry = e) => ({ region, entry });
  const region = typeof e.options.region === "string" ? e.options.region : null;
  switch (e.module) {
    case "spaces":
    case "channels":
    case "tree":
      return [at("nav")];
    case "title":
    case "profile":
      return [at("header")];
    case "sort":
    case "stories":
      return [at("lead")];
    case "composer":
      return [at(region ?? "lead")];
    case "feed":
    case "blocks":
    case "document":
    case "table":
    case "graph":
      return [at("items")];
    case "links":
      return [at("trail")];
    case "members":
    case "about":
      return [at("aside")];
    case "byline":
    case "heading":
    case "pins":
      return [at("head")];
    case "media":
    case "video":
    case "voice":
    case "carousel":
    case "embeds":
      return [at("body")];
    case "reactions":
      return [at(region ?? "foot")];
    case "repost":
      return [at("foot"), at("body", { module: "quote", options: {} })];
    case "thread":
      return e.options.show === "panel" ? [at("foot"), at("aside", { module: "thread-panel", options: {} })] : [at("foot")];
    default:
      return [at("lead")];
  }
};
