/** How Photoloop's pages are put together: a feed of photos under stories, profiles as grids of them, and settings. */
import type { Composition, Node, Region } from "../../../src/composition.ts";
import type { Obj } from "../../../public/space/options.ts";
import { m, r } from "../../arrange.ts";

/** Whether the panel of notices beside the navigation is out. */
const NOTICES = "photoloop.notifications";

/** Instagram's follow. */
const FOLLOWS: Obj = {
  follow: "Follow", following: "Following", back: "Follow Back", requested: "Requested", ask: "Unfollow {name}?",
  requests: "Follow requests", confirm: "Confirm", decline: "Delete",
  privacy: "Private account", privacyNote: "When your account is public, your profile and posts can be seen by anyone. When your account is private, only the followers you approve can see what you share, including your photos and your stories.",
};

/** Instagram's Restrict, Mute and Block. */
const PERSON: Obj[] = [
  { label: "Restrict {name}", undo: "Unrestrict {name}", does: "restrict" },
  { label: "Mute {name}", undo: "Unmute {name}", does: "mute" },
  { label: "Block {name}", undo: "Unblock {name}", does: "block" },
];

/** Instagram's Notifications panel: by age, follow back, each post's picture. */
const NOTIFICATIONS = r("notices", "column", [m("notifications", {
  title: "Notifications",
  of: "posts",
  tabs: [{ label: "All", why: ["reply", "liked", "follow", "mention"] }],
  shown: [],
  sections: [{ label: "This week", days: 7 }, { label: "This month", days: 30 }, { label: "Earlier" }],
  follow: ["follow"],
  grouped: ["liked"],
  above: ["follow-requests"],
  pictures: true,
  words: { reply: "commented on your post.", liked: "liked your post.", follow: "started following you.", mention: "mentioned you in a comment." },
  empty: "Activity on your posts. When someone likes or comments on one of your posts, you'll see it here.",
})], { toggle: NOTICES, hidden: true });

const NAV = r("nav", "column", [
  m("site-nav", { items: ["home", "search", "explore", "messages", "notifications", "create", "profile", "more"], action: null, acts: ["create"], of: "posts", counts: ["reply", "liked", "follow", "mention"], panels: { notifications: NOTICES }, more: ["settings"] }),
  NOTIFICATIONS,
], { size: 245 });

/** Instagram's Create: photos and videos, up to 20 in one post, with a caption. */
const CREATE = m("composer", { surface: "dialog", label: "Write a caption…", into: "own", attach: "media", attachMax: 20, alt: true, needsFile: true, tools: "off", enter: "newline", submit: "Share" });

/** A post: who, the picture, its actions, the caption, comments. */
const PHOTO: Region = r("item", "column", [
  r("head", "row", [m("byline", { time: "ago", avatar: true, name: "handle" }), m("edit", { part: "tool" }), m("person-actions", { label: "More", actions: PERSON })]),
  r("photo", "column", [m("attachments", { layout: "grid", twiceLikes: true }), m("carousel"), m("video", { autoplay: true, loop: true, controls: false, sound: true })]),
  r("foot", "row", [m("reactions", { say: "like" }), m("thread", { depth: 0, label: "" }), m("saved", { label: "Save" })]),
  r("body", "column", [m("edit", { part: "mark", marker: "none" })]),
  r("more", "column", [m("thread", { depth: 0, icon: false, label: "View all {count} comments", one: "View 1 comment" })], { when: { focused: false } }),
  r("comments", "column", [
    r("replies", "column", [m("thread", { depth: 1, reply: false })], { when: { focused: true } }),
    m("composer", { enter: "submit", label: "Add a comment…" }),
    m("mentions", { roles: false, broadcast: [] }),
  ]),
]);

const overlay = (more: Node[] = []): Region => r("overlay", "stack", [m("post-modal"), CREATE, ...more, m("emoji", { most: 0 }), m("following", FOLLOWS), m("confirm"), m("remove", { answer: "comment", body: "Are you sure you want to delete this {what}?" })]);

export const PHOTOS: Composition = {
  preset: "photos",
  layout: r("space", "row", [
    NAV,
    r("main", "column", [
      r("lead", "column", [m("stories")]),
      r("items", "column", [m("photos"), m("feed", { source: "photos", empty: "No photos from people you follow yet." })]),
    ], { size: 630, landmark: "main" }),
    r("aside", "column", [m("account", { compact: true }), m("search-box", { label: "Search", suggest: true }), m("who-to-follow", { label: "Suggested for you", count: 5 })], { size: 320, landmark: "complementary", label: "Suggestions" }),
    overlay(),
  ]),
  item: PHOTO,
};

/** A person's profile: their header over a grid of their photos, each opening over the page. */
export const PROFILE: Composition = {
  preset: "photo-profile",
  layout: r("space", "row", [
    NAV,
    r("main", "column", [
      r("header", "column", [m("profile", { tabs: ["Posts", "Reels", "Tagged"], at: "", counts: [{ count: "posts", label: "posts" }, { count: "followers", label: "followers" }, { count: "following", label: "following" }] }), m("person-actions", { label: "More", actions: PERSON }), m("highlights")]),
      r("items", "column", [m("gallery", {
        columns: 3, shape: "3/4",
        tabs: { reels: { types: ["video/"], shape: "9/16" }, tagged: { tagged: true } },
        emptyTabs: { reels: "No reels yet.", tagged: "No photos of them yet." },
        closed: "This account is private", closedNote: "Follow to see their photos and videos.",
      })]),
    ], { size: 935, landmark: "main" }),
    overlay([m("profile-editor", { pictures: ["avatar"], crop: false })]),
  ]),
  item: PHOTO,
};

const FROM: Obj[] = [{ label: "Off", from: "none" }, { label: "From profiles I follow", from: "followed" }, { label: "From everyone", from: "everyone" }];

/** Whether the account is private, and whom notices come from. */
export const SETTINGS: Composition = {
  preset: "photo-settings",
  layout: r("space", "row", [
    NAV,
    r("main", "column", [
      r("header", "column", [m("title", { text: "Settings" })]),
      r("privacy", "column", [m("title", { text: "Account privacy" }), m("following", { ...FOLLOWS, part: "privacy" })]),
      r("notifications", "column", [m("notify-from", { title: "Notifications", rows: [
        { label: "Likes", why: "liked", choices: FROM },
        { label: "Comments", why: "reply", choices: FROM },
        { label: "New followers", why: "follow", choices: [{ label: "Off", from: "none" }, { label: "From everyone", from: "everyone" }] },
      ] })]),
    ], { size: 600, landmark: "main" }),
    r("overlay", "stack", [CREATE, m("following", FOLLOWS), m("confirm")]),
  ]),
  item: PHOTO,
};
