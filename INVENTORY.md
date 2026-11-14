# Inventory: the real platforms, what the prototype has, what's missing

For every feature of every platform, by feature, with counts, see `FEATURES.md`. This file is the screen-level survey of the five sites.

Written before Round 13's building, from memory of the real products as of 2025-2026; nothing was looked up this round. Lines marked **(unsure)** are details I'm not confident of. No real brand, logo, name or artwork is used in the prototype; only layout and UX are imitated.

The mapping, confirmed in the code (`public/urls.ts` `siteOf`, `public/sites.tsx` `plan`, `src/composition.ts` `PRESETS`):

| Site (before Round 13) | Stands for | Preset(s) | Routes |
| --- | --- | --- | --- |
| murmur.social | Twitter/X | `timeline`, `profile` | `/`, `/post/:id`, `/@:id` |
| porch.chat | Discord | `server`, `dms` | `/`, `/dm/:chat`, `/:server/:channel` |
| thicket.forum | Reddit | `forum` | `/`, `/c/:community/:post` |
| glimpse.photos | Instagram | `photos` | `/` |
| loam.notes | Obsidian / Notion | `notes` | `/`, `/:page`, `/graph` |

Every site also had, until Round 13, the same developer bar over the page (preset name, **Parts**, **My theme**, **Customise look**), which no real platform has.

## Lost since Round 6 (regressions)

Round 6 (`2c0016e`) replaced the five hand-written apps (`public/apps/*.tsx` at `e0c09ab`) with preset compositions. These were in the apps and aren't in the presets or modules. Each is a regression, fixed first.

| Site | Lost | Where it went |
| --- | --- | --- |
| porch | **Member list in DMs and group DMs.** The old `Members` took the server or, in a DM, the conversation itself. | The `dms` preset was written without `members` (and the module only reads the space, which for DMs is the viewer, not the conversation). No reason is recorded in Round 6's decisions; it reads as an omission. |
| porch | **Threads in DMs** (the old message list offered "reply in thread" in DMs too) | `dms` preset has no `thread` |
| porch | Server name heading over the channel list | `channels` shows only its label |
| porch | Per-conversation composer placeholder ("Message #general", "Message tomek") | `composer` has one fixed label |
| porch | Hover toolbar on a message (react, reply in thread), time shown on hover beside grouped messages | the reaction "+" is in the foot, hidden until hover; no hover time |
| porch | Member names led to the person (then to a murmur profile, which was itself wrong for Discord) | the link remains, still wrong for Discord |
| murmur | "Home" header over the timeline; "← Post" header on a post page | none |
| murmur | Right column (a shortcuts card) | no right column |
| murmur | Reply box under an opened post ("Post your reply") | `thread(count)` links only; replying is through the focused view's own reply box **(check: kept)** |
| murmur | Profile tabs row (only "Posts", but there) | none |
| thicket | Community banner with its icon | `title` only |
| thicket | "Create post" button opening the post form (the form is now always open above the feed) | `composer` always drawn |
| thicket | "N comments" on each post in the list | `thread(count)` shows a count glyph |
| thicket | "← back to posts" on a post page | `up` link kept **(check)** |
| thicket | Comment collapse and per-comment reply | kept in `thread` (`replies-toggle`, `reply-open`) |
| glimpse | Like and comment actions under each photo; comment field | kept |
| loam | "Search pages" filter, "+ Sub-page", "Duplicate as new page", add block, daily-note label | kept in `tree` and `blocks` |

## murmur (Twitter/X)

