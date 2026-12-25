/** How Roomful's pages are put together: a server, the viewer's conversations, and a forum in a server. */
import type { Composition, Node, Region } from "../../../src/composition.ts";
import type { Obj } from "../../../public/space/options.ts";
import { m, r } from "../../arrange.ts";

const HOUR = 60;
const DAY = 24 * HOUR;

/** Discord's poll: made in a dialog from the composer's "+", with its own question, emoji on answers, one or many answers, a vote button, results on the side. */
const POLL = m("poll", {
  answers: 10, answerLength: 55, question: "Question", questionLength: 300, answersLabel: "Answers", emoji: true, multiple: "Allow Multiple Answers",
  length: [{ label: "Duration", choices: [{ label: "1 hour", minutes: HOUR }, { label: "4 hours", minutes: 4 * HOUR }, { label: "8 hours", minutes: 8 * HOUR }, { label: "24 hours", minutes: DAY }, { label: "3 days", minutes: 3 * DAY }, { label: "1 week", minutes: 7 * DAY }, { label: "2 weeks", minutes: 14 * DAY }], start: 3 }],
  surface: "dialog", start: "Create Poll", title: "Create a Poll", placeholder: "Type your answer", add: "Add another answer", post: "Post",
  vote: "Vote", change: "Remove Vote", peek: "Show results", back: "Go back to vote", end: "End Poll Now", voters: true, one: "Select one answer", many: "Select one or more answers", ended: "Poll closed", units: "narrow",
});

/** Discord's voice message: a waveform with its length and the speeds it plays at; its recorder sits beside the field. */
const VOICE = m("voice", { speeds: [1, 1.5, 2] });

const REACTIONS = m("reactions", { say: "emoji", values: ["👍", "❤️", "😂", "🐸", "🎉", "😮", "😢", "🙏", "🔥", "👀", "💯", "✨"], open: true, quick: 3, any: true });

/** A chat message: avatar beside, the reply it answers above, the byline, text, reactions, its threads, tools on hover. */
const chatItem = (threads: Node[]) => r("item", "column", [
  r("divider", "row", [m("day-divider"), m("unreads")]),
  r("message", "row", [
    r("side", "column", [m("avatar", { grouped: "time" })], { size: 40 }),
    r("content", "column", [
      r("context", "row", [m("muted", { label: "Blocked message", show: "Show message", hide: "Hide message" }), m("reply-preview"), m("provenance")]),
      r("head", "row", [m("byline", { time: "day", avatar: false, heading: true })]),
      r("body", "column", [m("edit", { part: "mark", marker: "edited", enter: "submit" }), m("quote"), POLL, m("attachments"), m("video"), VOICE, m("link-preview", { max: 5 }), m("embeds"), m("events"), m("publish", { ask: "This message will be sent to every server following this channel. It can't be unpublished." })]),
      r("foot", "row", [REACTIONS, m("mentions")]),
      r("threads", "row", threads),
    ]),
  ]),
  r("tools", "row", [m("item-tools", { reply: true, react: true, thread: true }), m("edit", { part: "tool" }), m("share-to", { label: "Forward" }), m("person-actions", { label: "More", actions: [{ label: "Block {name}", undo: "Unblock {name}", does: "block-apart" }] })], { size: 0 }),
]);

/** Discord's threads: under the message one was started from, its name, count and latest message; opened in a panel beside the conversation. */
const THREADS: Node[] = [m("thread-summary", { parts: ["started"] }), m("thread-summary", { parts: ["name", "count", "latest"] })];
const THREAD_SIDE = r("thread", "column", [
  r("thread-tools", "row", [m("thread-join"), m("thread-archive")]),
  m("thread-start", { title: "New Thread", name: "Thread Name", message: "Enter a message to start the conversation!" }),
  m("thread-view", { label: "Message {name}" }),
], { size: 420, landmark: "complementary", label: "Thread sidebar" });

