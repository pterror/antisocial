/** How Quipline's pages are put together: a microblog's timeline, profiles, notices, lists and messages. */
import type { Composition, Node, Region } from "../../../src/composition.ts";
import type { Obj } from "../../../public/space/options.ts";
import { m, r } from "../../arrange.ts";

const HOUR = 60;
const DAY = 24 * HOUR;

/** How long a poll runs, chosen in parts that add up. */
const steps = (from: number, to: number, minutes: number): Obj[] => Array.from({ length: to - from + 1 }, (_, i) => ({ label: String(from + i), minutes: (from + i) * minutes }));

/** X's poll: written in place of the media, two to four short answers, gone from the composer with "Remove poll". */
const POLL = m("poll", {
  answers: 4, answerLength: 25,
  length: [{ label: "Days", choices: steps(0, 7, DAY), start: 1 }, { label: "Hours", choices: steps(0, 23, HOUR), start: 0 }, { label: "Minutes", choices: steps(0, 59, 1), start: 0 }],
  start: "Poll", placeholder: "Choice {n}", add: "Add a choice", remove: "Remove poll", ended: "Final results", units: "long",
});

/** X's Mute and Block. */
const PERSON: Obj[] = [
  { label: "Mute {name}", undo: "Unmute {name}", does: "mute" },
  { label: "Block {name}", undo: "Unblock {name}", does: "block" },
];

/** A post: avatar beside, byline over the text, and under it reply, repost or quote, like, bookmark. */
const POST: Region = r("item", "column", [
  r("context", "row", [m("included-by", { verb: "reposted" })]),
  r("post", "row", [
    r("side", "column", [m("avatar")], { size: 40 }),
    r("content", "column", [
      r("head", "row", [m("byline", { handle: true, time: "ago", avatar: false }), m("edit", { part: "tool", within: 60, times: 5 }), m("person-actions", { label: "More", actions: PERSON })]),
      r("body", "column", [m("edit", { part: "mark", marker: "last-edited", history: true }), m("attachments", { layout: "grid", altBadge: true, twiceLikes: true }), m("video", { autoplay: true }), POLL, m("link-preview", { max: 1, pick: "last", layout: "large", withMedia: false }), m("quote"), m("mentions", { roles: false, broadcast: [] })]),
      r("foot", "row", [m("thread", { depth: 1 }), m("repost", { quote: true }), m("reactions", { say: "like" }), m("saved")]),
    ]),
  ]),
]);

const NAV: Node[] = [
  m("site-nav", { items: ["home", "explore", "notifications", "messages", "bookmarks", "profile", "more"], action: "Post", of: "posts", counts: ["reply", "quote", "liked", "follow", "mention"], more: ["lists", "settings"], labels: { settings: "Settings and privacy" } }),
  m("account"),
];

/** X's follow: Following says Unfollow under the pointer and asks first; a protected account's follow is Pending until approved. */
const FOLLOWS: Obj = {
  follow: "Follow", following: "Following", back: "Follow back", requested: "Pending", unfollow: "Unfollow", ask: "Unfollow {name}?", cancel: "Cancel your follow request to {name}?",
  requests: "Follower requests", confirm: "Accept", decline: "Decline",
  privacy: "Protect your posts", privacyNote: "When selected, your posts and other account information are only visible to people who follow you.",
};
/** X's Lists: people whose posts make a timeline of their own, public or private. */
const LISTS: Obj = { title: "Your Lists", create: "Create a new List", add: "Pick a List", entry: "Add/remove {name} from Lists", private: "Make private", done: "Create", empty: "You haven't created or followed any Lists. When you do, they'll show up here.", members: "{n} Members" };
const COMPOSER: Obj = { enter: "newline", limit: 280, label: "What's happening?", avatar: true, tools: "off", attach: "media", attachMax: 4, alt: true };
const SEARCH = m("search-box", { label: "Search", suggest: true });

/** The site's navigation, the page's main column, and the side column with search beside them. */
const page = (main: Node[], aside: Node[] = [SEARCH, m("trends", { title: "Trending now" }), m("who-to-follow")]): Region =>
  r("space", "row", [
    m("skip-link", { label: "Skip to main content", to: "main" }),
    m("skip-link", { label: "Skip to trending", to: "aside" }),
    r("nav", "column", NAV, { size: 260, landmark: "banner" }),
    r("main", "column", main, { size: 600, landmark: "main" }),
    r("aside", "column", aside, { size: 350, landmark: "complementary", label: "Sidebar" }),
    r("overlay", "stack", [m("profile-editor", { removable: ["banner"] }), m("composer", { ...COMPOSER, into: "own", surface: "dialog" }), m("emoji", { most: 0 }), m("following", FOLLOWS), m("confirm"), m("remove", { body: "This can’t be undone and it will be removed from your profile, the timeline of any accounts that follow you, and from search results." }), m("lists", { ...LISTS, part: "dialog" })]),
  ]);

export const TIMELINE: Composition = {
  preset: "timeline",
  layout: page([
    r("header", "column", [m("title", { text: "Home" })]),
    r("lead", "column", [m("composer", { ...COMPOSER, into: "own" })]),
    r("items", "column", [m("feed", { source: "followed", keys: true, empty: "Nothing here yet. Follow someone from their profile." })]),
  ]),
  item: POST,
};