**The real platform.**
- Layout: three columns. Left: a nav sidebar (logo, Home, Explore, Notifications, Messages, Grok **(unsure of current list)**, Bookmarks, Communities, Premium, Profile, More), a large Post button, and at the bottom the account switcher (avatar, name, handle, "…" menu with "Add an existing account" and "Log out @handle"). Centre: the timeline column (about 600px) with a sticky header ("For you" / "Following" tabs), the inline composer, then posts. Right: a search box at the top, a "Subscribe to Premium" card, "What's happening" (trends), "Who to follow", and a footer of links.
- Navigation: the left nav; a post opens its own page with "← Post"; profile at `/handle`.
- Profile page: header bar with name and post count, banner image, large avatar overlapping it, "Edit profile" (own) or Follow / Following and a "…" menu (others), display name, handle, bio, location, website, "Joined <month year>", Following / Followers counts, "Followed by …" (mutuals), tabs Posts, Replies, Highlights **(unsure)**, Articles **(unsure)**, Media, Likes (own only now).
- Edit profile: a modal with banner and avatar pickers, Name, Bio, Location, Website, Birth date. The handle is changed elsewhere (Settings > Your account > Account information > Username).
- Composer: avatar, "What's happening?", a reply-audience control ("Everyone can reply"), media, GIF, poll, emoji, schedule, location; a circular character counter (280 for non-paid accounts); Post button.
- Item actions: reply (count), repost menu (Repost, Quote), like (count), views (count), bookmark, share; a "…" menu (follow/unfollow, mute, block, report, embed). Clicking the post opens its page.
- Search: the box in the right column; results at Explore with tabs Top, Latest, People, Media, Lists; advanced search with `from:`, `to:`, `since:`, `min_faves:` and the like.
- Settings and appearance: Settings and privacy (from "More") > Accessibility, display, and languages > Display: font size, colour (accent), background (Default, Dim, Lights out). No custom CSS.
- Customization: per person, only Display. Profile look: banner and avatar only.

**Ours (before Round 13).** Centre column only: composer, followed feed, byline with handle and time, repost with quote, reply count, like. Profile: a gradient banner, initial avatar, name, handle, bio, linked-persona note, Follow. A focused post with its reply box.

**Missing.** Left nav and account switcher; right column (search, trends, who to follow); timeline header and tabs; profile header bar, real banner and avatar images, counts, join date, tabs, Edit profile; display settings in the site; search; bookmarks, notifications, messages; view counts; "…" menu.

## porch (Discord)

**The real platform.**
- Layout: server rail (far left: Direct Messages button with the app's mark, a separator, server icons as rounded squares that become squircles when hovered or selected, a pill on the left edge for selected/unread, "Add a Server" (+), "Discover"); channel column (server name header with a dropdown: Server Settings, Invite People, Create Channel, Create Category, Notification Settings, Leave Server; then categories with channels); and at the bottom of the channel column the **user panel** (avatar with status dot, display name, username/status, mute mic, deafen, User Settings gear). Main: channel header (`#` name, topic, then icon buttons: Threads, Notification settings, Pinned messages, **Show Member List** toggle, a search box, Inbox, Help); messages grouped by author with day dividers; composer at the bottom ("Message #general") with + (upload), gift, GIF, stickers, emoji. Right: member list grouped by role (hoisted roles, then "Online — N", "Offline — N"), toggled by the header button and remembered.
- DMs: the rail's top button. Channel column becomes "Find or start a conversation", Friends, Nitro, Shop **(unsure of current order)**, then "Direct Messages +" listing DMs and group DMs. A group DM's header shows its icon and name (click to rename), and buttons for call, video call, pinned, **Add Friends to DM**, **Show Member List** (the member list toggle exists in group DMs), search. A one-to-one DM's right side shows the other person's profile panel (toggle "Show User Profile").
- Profiles: clicking a name or avatar opens the **profile popout** beside it: banner (colour or image), avatar with status, display name, username, pronouns, badges, "About Me", "Member Since" (Discord and this server), roles (in a server), a "Message @user" field, and a "View Full Profile" button. The **full profile modal** has banner, avatar, names, "Add Friend"/"Message", and tabs: About Me, **Mutual Servers**, **Mutual Friends**. Right-click on a member: Profile, Mention, Message, Call, Add Note, Add Friend, Roles (for admins), Kick, Ban **(unsure of the order)**.
- Identity: username (unique, lowercase), display name (global), per-server nickname, avatar, banner, about me, pronouns; per-server profile with Nitro **(unsure)**.
- Item actions: hover toolbar (Add Reaction, quick reactions, Reply, Create Thread, More); reaction chips under a message (click to add your own; hover shows who reacted; right-click "View Reactions" opens a who-reacted list by emoji); the reaction picker is a searchable emoji grid with categories and frequently used.
- Creating: "Add a Server" > Create My Own > for me and my friends / a club or community > name and icon. Group DMs: the "+" by Direct Messages, pick friends; renaming a group DM by clicking its name in the header.
- Settings and appearance: User Settings (gear) is a full-screen layer with a sidebar: My Account, Profiles, Privacy & Safety, … App Settings > **Appearance** (theme light/dark/sync, colour themes with Nitro, message display compact/cozy, chat font scaling, zoom). No custom CSS in the official client.
- Server Settings (owners and roles with Manage Server): Overview (name, icon, banner), Roles (create, order, colour, display separately, permissions per role, members), Emoji, Stickers, Moderation, Audit Log, Bans, Community, Integrations **(unsure of the exact list)**. Per-channel permission overwrites in Edit Channel > Permissions.
- Search: the header search box with filters `from:`, `mentions:`, `has:` (link, embed, file, image, video, sound, sticker), `before:`, `during:`, `after:`, `in:`, `pinned:`; results in a right panel, sortable newest, oldest, most relevant.

**Ours.** Rail (home and servers, initial avatars), channel list (servers: contained channels; DMs: held chats), channel title and topic, grouped messages with clock times, pins mark, game and list embeds, reactions with a five-emoji picker, thread panel, composer, member list grouped by `mod` (servers only).

**Wrong: replies.** Ours treats a reply as a message *inside* the replied-to message, opened in a side panel (`thread(panel)`): a Slack-style thread. Discord's reply is a new message in the same channel, sent from a "Replying to <name>" bar over the composer (with a mention toggle and ×), drawn with a one-line quoted preview above it (the author's avatar and name, a snippet); clicking the preview jumps to the original and highlights it, loading history if needed; a reply to a deleted message says "Original message was deleted". Discord's threads are a separate feature (a sub-channel started from a message, listed under the channel and in the Threads popout).