/**
 * A Discord forum channel, drawn in place of the server's conversation: a post is a thread in the
 * channel with a title and its first message inside it; the list sorts by latest activity or by when
 * posts were made, and lays out as a list or a gallery as the viewer chooses.
 */
const FORUM: Composition = {
  preset: "forum-channel",
  layout: r("conversation", "column", [
    r("forum-bar", "row", [
      m("thread-start", { collapsed: "New Post", title: "New Post", nameLabel: "Post title", name: "Give your post a title", message: "Type something…", submit: "Post", labels: 5 }),
      m("sort", { choices: ["active", "newest"], names: { newest: "Date posted" }, label: "Sort by" }),
      m("choice", { setting: "roomful.forum-layout", label: "View as", choices: [{ value: "list", label: "List", icon: "list" }, { value: "gallery", label: "Gallery", icon: "grid" }] }),
    ]),
    r("forum-tags", "row", [m("label-filter")]),
    r("items", "column", [m("feed", { shows: "threads", windowed: false, empty: "No posts yet. Start one with New Post." })]),
  ]),
  item: r("item", "row", [
    r("card", "column", [
      r("title", "row", [m("thread-summary", { parts: ["name"] })]),
      r("tags", "row", [m("labels", { in: "shown", max: 5, choose: false, label: "Tag", title: "Forum tags", editable: true })]),
      r("first", "row", [m("thread-summary", { parts: ["first"] })]),
      r("foot", "row", [m("thread-summary", { parts: ["count", "activity"], uncounted: 1 })]),
    ]),
    r("picture", "column", [m("thread-summary", { parts: ["picture"] })]),
  ]),
};

/** Discord's notification levels, as its bell words them. */
const bell = (space: string, mute: { shown: string; space: string }) =>
  m("notify-settings", {
    space,
    shown: "{name}",
    levels: [{ label: "All Messages", hears: "everything" }, { label: "Only @mentions", hears: "mentions" }, { label: "Nothing", hears: "nothing" }],
    default: { space: "", shown: "Use Server Default" },
    fallback: "Only @mentions",
    mute: { ...mute },
  });

/** Discord's audit log: each kind of deed as Discord words it. */
const AUDIT: Obj[] = [
  { action: "server-update", label: "Update Server", did: ["renamed"], on: "space", text: "{by} updated the server", detail: "Its name was {why}" },
  { action: "server-update", label: "Update Server", did: ["changed what it is for"], on: "space", text: "{by} updated the server", detail: "Changed its description" },
  { action: "server-update", label: "Update Server", did: ["changed a picture"], on: "space", text: "{by} updated the server", detail: "Changed its {why}" },
  { action: "server-update", label: "Update Server", did: ["changed how it looks", "changed the layout", "changed the welcome"], text: "{by} updated the server" },
  { action: "channel-create", label: "Create Channel", did: ["made a channel"], text: "{by} created #{thing}" },
  { action: "role-create", label: "Create Role", did: ["made a role"], text: "{by} created the role {thing}" },
  { action: "role-update", label: "Update Role", did: ["changed a role"], text: "{by} updated the role {thing}" },
  { action: "member-role-update", label: "Update Member Roles", did: ["gave a role", "took a role"], text: "{by} updated roles for {thing}" },
  { action: "member-kick", label: "Kick Member", did: ["sent away"], text: "{by} removed {thing}" },
  { action: "member-ban", label: "Ban Member", did: ["banned"], text: "{by} banned {thing}" },
  { action: "member-unban", label: "Unban Member", did: ["let back"], text: "{by} let {thing} back" },
  { action: "member-timeout", label: "Time Out Member", did: ["quieted"], text: "{by} timed out {thing}" },
  { action: "invite-pause", label: "Update Invites", did: ["paused invitations"], text: "{by} paused invites" },
  { action: "invite-pause", label: "Update Invites", did: ["opened invitations"], text: "{by} resumed invites" },
  { action: "invite-delete", label: "Delete Invite", did: ["ended an invitation"], text: "{by} deleted an invite" },
  { action: "emoji-create", label: "Create Emoji", did: ["made an emoji"], text: "{by} created the emoji :{why}:" },
  { action: "message-delete", label: "Delete Message", did: ["removed"], on: "channel", others: true, text: "{by} deleted a message in #{channel}" },
  { action: "message-pin", label: "Pin Message", did: ["pinned"], on: "channel", text: "{by} pinned a message in #{channel}" },
  { action: "message-unpin", label: "Unpin Message", did: ["unpinned"], on: "channel", text: "{by} unpinned a message in #{channel}" },
];