/** A person's profile and posts. */
export const PROFILE: Composition = {
  preset: "profile",
  layout: page([
    r("header", "column", [m("profile"), m("person-actions", { label: "More", actions: PERSON })]),
    r("items", "column", [m("feed", { keys: true, empty: "Nothing you can see yet.", closed: "These posts are protected", closedNote: "Only approved followers can see these posts. To request access, click Follow." })]),
  ]),
  item: POST,
};

/** What concerns the viewer. */
export const NOTIFICATIONS: Composition = {
  preset: "notifications",
  layout: page([r("items", "column", [m("notifications", { of: "posts", shown: ["reply", "mention"], tabs: [{ label: "All", why: ["reply", "quote", "liked", "follow", "mention"] }, { label: "Mentions", why: ["mention"] }], above: ["follow-requests"] })])]),
  item: POST,
};

/** Posts found by a word, or lately there where there's none. */
const found = (label: string, name: string, words: string, more: Obj, empty: string): Region =>
  r(name, "column", [m("search-results", { text: words, tabs: [{ id: name, label, find: "posts", ...more }], n: 20, empty })], { label });

/**
 * What's being written about, under X's tabs. For You is the trends and the posts most liked among
 * what's lately followed; News, those sharing links; Sports and Entertainment, posts using the word
 * (nothing here knows what a post's topic is).
 */
export const EXPLORE: Composition = {
  preset: "explore",
  layout: page([
    r("header", "column", [SEARCH]),
    r("items", "tabs", [
      r("for-you", "column", [m("trends", { title: "Trends for you", n: 5 }), m("search-results", { text: "", tabs: [{ id: "top", label: "Posts", find: "posts", sort: "top" }], n: 20, empty: "Nothing to show yet. Posts people like show up here." })], { label: "For You" }),
      r("trending", "column", [m("trends", { title: "Trending", n: 20, days: 30 })], { label: "Trending" }),
      found("News", "news", "", { has: ["link"] }, "No news yet. Posts sharing links show up here."),
      found("Sports", "sports", "sports", {}, "Nothing about sports yet."),
      found("Entertainment", "entertainment", "entertainment", {}, "Nothing about entertainment yet."),
    ]),
  ], [m("who-to-follow")]),
  item: POST,
};

/** The viewer's lists. */
export const MY_LISTS: Composition = { preset: "lists", layout: page([r("header", "column", [m("lists", { ...LISTS, part: "index" })])]), item: POST };

/** A list's timeline. */
export const LIST: Composition = {
  preset: "lists",
  layout: page([r("header", "column", [m("lists", { ...LISTS, part: "header" })]), r("items", "column", [m("feed", { source: "list", keys: true, empty: "Posts from the people on this List show up here." })])]),
  item: POST,
};

/** Protecting one's posts, follower requests, and whom notifications come from, as one column where X has a list of sections beside the one open. */
export const SETTINGS: Composition = {
  preset: "settings",
  layout: page([
    r("header", "column", [m("title", { text: "Settings" })]),
    r("audience", "column", [m("following", { ...FOLLOWS, part: "privacy" }), m("following", { ...FOLLOWS, part: "requests" })]),
    r("filters", "column", [m("notify-from", { title: "Notifications", rows: [{ label: "Notifications from", why: "*", choices: [{ label: "Everyone", from: "everyone" }, { label: "Only people you follow", from: "followed" }] }] })]),
  ]),
  item: POST,
};

export const BOOKMARKS: Composition = {
  preset: "bookmarks",
  layout: page([r("header", "column", [m("saved", { title: "Bookmarks" })]), r("items", "column", [m("feed", { source: "saved", keys: true, empty: "Save posts for later. Bookmark posts to easily find them again." })])]),
  item: POST,
};

/** Direct messages, the conversations beside the one open. */
export const MESSAGES: Composition = {
  preset: "messages",
  layout: r("space", "row", [
    m("skip-link", { label: "Skip to main content", to: "main" }),
    r("nav", "column", NAV, { size: 260, landmark: "banner" }),
    r("conversations", "column", [m("title", { text: "Messages" }), m("channels", { of: "talks", label: "Conversations", create: true })], { size: 390, landmark: "region", label: "Messages" }),
    r("main", "column", [
      r("header", "row", [m("title", { rename: true })]),
      r("items", "column", [m("feed", { order: "oldest", announce: true, empty: "Choose a conversation, or start a new one." })]),
      r("trail", "column", [m("typing", { one: "", two: "", three: "", many: "" }), m("composer", { enter: "submit", label: "Start a new message", tools: "off", attach: "media", attachMax: 4, bar: ["voice"] })]),
    ], { landmark: "main" }),
    r("overlay", "stack", [m("emoji", { most: 0 }), m("confirm"), m("unreads", { bar: "", line: "", keys: false })]),
  ]),
  item: r("item", "column", [
    r("head", "row", [m("byline", { time: "ago", avatar: true, heading: true })]),
    r("body", "column", [m("attachments", { layout: "grid" }), m("video"), m("voice"), m("link-preview", { max: 1 }), m("mentions", { roles: false, broadcast: [] })]),
    r("foot", "row", [m("reactions", { say: "emoji", values: ["😂", "😲", "😢", "🔥", "👍", "👎"], open: true, any: true })]),
  ]),
};
