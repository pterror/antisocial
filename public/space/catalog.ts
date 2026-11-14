/**
 * What the app's modules are, for people choosing and arranging them: each module's name as a person
 * reads it, what it does, where it can go (in the layout, inside each item, or either), and its
 * options as described by the module itself. Kept beside the table in `modules.tsx`, by the same
 * names; a test holds the two to the same set.
 */
import type { Fields } from "./options.ts";
import { accountOptions } from "./modules/account.tsx";
import { auditLogOptions } from "./modules/audit-log.tsx";
import { pinsOptions } from "./modules/pins.tsx";
import { spaceInvitesOptions } from "./modules/space-invites.tsx";
import { avatarOptions } from "./modules/avatar.tsx";
import { bylineOptions } from "./modules/byline.tsx";
import { channelsOptions } from "./modules/channels.tsx";
import { composerOptions } from "./modules/composer.tsx";
import { createSpaceOptions } from "./modules/create-space.tsx";
import { feedOptions } from "./modules/feed.tsx";
import { documentOptions } from "./modules/document.tsx";
import { slashCommandsOptions } from "./modules/slash-commands.tsx";
import { pageLinksOptions } from "./modules/page-links.tsx";
import { graphOptions } from "./modules/graph.tsx";
import { itemToolsOptions } from "./modules/item-tools.tsx";
import { linksOptions } from "./modules/links.tsx";
import { membersOptions } from "./modules/members.tsx";
import { moderatorsOptions } from "./modules/moderators.tsx";
import { reactionsOptions } from "./modules/reactions.tsx";
import { repostOptions } from "./modules/repost.tsx";
import { attachmentsOptions } from "./modules/attachments.tsx";
import { videoOptions } from "./modules/video.tsx";
import { voiceOptions } from "./modules/voice.tsx";
import { carouselOptions } from "./modules/carousel.tsx";
import { editOptions } from "./modules/edit.tsx";
import { linkPreviewOptions } from "./modules/link-preview.tsx";
import { includedByOptions } from "./modules/included-by.tsx";
import { moderationOptions } from "./modules/moderation.tsx";
import { trendsOptions } from "./modules/trends.tsx";
import { communityHeaderOptions } from "./modules/community-header.tsx";
import { spaceProfileOptions } from "./modules/space-profile.tsx";
import { profileEditorOptions } from "./modules/profile-editor.tsx";
import { siteNavOptions } from "./modules/site-nav.tsx";
import { sortOptions } from "./modules/sort.tsx";
import { createChannelOptions } from "./modules/create-channel.tsx";
import { spaceSettingsOptions } from "./modules/space-settings.tsx";
import { spacesOptions } from "./modules/spaces.tsx";
import { storiesOptions } from "./modules/stories.tsx";
import { threadOptions } from "./modules/thread.tsx";
import { titleOptions } from "./modules/title.tsx";
import { toggleOptions } from "./modules/toggle.tsx";
import { skipLinkOptions } from "./modules/skip-link.tsx";
import { treeOptions } from "./modules/tree.tsx";
import { userSettingsOptions } from "./modules/user-settings.tsx";
import { whoToFollowOptions } from "./modules/who-to-follow.tsx";
import { profileOptions } from "./modules/profile.tsx";
import { shareToOptions } from "./modules/share-to.tsx";
import { provenanceOptions } from "./modules/provenance.tsx";
import { publishOptions } from "./modules/publish.tsx";
import { followOptions } from "./modules/follow.tsx";
import { followingOptions } from "./modules/following.tsx";
import { listsOptions } from "./modules/lists.tsx";
import { notifyFromOptions } from "./modules/notify-from.tsx";
import { exportDataOptions } from "./modules/export-data.tsx";
import { mentionsOptions } from "./modules/mentions.tsx";
import { labelsOptions } from "./modules/labels.tsx";
import { labelFilterOptions } from "./modules/label-filter.tsx";
import { choiceOptions } from "./modules/choice.tsx";
import { threadSummaryOptions } from "./modules/thread-summary.tsx";
import { threadStartOptions } from "./modules/thread-start.tsx";
import { threadViewOptions } from "./modules/thread-view.tsx";
import { threadsBrowserOptions } from "./modules/threads-browser.tsx";
import { threadJoinOptions } from "./modules/thread-join.tsx";
import { threadArchiveOptions } from "./modules/thread-archive.tsx";
import { galleryOptions } from "./modules/gallery.tsx";
import { savedOptions } from "./modules/saved.tsx";
import { personActionsOptions } from "./modules/person-actions.tsx";
import { mutedOptions } from "./modules/muted.tsx";
import { notificationsOptions } from "./modules/notifications.tsx";
import { notifySettingsOptions } from "./modules/notify-settings.tsx";
import { emojiOptions } from "./modules/emoji.tsx";
import { unreadsOptions } from "./modules/unreads.tsx";
import { typingOptions } from "./modules/typing.tsx";
import { presenceOptions } from "./modules/presence.tsx";
import { pollOptions } from "./modules/poll.tsx";
import { eventsOptions } from "./modules/events.tsx";
import { highlightsOptions } from "./modules/highlights.tsx";
import { rolesOptions } from "./modules/roles.tsx";
import { onboardingOptions } from "./modules/onboarding.tsx";