/** The channels Discord's Create Channel offers that something here builds. Voice, Stage and Media aren't offered: nothing here carries voice, and no composition here is a media channel. */
const CHANNEL_TYPES: Obj[] = [
  { label: "Text", description: "Send messages, images, GIFs, emoji, opinions, and puns", icon: "hash", style: "chat" },
  { label: "Forum", description: "Create a space for organized discussions", icon: "forum", style: "forum" },
  { label: "Announcement", description: "Important updates for people in and out of the server", icon: "announce", style: "announce", kept: true },
];

/** Discord's friends, where no conversation is open: each lets the other in; one side alone is a request. */
const FRIENDS = m("friends", {
  friends: "Friends", all: "All", pending: "Pending", add: "Add Friend", allHeading: "All friends — {n}", pendingHeading: "Pending — {n}", addNote: "You can add friends with their Roomful username.", send: "Send Friend Request",
  sent: "Success! Your friend request to {name} was sent.", notFound: "Hm, didn't work. Double check that the username is correct.", incoming: "Incoming Friend Request", outgoing: "Outgoing Friend Request", accept: "Accept", ignore: "Ignore", cancelRequest: "Cancel", message: "Message", remove: "Remove Friend",
});

/** What every page shares: the rail, and the user panel under the side column. */
const rail = r("rail", "column", [m("skip-link", { label: "Skip to content", to: "main" }), m("spaces", { label: "Servers", home: true }), m("create-space", { channels: ["general"], label: "Add a server" })], { size: 72, landmark: "navigation", label: "Servers sidebar" });

/** The main column: the header, the conversation (with `home` first, for when none is open), search results, `beside` it, and the member list. */
const chatMain = (header: Node[], members: "space" | "shown", beside: Node[], home: Node[] = []): Region =>
  r("main", "column", [
    r("header", "row", header, { landmark: "region", label: "Channel header" }),
    r("body", "row", [
      r("conversation", "column", [
        ...home,
        r("unreads", "column", [m("unreads")]),
        r("items", "column", [m("feed", { order: "oldest", group: true, announce: true, empty: "No messages yet. Say hi." })]),
        r("trail", "column", [m("composer", { enter: "submit", label: "Message {name}", replies: true, attach: "files", attachBytes: 10 * 1024 * 1024, menu: "Add", bar: ["voice"] }), m("typing")]),
      ]),
      r("results", "column", [m("search-panel")], { size: 420 }),
      ...beside,
      r("aside", "column", [m("members", { of: members })], { size: 240, toggle: "roomful.members" }),
    ]),
  ], { landmark: "main" });

/** Discord's Inbox: what concerns the viewer, in a layer under the header's button, hidden until opened. */
const INBOX_TOGGLE = m("toggle", { setting: "roomful.inbox", icon: "inbox", label: "Inbox", hidden: true });
const inbox = r("inbox", "column", [m("notifications", {
  title: "Inbox",
  tabs: [{ label: "For You", why: ["reply", "quote", "mention", "call", "reaction", "in"] }, { label: "Unreads", list: "unreads" }, { label: "Mentions", why: ["mention", "call"] }],
  empty: "You're all caught up. Mentions and replies show up here.",
}), m("unread-places", { shows: 3, empty: "You're all caught up." })], { toggle: "roomful.inbox", hidden: true });