**Wrong: whole-view re-renders.** Reported by the user as two one-frame glitches: a "Loading…" flash and the rail drawn twice as wide. Measured causes (DECISIONS-PROVISIONAL Round 13, Frame glitches): the browser made the whole page again on every navigation (the viewport was keyed on the URL), every read then started from "loading" even for answers already held, and `Show` drew the words "Loading…", which in the 60px rail widened it to 126px. Also found: message rows drawn as "…", message text a frame after its row, and the address bar a frame behind. Fixed in Round 13.

**Missing.** Member list in DMs (regression) and its header toggle; user panel; server-name header with its menu; profile popout and full profile modal with mutual servers; right-click member menu; who-reacted view; a real emoji picker; create server, create group DM, rename group DM; header icons (pins, threads, search); message search with filters; User Settings > Appearance; Server Settings (overview, roles); categories; day dividers; hover toolbar; status dots.

## thicket (Reddit)

**The real platform** (the current "new new" Reddit, 2024-2026):
- Layout: top bar (logo, search with "in r/community" scoping, Create (+), inbox, avatar menu); left sidebar (Home, Popular, Explore **(unsure)**, All; Recent; Communities with "Create a community"; Resources); main column; right column on community pages.
- Community page: banner image, community icon overlapping it, `r/name` title, Create Post, Join/Joined, notification bell, "…"; sort bar (Best, Hot, New, Top with a time range, Rising) and view (card/compact); posts as cards: votes (up, score, down) on the left on old layouts, a row under the post on new (up, score, down, comments count, award, share); right side cards: About (description, created date, members, online, ranked by size **(unsure)**), community bookmarks, rules, moderators ("Message the mods", list).
- Post page: post with votes, flair, body; "Add a comment" editor; sort comments (Best, Top, New, Controversial, Old, Q&A); nested comments with collapse lines, reply, share, "…".
- User pages (`u/name`): banner, avatar, display name, `u/name`, Follow, Chat; tabs Overview, Posts, Comments, Saved/Hidden/Upvoted/Downvoted (own), History **(unsure)**; right card with post karma, comment karma, cake day, trophies, moderator-of list.
- Composer: Create post page with tabs Text, Images & Video, Link, Poll; title required (300 chars), body with a rich editor or markdown mode, flair, NSFW/spoiler tags.
- Search: results with tabs Posts, Communities, Comments, Media, People; filters sort (Relevance, Hot, Top, New, Comment count) and time; scoped to a community from inside it.
- Appearance: per person, Settings > Preferences > display (dark mode is in the avatar menu). Community styling lives in **Mod Tools > Look and Feel / Community Appearance**: banner, icon, colours (base, highlight), post flair, user flair. Old Reddit allowed CSS for a community ("custom stylesheet" in subreddit settings).