export interface Described {
  label: string;
  description: string;
  /** Where its part goes: the space's layout, the inside of each item, or either. */
  places: "layout" | "item" | "either";
  fields: Fields;
}

const none: Fields = {};
const d = (label: string, description: string, places: Described["places"], fields: Fields = none): Described => ({ label, description, places, fields });

export const CATALOG: Readonly<Record<string, Described>> = {
  unreads: d("Unread", "What the viewer hasn't read, kept as their own private read positions. In the layout, a bar saying how many came since when, with Mark As Read; in an item, a line before the first unread one. Lists and rails beside it mark unread places, and reading to the end moves the position.", "either", unreadsOptions.fields),
  typing: d("Typing", "Who is writing in the shown place right now, from signals its readers alone are sent; a composer beside it says when the viewer is.", "layout", typingOptions.fields),
  presence: d("Presence", "Says the viewer is here while the page is open, as a signal of their own being with the status they chose; member lists, cards and the user panel beside it show each person's.", "layout", presenceOptions.fields),
  spaces: d("Space list", "The other spaces of a kind the viewer is in, to move between: a server rail, a community list.", "layout", spacesOptions.fields),
  "create-space": d("New space button", "Makes a new space of a kind, owned by the viewer, with a first one inside it.", "layout", createSpaceOptions.fields),
  "space-menu": d("Space menu", "The space's name, opening what can be done to it: settings, invites, one's profile here, a new channel.", "layout"),
  "create-channel": d("Create channel", "Making a channel in the space as one of the channel types it allows (a list of parts: kind, readers, a composition of its own, followers), named, optionally private, over the page; opened from the space menu and beside a channel list.", "layout", createChannelOptions.fields),
  channels: d("Channel list", "The spaces inside this one, or every conversation the viewer has; choosing one shows it.", "layout", channelsOptions.fields),
  "user-panel": d("User panel", "The viewer at the foot of a column: picture, names, and their settings.", "layout"),
  title: d("Title", "The shown space's name and topic, or a fixed heading.", "layout", titleOptions.fields),
  "skip-link": d("Skip link", "A button, out of sight until it has focus, that moves focus to a region of the layout, as a site's \"Skip to main content\".", "layout", skipLinkOptions.fields),
  toggle: d("Show/hide button", "A button that shows or hides a region with the same toggle, remembered per person.", "layout", toggleOptions.fields),
  profile: d("Profile header", "A person's banner, picture, names, bio, counts and tabs, over the place of theirs the options name.", "layout", profileOptions.fields),
  "profile-editor": d("Profile editor", "Editing one's own profile and its pictures, over the page.", "layout", profileEditorOptions.fields),
  notifications: d("Notifications", "What concerns the viewer: replies, reactions, follows, reposts and mentions, under tabs, grouped and worded as the options say.", "layout", notificationsOptions.fields),
  "notify-settings": d("Notification settings", "What the viewer hears about here: a level for the space and what it shows, or, inside items, for each item.", "either", notifySettingsOptions.fields),
  "person-actions": d("Person actions", "Mute, block, restrict and the like as bundles of primitives (mute, quiet, restrict, deny), each with its undo: on the person shown, or inside items on each author.", "either", personActionsOptions.fields),
  muted: d("Muted fold", "Folds an item by someone the viewer muted to one line they can open; without it such items aren't drawn.", "item", mutedOptions.fields),
  saved: d("Bookmarks", "Saving items for later in a place of the viewer's own no one else reads: inside items the button, in the layout the list.", "either", savedOptions.fields),
  gallery: d("Picture grid", "What's shown as a grid of pictures with their like and comment counts on hover, each opening over the page.", "layout", galleryOptions.fields),
  "post-modal": d("Opened post", "One item opened over the page, drawn whole, with the ones before and after it.", "layout"),
  "post-flair": d("Post flair", "Labels, by the name Reddit's flair had here first: a label a post's author picks from the place's list, as a pill; in the layout, the list to edit.", "either", labelsOptions.fields),
  labels: d("Labels", "Labels from a place's list carried by its items, one or several (flair, a forum's tags with emoji): pills, and the author's choice; in the layout, the list to edit.", "either", labelsOptions.fields),
  "label-filter": d("Label filter", "The place's labels as pills that narrow the list to items carrying any chosen one.", "layout", labelFilterOptions.fields),
  choice: d("Choice", "One of a few values of a setting the viewer keeps, which stylesheets follow (a list or a gallery).", "layout", choiceOptions.fields),
  "thread-summary": d("Thread summary", "A thread under the message it was started from, or where it's listed: the parts the options name (its name, count, latest or first message, picture, last activity), opening it.", "item", threadSummaryOptions.fields),
  "thread-start": d("Start a thread", "Starting a thread from a message or from nothing, or a forum post: a name, labels, a first message.", "layout", threadStartOptions.fields),
  "thread-view": d("Thread", "The thread open beside the list: its starter, messages and writing in it, opened in full or closed.", "layout", threadViewOptions.fields),
  "thread-join": d("Thread members", "A thread's members, and joining or leaving it: the one open beside the list, or the one shown.", "layout", threadJoinOptions.fields),
  "thread-archive": d("Archive thread", "Archiving a thread by hand, or taking it out of the archive: the one open beside the list, or the one shown.", "layout", threadArchiveOptions.fields),
  "threads-browser": d("Threads", "A button opening the channel's threads: joined, other active and archived, found by name, with a way to start one.", "layout", threadsBrowserOptions.fields),
  "channel-threads": d("Threads in the channel list", "Each channel's active threads the viewer joined, under it in the channel list.", "layout"),
  mentions: d("Mentions", "@name, @role and the words for everyone: suggested while writing, drawn in words, and the items that mention the viewer marked.", "either", mentionsOptions.fields),
  emoji: d("Emoji", "Every emoji by name and the space's own: suggested while writing after a colon, drawn in words, offered on pickers; the space's settings draw its emoji page.", "either", emojiOptions.fields),
  "share-to": d("Share to", "Puts an item into another place as a new item of the viewer's: copied parts, relations to the source, and a record of where it came from read by whoever the options name. In an item it's the button; in the layout, the dialog.", "either", shareToOptions.fields),
  poll: d("Poll", "Answers people choose among until a time, each person's latest vote counted once, with the results as of the end; in a composer, making one.", "item", pollOptions.fields),
  events: d("Events", "The space's scheduled events: how many are coming, as a button opening their list or a card, each on a page of its own with who gave each answer, repeating by rule, shared into the space's places, and made in steps. Inside items, an event a message shares, as its card.", "either", eventsOptions.fields),
  highlights: d("Highlights", "Stories a person keeps on their profile, by reference, each set opening in the story viewer; their owner makes new ones.", "layout", highlightsOptions.fields),
  publish: d("Publish", "In a place others follow, sends an item to them: the place relates to it, which only its writers may do; a published item says so.", "item", publishOptions.fields),
  "follow-into": d("Follow into", "Following the shown place into a place of the viewer's own: a record of the follow, and grants to whoever posts the place's copies; listed with Unfollow, and counted for those who manage it.", "layout", followOptions.fields),
  follow: d("Follow into (earlier name)", "Follow into, by the name it had first: following the shown place into a place of the viewer's own.", "layout", followOptions.fields),
  following: d("Following", "Following a person or a place: the viewer's follows relate to it, read by the follow button, counts, suggestions, notices and feeds alike. In the layout, the button for the person shown, the viewer's follow requests, or whether their account is private.", "layout", followingOptions.fields),
  lists: d("Lists", "Lists of people the viewer makes, public or private, each a feed of its members' posts: the viewer's lists with a way to make one, a list's header, or adding a person to lists from the menu on them.", "layout", listsOptions.fields),
  "notify-from": d("Notifications from", "Whom the viewer hears each kind of notice from: off, only people they follow, or everyone.", "layout", notifyFromOptions.fields),
  "export-data": d("Download your data", "An archive of what the viewer made, read through the API as them, to save as a zip; offered as a section of their settings.", "layout", exportDataOptions.fields),
  provenance: d("Where it came from", "On a copy, where it came from and when, for those who may read that, with a way to the original for its own readers.", "item", provenanceOptions.fields),
  feed: d("Feed", "The items: a channel's messages, a timeline, a community's posts.", "layout", feedOptions.fields),
  sort: d("Sort", "Choosing the order the feed is shown in.", "layout", sortOptions.fields),
  composer: d("Composer", "Writing something new into the space, or a comment into each item.", "either", composerOptions.fields),
  avatar: d("Author picture", "The picture of who wrote an item, opening them.", "item", avatarOptions.fields),
  byline: d("Byline", "Who wrote an item and when.", "item", bylineOptions.fields),
  heading: d("Post title", "An item's title, linking to it.", "item"),
  reactions: d("Reactions", "People mark an item: likes, emoji, votes.", "item", reactionsOptions.fields),
  "who-reacted": d("Who reacted", "The people behind each reaction, over the page.", "layout"),
  "day-divider": d("Day divider", "A line with the date above the first item of each day.", "item"),
  "reply-preview": d("Reply preview", "The message an item answers, as one line above it.", "item"),
  "item-tools": d("Message tools", "React, reply and start a thread from an item under the pointer.", "item", itemToolsOptions.fields),
  thread: d("Replies", "An item's replies: counted, nested in place, or opened beside the list.", "item", threadOptions.fields),
  "thread-panel": d("Thread panel", "An item's replies beside the list.", "layout"),
  repost: d("Repost", "Reposting and quoting an item.", "item", repostOptions.fields),
  quote: d("Quoted post", "What an item quotes, drawn inside it.", "item"),
  "included-by": d("Included by", "Who reposted or shared an item, over it, where it's drawn in their place.", "item", includedByOptions.fields),
  media: d("Image", "An item's picture.", "item"),
  embeds: d("Embeds", "Games and lists posted into an item.", "item"),
  attachments: d("Attachments", "The files an item carries: pictures and video in place, other files to download.", "item", attachmentsOptions.fields),
  video: d("Video player", "How an item's videos play: at their own shape with a frame before they play, muted while in view where feeds autoplay, with sound and time over them.", "item", videoOptions.fields),
  voice: d("Voice messages", "Recording a voice message from the composer, and drawing one as a player with its waveform, length and speeds.", "item", voiceOptions.fields),
  carousel: d("Carousel", "An item's several pictures and videos one at a time, with arrows, dots and a count.", "item", carouselOptions.fields),
  edit: d("Editing", "Changing the words of what one wrote, a mark that it was changed, and its earlier versions.", "item", editOptions.fields),
  "link-preview": d("Link preview", "A card for each link in an item, with the page's title, words and picture, read by the node.", "item", linkPreviewOptions.fields),
  pins: d("Pins", "Pinning items in the place shown, from an item's menu: inside items the mark and the line a pin leaves; in the layout, the button opening the pinned items.", "either", pinsOptions.fields),
  "space-invites": d("Invites", "The space's invite links, for its admins: who made each, uses, expiry, revoke; and pausing them. Drawn in the space's settings.", "layout", spaceInvitesOptions.fields),
  "audit-log": d("Audit log", "The space's history worded by rules, filtered by who and by action. Drawn in the space's settings.", "layout", auditLogOptions.fields),
  roles: d("Roles", "The space's named roles: each the core's role on the space, held by members an admin gives it to, shown with a name, a colour, apart in the member list or not, and mentionable or not. Names take the colour of the highest coloured role; the space's settings draw its page.", "layout", rolesOptions.fields),
  onboarding: d("Onboarding", "What a newcomer meets on joining: the space's questions, each option naming channels and roles, then its rules to agree to; and a button to answer again. The answers are the member's own; the channels they see follow from them, and a program holding an admin's being gives the roles they name.", "layout", onboardingOptions.fields),
  members: d("Member list", "Who's in the space, grouped by role.", "layout", membersOptions.fields),
  "person-card": d("Profile card", "A person shown beside where their name was opened.", "layout"),
  "person-modal": d("Full profile", "A person's whole profile with what the viewer shares with them, over the page.", "layout"),
  invite: d("Invite", "A link inviting people to the space, over the page.", "layout"),
  moderation: d("Moderation", "The space's members, each with the space's moderation actions (kick, ban…), each a bundle of the core's own acts, over the page.", "layout", moderationOptions.fields),
  confirm: d("Confirmation", "Asks before an action that opts in goes ahead, over the page.", "layout"),
  "space-profile": d("Profile here", "A member's own nickname, pronouns, flair or avatar for this space, shown in place of their own here only, over the page.", "layout", spaceProfileOptions.fields),
  "space-settings": d("Space settings", "The space's settings for whoever may change it, over the page.", "layout", spaceSettingsOptions.fields),
  "user-settings": d("User settings", "The viewer's account and appearance settings, over the page.", "layout", userSettingsOptions.fields),
  "community-header": d("Community header", "A banner, icon and name, with join and mod tools, each a part placed where the composition says.", "layout", communityHeaderOptions.fields),
  moderators: d("Moderators card", "A side card naming who moderates the space.", "layout", moderatorsOptions.fields),
  about: d("About card", "A side card about the space.", "layout"),
  stories: d("Stories", "Ephemeral posts from people the viewer follows, one at a time.", "layout", storiesOptions.fields),
  "site-nav": d("Site navigation", "The site's own pages, with icons, and its main action.", "layout", siteNavOptions.fields),
  account: d("Account switcher", "The viewer, switching to another account on this device.", "layout", accountOptions.fields),
  "who-to-follow": d("Who to follow", "People the viewer doesn't follow yet.", "layout", whoToFollowOptions.fields),
  tree: d("Page tree", "A notes vault's pages, nested.", "layout", treeOptions.fields),
  blocks: d("Blocks", "A page's title and blocks, each edited in a field of its own.", "layout"),
  document: d("Document", "What's shown as one document to write in: its title, then each of its items as a paragraph, Enter starting a new one.", "layout", documentOptions.fields),
  "slash-commands": d("Block menu", "Typing / at a line's start opens what the line can become (headings, lists, to-dos, quotes, code) or what can be put there (a page, a link to a page, a divider), filtered as you type.", "either", slashCommandsOptions.fields),
  "page-links": d("Page links", "Typing [[ suggests pages; choosing one writes a link to it and links the page to it.", "either", pageLinksOptions.fields),
  "page-actions": d("Page menu", "A … menu beside the page shown: add a page inside it, duplicate it.", "layout"),
  table: d("Table", "A database page as a table.", "layout"),
  links: d("Links", "A page's links, tags and backlinks.", "layout", linksOptions.fields),
  graph: d("Graph", "The vault's pages and their links, drawn.", "layout", graphOptions.fields),
  "message-search": d("Message search", "Searching the messages here, with from:, in:, has:, mentions: and dates.", "layout"),
  "search-panel": d("Search results", "The messages a search found, beside the conversation.", "layout"),
  "search-results": d("Search list", "Posts, people or places a standing search finds (posts with links, the most liked), drawn as the site draws them.", "layout"),
  "search-box": d("Search box", "Searching the site, suggesting people as you type.", "layout"),
  trends: d("Trending", "What many people are writing about lately, each leading to a search for it.", "layout", trendsOptions.fields),
  "note-search": d("Note search", "Searching every page's words in the vault.", "layout"),
};