const overlay = r("overlay", "stack", [
  inbox, m("person-card"), m("person-modal"), m("space-settings", { noun: "Server", pictures: ["icon"] }), m("roles"), m("user-settings"), m("who-reacted"), m("invite"),
  m("moderation", {
    actions: [
      { label: "Kick", does: "remove", ask: "{name} loses access to this server, and can come back with a new invite.", done: "Kicked {name}. A new invite lets them back." },
      { label: "Ban", does: "ban", ask: "{name} loses access to this server and can't come back, even with an invite.", done: "Banned {name}." },
    ],
  }),
  m("confirm"),
  m("remove", { label: "Delete Message", what: "", title: "Delete Message", body: "Are you sure you want to delete this message?", thread: "The thread started from it goes too." }),
  m("emoji"),
  m("space-profile", { title: "Server profile" }),
  m("share-to", { label: "Forward", heading: "Forward To", note: "Add an optional message...", many: 5 }),
  m("space-invites"),
  m("audit-log", { rules: AUDIT }),
  m("export-data", { label: "Data & Privacy", title: "Request all of my data", button: "Request data", note: "Get a copy of what you've made here: your profiles, messages, reactions, follows and settings, with the files you attached. It comes as a zip of JSON and the files themselves, with a readme of what's where." }),
  m("presence"),
]);

/** A server and its channels. */
export const SERVER: Composition = {
  preset: "server",
  layout: r("space", "row", [
    rail,
    r("side", "column", [m("space-menu"), m("events"), m("onboarding"), r("channels", "column", [m("channels", { of: "space", label: "Text channels", icons: [{ style: "forum", icon: "forum" }, { style: "announce", icon: "announce" }] }), m("channel-threads")]), m("user-panel")], { size: 240, landmark: "navigation", label: "Channels" }),
    chatMain([m("title"), m("thread-join", { of: "shown" }), m("thread-archive", { of: "shown" }), m("follow-into", { note: "Get this channel's published messages in a channel of a server you manage.", count: "Channels following: {n}" }), m("threads-browser", { label: "Threads" }), bell("{name}", { shown: "Mute Channel", space: "Mute Server" }), m("pins"), m("toggle", { setting: "roomful.members", icon: "members", label: "Member list" }), m("message-search", { label: "Search" }), INBOX_TOGGLE], "space", [THREAD_SIDE]),
    { ...overlay, children: [...overlay.children, m("appearance", { note: "How this server looks to everyone: a stylesheet, edited on the live page." }), m("appearance", { edits: "layout", title: "Developer", note: "What this server is made of: its parts and where each goes. Changing it changes the server for everyone.", open: "Edit the layout" }), m("create-channel", { types: CHANNEL_TYPES })] },
  ]),
  item: chatItem(THREADS),
};

/** What a channel of another style is drawn with in place of the conversation. */
export const INNER: Readonly<Record<string, Composition>> = { forum: FORUM };

/** Direct and group messages. */
export const TALKS: Composition = {
  preset: "dms",
  layout: r("space", "row", [
    rail,
    r("side", "column", [r("channels", "column", [m("channels", { of: "talks", label: "Direct messages", create: true })]), m("user-panel")], { size: 240, landmark: "navigation", label: "Private channels" }),
    chatMain([m("title", { rename: true, empty: "Direct Messages" }), bell("All direct messages", { shown: "Mute Conversation", space: "" }), m("pins"), m("toggle", { setting: "roomful.members", icon: "members", label: "Member list" }), m("message-search", { label: "Search" }), INBOX_TOGGLE], "shown", [THREAD_SIDE], [FRIENDS]),
    overlay,
  ]),
  item: chatItem(THREADS),
};

/** Where an invitation's link leads. */
export const INVITED: Composition = {
  preset: "invite",
  layout: r("space", "row", [rail, r("main", "column", [m("accept-invite")], { landmark: "main" })]),
  item: r("item", "column", []),
};
