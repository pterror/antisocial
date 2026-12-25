/** How Threadhouse's pages are put together: a community with its posts, and an invitation to one. */
import type { Obj } from "../../../public/space/options.ts";
import type { Composition, Region } from "../../../src/composition.ts";
import { m, r } from "../../arrange.ts";

const DAY = 24 * 60;

/** Reddit's poll post: options under the title and body, a vote button, results once voted. */
const POLL = m("poll", {
  answers: 6, answerLength: 120, length: [{ label: "Voting length", choices: Array.from({ length: 7 }, (_, i) => ({ label: i === 0 ? "1 Day" : `${String(i + 1)} Days`, minutes: (i + 1) * DAY })), start: 2 }],
  start: "Poll", placeholder: "Option {n}", add: "Add Option", vote: "Vote", votes: ["{n} total vote", "{n} total votes"], ended: "Voting closed", units: "long",
});

/** The backgrounds offered for flair, post and user alike. */
const FLAIR = ["#d9480f", "#c2255c", "#9c36b5", "#6741d9", "#1971c2", "#0c8599", "#099268", "#2f9e44", "#e8a200", "#495057", "#dee2e6", "#ffe066"];

const MODERATOR = "Moderator";

/** Reddit's mod log, in Reddit's words for each action. What was removed doesn't say what it was: a post, or a flair the community offered. */
const AUDIT: Obj[] = [
  { action: "editsettings", label: "Edit settings", did: ["renamed", "changed what it is for", "changed a picture", "changed how it looks", "changed the layout"], on: "space", text: "{by} edited community settings" },
  { action: "editflair", label: "Edit flair", did: ["made a label"], text: "{by} edited post flair templates" },
  { action: "addmoderator", label: "Add moderator", did: ["gave a role"], other: MODERATOR, text: "{by} added u/{thing} as a moderator" },
  { action: "removemoderator", label: "Remove moderator", did: ["took a role"], other: MODERATOR, text: "{by} removed u/{thing} as a moderator" },
  { action: "banuser", label: "Ban user", did: ["banned"], text: "{by} banned u/{thing}" },
  { action: "removecontributor", label: "Remove approved user", did: ["sent away"], text: "{by} removed u/{thing}" },
  { action: "removelink", label: "Remove", did: ["removed"], others: true, text: "{by} removed {thing}" },
  { action: "sticky", label: "Sticky post", did: ["pinned"], text: "{by} stickied a post: {thing}" },
];

const POST: Region = r("item", "row", [
  r("side", "column", [m("reactions", { say: "vote", values: ["1", "-1"] })], { size: 40 }),
  r("content", "column", [
    r("head", "row", [
      m("byline", { time: "ago", avatar: true, prefix: "u/", flair: true }),
      m("edit", { part: "mark", marker: "edited-ago" }),
      m("edit", { part: "tool" }),
      m("person-actions", { label: "More", actions: [{ label: "Block u/{name}", undo: "Unblock u/{name}", does: "block-apart" }] }),
    ]),
    r("title", "row", [m("heading"), m("labels", { in: "space", max: 1, label: "Flair", title: "Post flair", editable: true, colors: FLAIR })]),
    r("body", "column", [m("quote"), POLL, m("attachments", { layout: "grid" }), m("carousel", { dots: false, counter: true, narrowest: "1/1", widest: "16/9" }), m("video", { autoplay: true }), m("link-preview", { layout: "compact" }), m("embeds")]),
    r("foot", "row", [
      m("thread", { depth: 6, words: true, order: "top" }),
      m("share-to", { label: "Crosspost" }),
      r("follow", "row", [m("notify-settings", { label: "Follow post", item: "This post", levels: [{ label: "Follow: every comment", hears: "everything" }, { label: "Replies to me", hears: "mentions" }, { label: "Off", hears: "nothing" }] })], { when: { focused: true } }),
    ]),
  ]),
]);

const NAV = r("nav", "column", [
  m("spaces", { label: "Communities" }),
  m("create-space", { label: "Create a community", title: "Create a community", note: "", nameLabel: "Name", offered: "{name}'s community", about: true, channels: [], ranked: ["hot", "top"] }),
], { size: 240, landmark: "navigation", label: "Sidebar" });

export const FORUM: Composition = {
  preset: "forum",
  layout: r("space", "column", [
    m("skip-link", { label: "Skip to main content", to: "main" }),
    r("banner", "column", [
      m("community-header", { parts: ["banner"] }),
      r("community", "row", [
        m("community-header", { parts: ["name"] }),
        r("actions", "row", [
          m("community-header", { parts: ["mod", "invite"] }),
          m("notify-settings", { label: "Community notifications", space: "{name}", levels: [{ label: "Frequent", hears: "everything" }, { label: "Low", hears: "mentions" }, { label: "Off", hears: "nothing" }] }),
          m("community-header", { parts: ["join"] }),
        ]),
      ]),
    ], { landmark: "region", label: "Community" }),
    r("body", "row", [
      NAV,
      r("main", "column", [
        r("lead", "column", [r("bar", "row", [
          m("sort", { choices: ["hot", "newest", "top"] }),
          m("composer", { enter: "newline", title: true, label: "Text (optional)", collapsed: "Create post", attach: "media", attachMax: 20, alt: true, kinds: "Text" }),
        ])]),
        r("items", "column", [m("feed", { source: "ranked", empty: "No posts yet." })]),
      ], { landmark: "main" }),
      r("aside", "column", [
        m("about"),
        m("space-profile", { title: "User flair", button: "Edit your user flair", nickname: false, picture: false, flair: "Flair", colors: FLAIR }),
        m("events", { surface: "card", title: "Upcoming events", answers: [], shareTo: "", repeats: ["once", "weekly", "monthly", "yearly"], create: "Add event", empty: "No upcoming events." }),
        m("moderators", { role: MODERATOR }),
      ], { size: 312, landmark: "complementary", label: "About this community" }),
    ]),
    r("overlay", "stack", [
      m("space-settings", { noun: "Community", pictures: ["icon", "banner"] }),
      m("moderation", {
        page: "Members",
        actions: [
          { label: "Remove", does: "remove", ask: "{name} leaves this community, and can come back with a new invite.", done: "Removed {name}. A new invite lets them back." },
          { label: "Ban", does: "ban", ask: "{name} leaves this community and can't come back, even with an invite.", done: "Banned {name}." },
        ],
      }),
      m("space-invites"),
      m("appearance", { note: "How this community looks to everyone: a stylesheet, edited on the live page." }),
      m("appearance", { edits: "layout", title: "Developer", note: "What this community is made of: its parts and where each goes. Changing it changes the community for everyone.", open: "Edit the layout" }),
      m("audit-log", { title: "Mod log", rules: AUDIT, byUser: "Moderator", byAction: "Action", empty: "No mod actions yet." }),
      m("invite"),
      m("share-to", { label: "Crosspost", crosspost: true }),
      m("confirm"),
      m("remove", { theirs: "Remove", answer: "comment", body: "It's gone for everyone in the community, and can't be brought back." }),
    ]),
  ]),
  item: POST,
};

/** Where an invitation's link leads. */
export const INVITED: Composition = {
  preset: "invite",
  layout: r("space", "row", [NAV, r("main", "column", [m("accept-invite")], { landmark: "main" })]),
  item: r("item", "column", []),
};