**Ours.** Community switcher as a row, title and topic, sort (hot, newest, top), always-open composer with title, cards with side votes, byline, heading, nested comments to depth 6, about card.

**Missing.** Community banner and icon, Join, Create Post button (regression), user pages with karma and tabs, left sidebar, search with filters, comment sort, comment count text (regression), mod tools (community look, rules, moderators), create community, post flair.

## glimpse (Instagram)

**The real platform.**
- Layout (web): a left nav rail (logo, Home, Search, Explore, Reels, Messages, Notifications, Create, Profile, More); feed centre column (about 470px) with stories tray at the top; right column with the account switcher and "Suggested for you".
- Feed post: header (avatar, username, time, "…"), image or carousel, action row (like, comment, share, save on the right), likes count ("Liked by x and others"), caption, "View all N comments", "Add a comment…".
- Post modal: clicking a grid tile or "View all comments" opens a modal: image on the left, header, comments, actions and comment field on the right; arrows to the previous and next post.
- Stories: tray of rings, a full-screen viewer with progress bars, tap or arrows to step, pause on hold, reply field **(unsure on web)**.
- Profile: header with avatar (ring when there's a story), username, Follow/Following/Message (others) or Edit profile/View archive (own), counts posts / followers / following, display name, bio, link; **highlights** (circles under the header); tabs Posts (a 3-column grid of square tiles with like and comment counts on hover), Reels, Saved (own), Tagged.
- Edit profile: photo, website, bio, gender, show account suggestions.
- Search: a sliding panel with a field and recent searches; results are accounts, hashtags and places.
- Appearance: Settings > "Switch appearance" (light, dark) in the More menu. No styling of profiles.

**Ours.** Stories tray and viewer, the feed of followed galleries, byline, image, double-click like, likes count, nested comments, comment field.

**Missing.** Left nav rail, right column, profile page (header with counts, highlights, grid), post modal, search, edit profile, save, share.

## loam (Obsidian / Notion)

**The real platform** (Obsidian, with Notion where it differs):
- Layout: ribbon (narrow icon strip: open graph, command palette, daily note, templates); left sidebar with tabs (Files, Search, Bookmarks) and the file tree (folders, notes, drag to move, new note and new folder buttons); centre: tabs of open notes, each with a title, the editor (live preview of markdown) and a view mode toggle; right sidebar: Backlinks (linked and unlinked mentions), Outgoing links, Tags, Outline, local graph. Status bar: backlinks count, word and character count.
- Graph view: a force-directed graph with search, filters (tags, attachments, orphans), groups by colour, forces sliders; local graph per note.
- Notion: sidebar with workspace switcher, Search, Home, Inbox, page tree with nested pages; page with cover image, icon, title, block editor with "/" commands, drag handles per block; databases as table/board/calendar/gallery views.
- Search: full-text across the vault with operators (`path:`, `file:`, `tag:`, `line:`), results grouped by file with matched lines.
- Settings and appearance: Settings > Appearance (base colour scheme, accent, fonts, themes from the community, **CSS snippets** in the vault's `.obsidian/snippets`).

**Ours.** File tree with a filter and a new-page button, page title and ordered blocks, sub-page and duplicate, database as a table, wiki links, tags, backlinks, a vault graph.

**Missing.** Right sidebar (backlinks, outgoing, tags, outline, local graph) as a region of its own; search with operators; tabs of open notes; ribbon; status bar counts; a single-document editor (blocks are one editor each); slash commands; cover and icon.

## Homepages (no single counterpart)

Wren's "lighthouse" page is a public page; it imitates a personal homepage (Neocities, Carrd, the MySpace profile page). **(unsure)** which site the user means it to live on; nothing shows pages outside loam today.

## Where customization lives on each platform (the target for Round 13)

| Customization | Real platform's place | Ours, after Round 13 |
| --- | --- | --- |
| Viewer's look of the site | X: Settings > Display; Discord: User Settings > Appearance; Reddit: avatar menu > dark mode; Instagram: More > Switch appearance; Obsidian: Settings > Appearance | the browser shell (the viewer's client theme and its CSS editor work across every site, like a browser's extension or site settings) |
| A space's look for everyone | Discord: Server Settings (Overview: icon, banner); Reddit: Mod Tools > Community appearance (old Reddit: CSS); X: profile banner and avatar | the space's own settings, for its owner |
| What a space is made of (modules) | no real counterpart; a developer tool | the space's settings, for its owner, under a developer section |
| Whether someone else's style is drawn | none | the browser's site information popup (the lock) |

## After Round 13: defects found by looking at the screenshots

Checked against the real platforms. *Fixed* ones say how; the rest are open.

**Roomful**
- *Fixed:* about 50px of empty space after every message, grouped ones too. Cause: a message's inside is a column of regions (day divider, the message, its hover tools), and the item's flex `gap` was given between them even when they drew nothing visible (a divider on a day that doesn't start, tools off hover), about 20px; and the reactions row always drew its add-reaction button, invisible until hover but taking its height. Now a column item has no gap between regions, and reactions draw nothing until someone has reacted (reacting starts from the hover tools, as Discord's does). A run of messages is about 2px apart, groups about 14px.
- *Fixed:* messages out of time order (12:16 PM, 12:19 PM, 7:28 AM, 7:16 AM…). The order was the core's: it lists a container's items by (op time in ms, id), and the seed made several ops within one millisecond, which then listed by id. The times shown were right (each message's authored time). The seed now gives each op its own millisecond. The core finding: items made in the same millisecond have no defined order; a per-device sequence in the key would give one.
- *Fixed:* no dates. Messages now say "Today at", "Yesterday at" or the date, and a dated line marks the first message of each day (`day-divider`, placed by the list's `data-day-start` mark).
- *Fixed:* "2 replies" floating mid-row: a thread is now a box under the message ("2 replies ›"), on a row of its own.
- *Fixed:* the empty add-reaction circle under messages with no reactions.
- *Partly fixed:* addresses. Now Discord's shape, `/channels/<server>/<channel>` and `/channels/@me/<conversation>` (old `/dm/…` and `/<server>/…` addresses still open). Still open: every id is the 43-character key. A readable address needs a short stable id per space. A prefix of the key would mean reading keys, which the rules forbid; an alias table per device would differ between devices, so shared links would break. That needs the core to give spaces a short id, or the user to choose the alias scheme. A display-only name slug is possible once links carry the name; today `links.sub(id)` gets only the id.
- *Fixed (Round 18):* the day divider was drawn as a left column (the item's old fixed grid) and its text wasn't centred; it's now a line across with the date between.
- Open: no unread markers or mention highlighting; no typing indicator or presence drawn (the motion styles exist).

**Threadhouse**
- *Fixed:* each card showed its text above its title. The title is now a region of its own between the byline and the text.
- *Fixed:* the community list showed bare icons. It now shows names, as Reddit's left sidebar does.
- *Fixed:* the About card stretched to the bottom of the column.
- Open: "Joined" can't be pressed (joining needs per-prop rights); "Create a community" is an icon without its words; no user pages or karma; no comment sort; addresses are raw keys.

**Photoloop**
- *Fixed:* the caption sat above the photo and the comment field had the full markdown toolbar. A post is now: who, the photo, its actions, the caption, comments, then a one-line "Add a comment…" field.
- Open: no "N likes" line or "View all N comments"; no save or share actions; no post modal, profile grid or highlights; the stories tray isn't scrollable with arrows.

**Quipline**
- *Fixed (Round 18):* reposts were drawn as a quote card (now the original with "X reposted" above); the composer had a markdown toolbar; dates read 11/13/2026 (now "Nov 13"); the Post button went home (now a composer over the page); no trends (now in the side column).
- Open: Explore, Notifications, Messages and Bookmarks are in the nav but have no pages; no view counts, bookmark or share in the action row; profile addresses are raw keys rather than `@handle` (looking a being up by handle needs an index of handles).

**Jotter**
- Open: addresses are raw keys rather than a title slug and id (as Notion's are); blocks are separate editors rather than one document; no outline panel; the graph shows on the vault's home rather than as its own view; "Add a block" and the other page buttons look like a form's, not an editor's.

## After Round 19

Checked against the real platforms from the screenshots of each new surface (`screenshots/50-*` to `62-*`).

**Quipline**
- *Fixed:* Explore, Notifications, Messages and Bookmarks have pages, each a composition of floor modules: Notifications under All and Mentions with likes grouped ("dae and tomek liked your post") and replies drawn whole, a count on the nav until seen; Explore's search and trends; Bookmarks from a post's bookmark; Messages as conversations beside the open one, the viewer's own as bubbles at the end. The right column's cards share their edges. Trends are topics, not plain words.
- Open: Explore has no tabs; posts' "…" holds Mute and Block but not report, embed or follow; no view counts or share.

**Roomful**
- *Fixed:* mentions of you, a role you hold or everyone are highlighted; `@` and `:` suggest people, roles and emoji, the server's own included; any emoji on the picker; the Inbox under the header's button; the notification bell per channel and server; Forward with "Forwarded" and where from; Block folds a person's messages.
- Open: no unread markers, typing or presence; Forward has no search, note or multi-select.

**Threadhouse**
- *Fixed:* post flair and user flair; Crosspost; follow a post and a community's notifications.
- Open: Join can't be used (rights per prop); no user pages or karma; flair has no colours; the community bell sits under the banner.

**Photoloop**
- *Fixed:* a person's profile with Instagram's header over a 3:4 grid with counts on hover, each post opening over it with previous and next; Save; Restrict, Mute and Block.
- Open: no highlights, Reels or Tagged content, notifications panel or home-feed modal.

**Jotter**
- *Fixed:* a page is one document; the form-like page buttons are a "…" menu (the Jotter agent).
- Open: no slash commands, block types or drag.

**Every site** has an original illustration for its empty states.

## After Round 20

Checked against the real platforms from the screenshots of each new surface (`screenshots/63-*` to `92-*`).

**Quipline**
- *Fixed:* Explore has X's tabs (For You, Trending, News, Sports, Entertainment); X's poll in the composer; uploaded avatars and banners with Edit profile's pickers and crop.
- Open: the tabs' content is the stand-ins' (no ranking, news source or topics); the poll composer's placeholder stays "What's happening?"; no settings page, so no data export.

**Roomful**
- *Fixed:* unread pills and mention counts on servers, channels and the DMs button; the NEW line, the "N new messages" bar, Mark As Read, the inbox's Unreads; typing; presence in the member list, the user panel and the card; "Use Server Default" and timed mutes on the bell; Forward with search, several places, a note and attachments; pins and the Pinned Messages popout; Server Settings → Emoji, Invites and Audit Log; threads from messages and from nothing, under their channel, in the side panel and the Threads popout, archived; a forum channel with tags, list and gallery; polls; events; announcement channels with Publish and Follow, copies by the source's being; Download your data; server icons, avatars and a per-server avatar.
- Open: no mark unread; the NEW line and day divider are two lines; 1:1 DM avatars carry no status; no UI makes announcement or forum channels; copies don't carry the source server's icon or attachments; thread boxes name people by their own name, not their server nickname; no forum guidelines or post search; the Forward dialog's places show letters, not icons.

**Threadhouse**
- *Fixed:* the bell beside Join in the header row; Follow post only on a post's own page; post and user flair in colours, edited in Mod tools; Reddit's Poll post type; the Mod log; the community's icon and banner.
- Open: Join still can't be used (rights per prop); no user pages or karma; the expanded composer squeezes the sort bar.

**Photoloop**
- *Fixed:* the notifications panel out of the nav, by age, with post pictures; the home feed's "View all N comments" and comment button open the post modal; bare usernames; stories posted from the tray, seen rings, replies into DMs; highlights on the profile; profile pictures. The red, "scrolled" profile was another page's owner stylesheet (Round 20 decisions); owner styles are now per page.
- Open: Follow back doesn't show (no Photoloop follow of its own); the post modal's comment field sits above the like bar; no Reels or Tagged content; no story viewers list (views aren't ops); stories don't expire (CF12).

**Jotter**
- *Fixed:* Notion's "/" menu with block types and inserts; `[[` page links; handles to add, drag and turn blocks; an open page follows a reorder from another device.
- Open: to-dos aren't checkboxes; the block menu opens below the handle without search; links in the editor can't be followed.

## After Round 21

Checked against the real platforms from the screenshots of each new surface (`screenshots/r21-*`); what each helper compared from memory, because the platform's help pages refuse automated fetches, is said in its DECISIONS subsection.

**Roomful**
- *Fixed:* Forward, the rail, the DM list and search draw each place by one rule (`placePicture`), so servers show their icons; announcement copies carry the source's files and the source server's icon; the header marks an announcement channel by its megaphone; Discord's Create Channel (Text, Forum, Announcement, private), from the server menu and the list's +; the NEW mark and the day divider are one line; followers of an announcement channel are read by its managers; roles with colours, display separately, mentionable, members, deletion; onboarding questions and rules, with Channels & Roles; events with an own page, answers, repeats, sharing into a channel and cancelling; friends (All, Pending, Add Friend); voice messages recorded and played with a waveform and speeds; "About this community" no longer left in pond people's header by the layout steps.
- Open: no Voice, Stage or Media channels and no categories; Create Channel's footer band doesn't reach the dialog's edges and Private Channel has no "add members or roles" step; the merged divider centres the date in the space left of NEW; a group DM without a picture shows an initial; Roles has no Permissions tab, @everyone, icon, custom colour, reorder or unsaved-changes bar; onboarding is a dialog, not Discord's page, with no Server Guide; no Edit Event or Start Event; no Online or Blocked friends tabs and the home header keeps the chat tools; a voice message is a pill, not Discord's card; several pictures stack instead of Discord's mosaic; the Discord poll steps in the click-through failed in some runs (cause not found).

**Quipline**
- *Fixed:* Follow, Follow back, Following (Unfollow on hover), Requested; Protect your posts with follower requests; Lists (Your Lists, a list's timeline, Pick a List); Settings with whom notices come from; More as a menu; videos play inline, muted while in view; a protected profile says so around its posts.
- Open: settings is one column, not X's sections beside the open one; a declined requester keeps seeing Requested, and there's no "accepted your request" notice; X's own video controls aren't imitated.

**Threadhouse**
- *Fixed:* a side card of upcoming events; carousels for several pictures (tests only: no seeded gallery post).
- Open: as after Round 20 (Join, user pages, karma, the squeezed sort bar).

**Photoloop**
- *Fixed:* Follow back, Following and Requested on profiles and in the notifications panel, Suggested for you from follows, the home feed from follows; private accounts and Settings; Create with up to 20 photos and videos; albums as carousels with dots, marked on profile tiles; Reels as a 9:16 tab; videos loop muted with a sound button.
- Open: Following has no menu and there's no Message button; Create is one dialog, not Instagram's steps; someone without a pictures place is told there's nowhere to post.

**Jotter**
- *Fixed:* a block's type and a to-do's tick are props, markdown only a shortcut; real checkboxes, ticked by click or Ctrl+Enter, seen on other devices; the block menu opens beside the handle with Search actions…, Turn into, Duplicate, Move to and Delete; numbered items show numbers; headings have space above; the drop line is over the ghost; links in the editor are followed.
- Open: the checkbox is the browser's own; no Color, Copy link, Comment or AI items and no shortcut hints in the menu; the handle and menu aren't reachable by keyboard; the cursor can enter a divider; code blocks have no language.

**Every site**
- *Fixed:* axe finds nothing on any surface the click-through reaches (contrast inside an owner-styled space excepted: the owner's colours); landmarks with one `main` per page, skip links on Quipline, Roomful and Threadhouse; menus, the tab strip, toolbars and radio groups by arrow keys; new messages, typing and outcomes said to screen readers; every animation follows the person's and the system's reduced motion; owner stylesheets attach to a page, a site or the whole space.
- Open: lists have j/k but not Page Up/Down; every list is labelled "Items"; the reaction picker's arrows move one emoji at a time; Roomful's and Quipline's accent buttons have black text where Discord and X use white.
