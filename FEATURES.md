# Features: every platform's features, by feature

The feature inventory the floor is built against. `INVENTORY.md` is a screen-level survey of five platforms (layouts, profiles, a few actions); this file is organised by **feature**, because composition makes most features a floor: each feature is a general module or a module option available to every site, and a platform is a preset composition, module options and a skin (DECISIONS-PROVISIONAL Rounds 6, 8, 9, 13; `~/git/interact/docs/design.md` lines 5-19).

Written 2026-11-14 on branch `features` from `master` at `8ad12af`. Research and writing only; no code changed. Updated in Round 18 (branch `solid`): rows IDN-03, MOD-01, MOD-03 and DSC-06 for the modules built, gaps AG-5, AG-6, AG-20 and AG-22 for what the coordinator relayed as settled, and the counts in sections 4 and 5 recounted from the rows. Updated in Round 19 (branch `floor2`): the rows of the modules built (notifications, mentions, mute, block and restrict, attachments, editing, link previews, emoji, bookmarks, sharing, the picture grid and post modal, flair, profiles, one-document notes, tokens for programs), gaps AG-18, AG-20 and AG-22 for what was built and what the user said, and the counts recounted. Updated in Round 20 (branch `floor3`): the rows of the modules built (read state, typing, presence, pins, the audit log, invites per space, threads and forum channels, flair colours, polls, events, stories and highlights, announcement follow, data export, the slash menu and block handles, uploaded pictures), gaps AG-1, AG-6 and AG-22 for what was built, and the counts recounted by `scripts/feature-counts.ts`.  Updated in Round 21 (branch `floor4-graph`): the social graph rows (following, follow requests and private accounts, friends, lists, suggestions, counts), whom notices come from, the following feed, and gaps AG-12 and AG-21 for what was built. Updated in Round 21 (branch `floor4`): the rows of the modules built (following, follow requests, friends, lists, whom notices come from, Create Channel, roles, onboarding, events, video, voice messages, albums, typed blocks and to-dos, the accessibility work), gap AG-1 for modules decoding their own kinds, and the counts recounted by `scripts/feature-counts.ts`.

## How to read this

- **One row per feature**, at the level of a module or a module option. Where platforms differ, the differences are listed as the options of one feature, not as separate features (reply styles, reaction sets, vote types). A feature that is a distinct capability (Discord's thread auto-archive, Zulip's topic move) gets its own row even if only one platform has it, because it needs its own mechanism.
- **Primitives, not one platform's bundle.** Where platforms ship an action that bundles several effects (Discord's kick and ban, Mastodon's limit, X's block, Instagram's story, Discord's permission model), the rows are the independent primitives and a table maps each platform's action onto them: moderation (2.12), mute and block (2.2), ephemeral items (2.21), permissions (2.13). Reactions, replies, following and feeds are written as one capability with options for the same reason (their area introductions say how).
- **Who**: platform codes (table below). `@chat`, `@micro`, `@forum`, `@photo`, `@gen`, `@notes`, `@other` and `@all` stand for whole groups; `-XX` removes one. Rows with `—` are things the prototype has that no listed platform has; they are listed for completeness and **left out of every count**.
- **Proto**: whether the prototype has it, checked by reading `public/space/modules/`, `public/space/`, `public/text/`, `src/` and `src/composition.ts` at `8ad12af`, with the file that shows it. **Y** the feature works in the prototype for a person using it. **P** some of it works (what's missing is said). **N** nothing a person can use, even where the core has the mechanism (that's said in Needs).
- **Module**: the floor module it belongs to. Existing modules are the names in `public/space/modules.tsx` (`feed`, `thread`, …). Names starting with `+` are **proposed** new modules: module boundaries are the user's decision (`~/.claude/CLAUDE.md`), so every `+` name is a grouping offered to decide on, not a design. Where a feature is a composition of existing and proposed modules, all are listed.
- **Needs**: what it needs from the core or from the prototype's architecture. Codes are in the legend below; CF numbers are DECISIONS-PROVISIONAL's core findings. Codes marked *has* are already in the core (`~/git/exoplace/antisocial/docs/findings.md`) but not used by the prototype.
- **Sources**: under each area. Facts were checked this session against official help centres and developer docs where they could be fetched; `support.discord.com`, `help.x.com`, `support.reddithelp.com` (articles), `help.evernote.com`, `help.tumblr.com` and the Threads help centre refused automated fetches (403) or didn't load, so facts from them are from search snippets of those pages or from secondary sources, and are marked. **(unverified)** marks anything from knowledge alone (to mid-2026) that wasn't checked this session. **(2025)**, **(2026)** mark recent changes; **[plan]** and **[region]** mark plan- or region-limited features.

### Platform codes

| Group | Codes |
| --- | --- |
| Chat and messaging (`@chat`) | DC Discord, SL Slack, TM Microsoft Teams, ZU Zulip, MX Matrix/Element, TG Telegram, WA WhatsApp, SG Signal, MS Messenger, IM iMessage, MM Mattermost/Rocket.Chat |
| Microblogging and threads (`@micro`) | X X/Twitter, BS Bluesky, MA Mastodon and the fediverse, TH Threads |
| Forums and communities (`@forum`) | RD Reddit, DI Discourse, LE Lemmy, HN Hacker News, TU Tumblr |
| Photo and video (`@photo`) | IG Instagram, TT TikTok, YT YouTube (community posts, comments, live chat), PI Pinterest, SC Snapchat, BR BeReal, TW Twitch chat |
| Professional and general (`@gen`) | FB Facebook (feed, groups, pages, events, Marketplace), LI LinkedIn |
| Notes and docs (`@notes`) | NO Notion, OB Obsidian, LS Logseq, RO Roam, AP Apple Notes, ON OneNote, KE Google Keep, EV Evernote, CO Coda (now Superhuman Docs), AT Anytype |
| Others (`@other`) | WC WeChat, LN LINE, SU Substack, PT Patreon, SE Stack Exchange/Quora, ND Nextdoor, GD Google Docs |

### Needs codes

| Code | Meaning | Where it stands |
| --- | --- | --- |
| PPR | Rights per prop: a role that may set some props of a scope and not others | Not in the core. Round 13's four blocked items (DECISIONS-PROVISIONAL "Owners and permissions") |
| OVR | Allow/deny overwrites per scope for a role principal or a being, inherited from the parent scope, resolved in a fixed order | Not in the core. The core has grants to `role@scope` and a deny that bans from every role (findings Round 19); not a deny of one verb for one role in one child |
| HIER | Ordered roles: who may grant, revoke or act on whom by position | Not in the core: roles aren't ordered; `admin` may grant anything |
| MAY | Asking whether a being may do something | CF13 |
| IDX | A search index in the core | CF14; the prototype's stand-in is `src/search.ts` |
| CNT | Counts past one fetch (likes, votes, members, views) | CF3 |
| VIEW | Recording that something was seen (view counts, read receipts, seen-by) | Not in the core: reads aren't ops. Signals (*has*) are ephemeral |
| FAN | Fan-out cost per subscriber | CF5 |
| SEQ | Defined order for items made in one millisecond | CF15 |
| SID | Short stable ids for spaces and items (addresses, vanity URLs) | CF16 |
| NAME | Unique names in a namespace (handles, `r/name`, vanity URLs) | Not in the core: nothing checks uniqueness (Round 13 Identity) |
| KEY | Keys imported, exported or signed outside a World (device-held keys, recovery) | CF9; also CF10 (`self` all or nothing), CF11 (passkeys can't sign ops) |
| DEL | Removing an item from listings, and erasing it | Not in the core: "no listing removes anything today" (findings Round 23 point 5); `hides` relations hide from one container. Erasure of signed, replicated ops is open (see AG-5) |
| RUN | Something acting on its own (scheduled sends, expiry, reminders, bots, feed generators, auto-archive) | Not in the core by design: "nothing runs by itself" (findings Round 9); needs a being whose key a runner holds |
| RTC | Real-time media (voice, video, screen) | Not in the core or the prototype: no media plane |
| PUSH | Delivering notifications to a device that isn't connected | Not in the core or the prototype (Round 7: no native shells) |
| PAY | Payments and payouts | Outside the core; nothing in the prototype |
| XBAN | Bans that reach other scopes | Open in the core (findings "Still open") |
| META | Hiding who acts, when, from whoever serves a sealed scope | Open: a sealed scope still shows actors, verbs, times (findings Round 6) |
| FIELD | Visibility per field within one scope | Not possible: "visibility per field within one scope still isn't possible" (findings Round 9) |
| ANON | Acting for a group without readers learning who | Not in the core: `via` shows "carol (via bob)" (findings Round 9) |
| RULEX | Rules as data that relate, create, grant or refuse | Rules today "can only set props" (findings Round 7) |
| EDGE | Something at the node's edge that fetches or calls out (link previews, GIF providers, translation, link verification) | Not in the prototype; outside the core |
| SIG | Signals: signed, ephemeral, served to readers, gone after 30 s (presence, typing) | *has* (findings Round 9) |
| SEAL | Sealed scopes, keys per epoch per reader, history per reader | *has* (findings Rounds 6, 8) |
| TREE | Membership trees and group keys | *has* (findings Round 12) |
| HIDE | Per-viewer hidden values with commitments | *has* (findings Round 20) |
| VIA | Acting on someone's behalf (`delegate`) | *has* (findings Round 9) |
| BAN | Deny of `*`, cancel of concurrent ops | *has* (findings Rounds 19, 21) |
| VERB | Kind verbs that name the role they need | *has* (findings Round 19) |
| TEXT | Text CRDT (Loro) | *has*; used by the prototype for blocks |
| BLOB | Blobs attached to scopes, readable by the scope's readers | *has*; used for images. CF g16 (blobs held in memory on a disk world) |
| INBOX | Every being has an inbox anyone may write to | *has* (findings Round 5) |
| AG-n | An architecture gap: something the current architecture can't express without a special case | See "Architecture gaps" |

CF numbering: CF1-CF16 are master's list (DECISIONS-PROVISIONAL, after Round 11). The `gaps` branch adds a second run numbered 14-19 (durable keys, kinds listing, blobs in memory, close, memory growth, empty role lists); they're cited here as CF g14-CF g19, since the numbers clash until that branch is merged and renumbered.

## 1. The platforms

The 46 coded platforms are the brief's list plus seven others. Each is counted in the matrix. Notes on scope and recent changes:

- **Chat.** Discord (servers, DMs, voice, forums, apps); Slack (workspaces, Connect, huddles, canvases, lists, workflows); Teams (teams, channels incl. shared and private, meetings, chat); Zulip (channels with topics); Matrix with Element as its reference client (rooms, spaces, federation, E2EE); Telegram (chats, groups up to 200,000, channels, topics, bots, Mini Apps, Stars); WhatsApp (chats, groups up to 1,024, communities, channels, status); Signal; Messenger; iMessage (with RCS since iOS 18); Mattermost and Rocket.Chat together (self-hosted Slack-likes; Rocket.Chat has native Matrix federation, Mattermost has Playbooks).
- **Microblogging.** X; Bluesky (AT Protocol); Mastodon standing for the ActivityPub fediverse's microblogs (Misskey, Pleroma, GoToSocial differ in detail); Threads (with opt-in fediverse sharing).
- **Forums.** Reddit; Discourse; Lemmy (with PieFed and Kbin-likes); Hacker News (standing for minimal link aggregators: Lobsters is close); Tumblr.
- **Photo and video.** Instagram; TikTok (US operations under the TikTok USDS Joint Venture since 23 January 2026 [region]); YouTube's social surfaces (community posts, comments, live chat, memberships, not the video catalogue itself); Pinterest; Snapchat; BeReal; Twitch's chat and community features (not video delivery).
- **General.** Facebook (feed, groups, pages, events, Marketplace, Messenger integration); LinkedIn.
- **Notes.** Notion; Obsidian; Logseq (file version, and the DB version, public beta 2.0.1 on 2026-07-13); Roam; Apple Notes; OneNote; Google Keep; Evernote; Coda (renamed Superhuman Docs in 2026); Anytype.

**Others included, and why.**

| Code | Platform | Why it's major enough to count |
| --- | --- | --- |
| WC | WeChat | The largest messaging platform by users (over a billion), and the reference for messaging as a platform: Moments (a friends-only feed), Mini Programs, Pay, official accounts. Its features are mostly unverified here (its help pages are in Chinese and weren't fetched). |
| LN | LINE | Dominant chat in Japan, Taiwan and Thailand; stickers as an economy, official accounts, LINE Pay, VOOM feed. |
| SU | Substack | Newsletters with comments, Notes (a microblog), chat, subscriptions, podcasts: the reference for paid writing. |
| PT | Patreon | Creator memberships with tiers, posts by tier, community chats: the reference for paywalled community. |
| SE | Stack Exchange / Quora | Question and answer sites: accepted answers, reputation-gated privileges, duplicate closing, bounties. No platform in the brief has Q&A as its core. |
| ND | Nextdoor | Neighbourhood-scoped social network: membership by verified address, local marketplace, alerts. The reference for place-scoped communities. |
| GD | Google Docs (and Microsoft Word online, Confluence) | The reference for real-time collaborative documents: suggestions, comments with assignment, version history. The notes apps borrow from it. |

**Considered and not coded**, with the reason:

- *Retired or shrinking:* Skype (closed May 2025, unverified date); Workplace from Meta (closing through 2025-2026, unverified dates); Cohost (closed 2024); X Communities (shut down May 2026; their features are kept here under the Who of other platforms; source below); Clubhouse (now mostly a chat app); Reddit's public chat channels (shut down November 2025).
- *Covered by a coded platform:* Douyin and Kuaishou (TikTok), Xiaohongshu/RedNote (Instagram and Pinterest), Weibo (X), VK (Facebook and Telegram), QQ (WeChat), KakaoTalk (LINE), Google Chat and Zoom Team Chat (Slack and Teams), Kick (Twitch), Pixelfed (Instagram on ActivityPub), PeerTube (YouTube on ActivityPub), Misskey and friends (Mastodon), Medium (Substack and LinkedIn articles), Bear, Joplin, Craft, Standard Notes (Apple Notes and Obsidian), Tana, Capacities, Heptabase (Anytype, Logseq, Obsidian Canvas), AppFlowy, AFFiNE (Notion), Microsoft Loop (Notion and Teams), Confluence (Google Docs and Notion), GitHub Discussions (Discourse).
- *Not social or notes:* email (adapters may still want it), dating apps (their matching is a feature set of its own, unverified in scope), multiplayer games' social layers.

**Sources.** TikTok USDS: https://newsroom.tiktok.com/announcement-from-the-new-tiktok-usds-joint-venture-llc?lang=en. X Communities shutdown: https://techcrunch.com/2026/04/23/x-is-shutting-down-communities-because-of-low-usage-and-lots-of-spam/ (secondary). Reddit public chat channels: https://piunikaweb.com/2025/10/09/reddit-pulling-the-plug-on-public-chat-channels/ (secondary). Logseq DB beta: https://github.com/logseq/logseq/. Coda rename: https://coda.io/product/whats-new. Telegram group size: https://telegram.org/faq. WhatsApp group size: https://faq.whatsapp.com/3242937609289432.

## 2. The features, by area

The taxonomy is 24 areas: identity and profiles (IDN); social graph and following (GRA); posting and composing (CMP); content types and media (MED); reactions and engagement (RXN); threads and replies (THR); messaging (MSG); real-time presence, voice, video and live (RT); discovery and search (DSC); feeds and ranking (FEE); notifications (NTF); moderation and safety (MOD); roles and permissions (PRM); communities and servers (COM); events (EVT); commerce (SHP); creator tools and monetisation (CRE); integrations (INT); accessibility (ACC); settings and personalisation (SET); privacy and security (PRV); data (DAT); notes (NOT); federation, hosting and administration (FED). Each area is a table, then its sources. IDs are stable names for this file only.

### 2.1 Identity and profiles (IDN)

| ID | Feature | Who | Variants and options | Proto | Module | Needs |
| --- | --- | --- | --- | --- | --- | --- |
| IDN-01 | Unique username or handle | @all -IM -AP -ON -KE | DC unique lowercase username (since the discriminator migration); X `@handle`; BS a domain as handle (DNS or `.well-known`), DID stable under it; MA `user@instance`; RD `u/name` fixed for life; TG optional `@username`, collectible usernames bought and sold; WA usernames reserved from mid-2026, with an optional "username key" strangers must enter (2026) [region: gradual]; SG usernames must end in two digits, no directory; MX `@user:server`; ZU none (email per org) | P: `handle` is a being prop, edited in My account (`public/space/identity.tsx`); not unique ("Handles aren't unique: nothing checks", Round 13) | `profile-editor`, `user-settings` | NAME, SID |
| IDN-02 | Display name | @all | DC global display name plus per-server nickname; SL display name and full name; X, BS, MA free text; TG first and last name | Y: being `name`, shown everywhere (`public/space/identity.tsx`) | `profile-editor` | — |
| IDN-03 | Per-space identity (nickname, avatar, bio per server) | DC SL MX FB TW | DC per-server nickname (Change Nickname permission), per-server avatar, banner and bio [plan: Nitro for the profile]; SL per-workspace profile; MX per-room display name and avatar (`m.room.member`); FB group nickname alongside anonymous posting (2025); TW per-channel badges | P: a member's profile for a space (nickname, pronouns, flair, avatar) is a profile `for` that space, presented by the member; Roomful's nickname and server avatar, Threadhouse's user flair (Rounds 19, 20); no per-space bio | `space-profile` | PPR (Manage Nicknames lets a role set someone else's) |
| IDN-04 | Profile picture, uploaded | @all -HN | Static everywhere; DC animated [plan: Nitro]; IG ring when a story is live; X, BS crop on upload | Y: a profile's `avatar` picture, uploaded where each site changes it, with a crop (`public/space/picture.tsx`, Round 20); each site's default when there's none | `avatar`, `profile-editor` | BLOB (*has*); the view must say where a being's picture is (Round 13) |
| IDN-05 | Banner or cover image | DC X BS MA TH RD YT LI FB TW TU NO | DC colour or image [plan: Nitro for image]; X, BS, MA image; NO page cover | Y: a profile's `bannerImage` picture (Round 20), the colour where there's none | `profile`, `profile-editor` | BLOB |
| IDN-06 | Bio or about | @social @chat -IM -WA -SG | Length limits differ (X 160, BS 256 graphemes (unverified), DC 190 (unverified)); MA and BS render links and mentions | Y: `bio` (`profile.tsx`, `person-card.tsx`) | `profile`, `person-card` | — |
| IDN-07 | Pronouns | DC SL IG LI MA TT | A free-text field (DC, SL); a fixed list with up to four (IG, unverified); MA via profile fields | Y: `pronouns` prop (`public/space/identity.tsx`) | `profile-editor` | — |
| IDN-08 | Profile fields and links | X BS MA TH IG TT LI FB YT TU DC SU | MA up to 4 label-value fields; BS profile links (2026-10); IG up to 5 links (unverified); X location, website, birth date with per-field visibility; LI experience, education, skills sections; DC "connections" to other services | N | `+profile-fields` (P) | FIELD (per-field visibility) |
| IDN-09 | Link and identity verification | MA BS DC X | MA `rel="me"` back-link checked by the server; BS domain handle; DC verified connections (Steam, GitHub…); X none for links | N | `+profile-fields` (P) | EDGE (the check fetches the other site); an attestation the readers trust |
| IDN-10 | Verified badges | X BS IG FB LI TT YT TG DC TW | X blue (paid), gold (organisations), grey (governments) [plan]; BS blue checks by Bluesky plus "Trusted Verifiers" (organisations, scalloped badge), hideable in settings (2025-04); IG, FB Meta Verified [plan]; LI identity and workplace verification; TG third-party verification platform (2025); YT notable channels | N | `+badges` (P) | An attestation by a principal the reader chooses to trust (the core's attestations) |
| IDN-11 | Achievement and activity badges | DC RD DI SE YT TW LI | DC profile badges (Nitro, boosting, Active Developer, Quests); RD trophies; DI badges granted by rules (first like, anniversary…); SE badges and reputation; TW chat badges (sub tier, VIP, moderator) | N | `+badges` (P) | RUN or RULEX (granting by activity); CNT |
| IDN-12 | Custom status with expiry | DC SL TM ZU MX TG WA | DC text and emoji, "clear after" 30 min/1 h/4 h/today; SL status with expiry and scheduled status (2026-07); TM status message with expiry; ZU status text and emoji; MX `status_msg`; TG emoji status [plan: Premium]; WA "about" | N | `+status` (P) | A prop with an end time readers compare to now (rules see time, findings Round 9) |
| IDN-13 | Profile page with tabs | X BS MA TH IG TT YT RD LI FB PI TU SU | X Posts, Replies, Highlights, Articles, Media, Likes (own only); BS Posts, Replies, Media, Videos, Likes, Feeds, Starter packs, Lists; MA Posts, Posts and replies, Media, featured hashtags; IG grid (3:4 tiles since 2025-01), Reels, Reposts (2025-08), Tagged; RD Overview, Posts, Comments, Saved (own); YT Home, Videos, Shorts, Live, Posts, Playlists | P: header bar with post count, banner colour, names, bio, join date, following and follower counts, Posts and Media tabs (`profile.tsx` `TABS`) | `profile`, `feed` | — |
| IDN-14 | Profile card (popout) | DC SL TM ZU MX X BS | DC popout: banner, avatar, names, pronouns, badges, about, member since (Discord and this server), roles, message field; X, BS hover cards; SL profile panel | Y: `person-card.tsx` (banner, avatar, names, pronouns, about, member since, roles here, message box) | `person-card` | — |
| IDN-15 | Full profile with what you share | DC FB LI IG X | DC Mutual Servers, Mutual Friends; FB mutual friends; LI mutual connections; IG, X "followed by" | P: `person-modal.tsx`, Mutual servers and Mutual friends, with friends approximated as people sharing a conversation | `person-modal` | AG-21 (no friend relation yet) |
| IDN-16 | Pinned and featured content on a profile | X BS MA IG TT LI RD TH | X one pinned post; BS one; MA featured posts, featured hashtags, endorsed (featured) profiles, Collections of accounts (4.6, 2026-06); IG up to 3 pinned posts (6 with Instagram Plus, 2026) [plan]; TT 3 pinned; LI Featured section | N | `+featured` (P) | — |
| IDN-17 | Profile look by its owner | DC TU MA | DC profile colours, effects, decorations, nameplates, display-name fonts (2026) [plan: Nitro or Shop]; TU blog themes with HTML and CSS; MySpace-style pages | P: owner CSS on the being's page ("Your page's look", Round 13); no decorations | `space-settings` look, `+profile-effects` (P) | — |
| IDN-18 | Organisation and brand accounts | X LI FB IG YT TG DC WA | X Verified Organisations with affiliates; LI company pages with admins (super, content, curator, analyst); FB pages; IG business and creator accounts with categories and contact buttons; YT brand accounts; TG channels post as the channel; WA Business | P: a profile can be presented by several beings, a team's or a brand's (`profile` with `presents`/`presenter`, shared from Edit profile and My account, Round 19); no organisation admins or affiliates | `+org` (P) | VIA (*has*: a club is a being its members are delegates of) |
| IDN-19 | Multiple accounts and switching | DC X IG TT RD SL TG MA BS YT LI | DC several accounts (limit unverified); TG 3 accounts (more with Premium, unverified); SL many workspaces; X, IG switcher | Y: account switcher and personas (`public/space/modules/account.tsx`; `here` cell) | `account` | — |
| IDN-20 | Alternate identities under one login | FB TU YT | FB additional profiles; TU side blogs; YT brand channels | Y: personas, each with its own key (Round 11) | `account` | — |
| IDN-21 | Bot and app accounts marked as such | DC SL TG MA BS LE MX ZU | DC APP tag; MA, LE bot flag; BS labelled; TG bots by BotFather | P: a profile's `tag` beside the name (the announcement program's SERVER, Round 20); no APP tag or bot flag set by a platform | `+bots` (P) | RUN |
| IDN-22 | Birthday and age | FB LI X DC IG SC | Birth date with per-field visibility (X, FB); used for age gates and teen defaults (DC teen-safe defaults with age checks by estimation, face scan or ID, 2026 [region: Brazil, Texas, then wider]) | N | `+profile-fields` (P) | FIELD; EDGE (age checks) |
| IDN-23 | Change handle, with redirect | X IG BS MA TG LI | X, IG change frees the old one; BS changes the handle, DID stays; MA moves to another account (see DAT-04); RD can't change | P: handle is editable (`identity.tsx`); no redirect, no history | `profile-editor` | NAME, SID |

**Sources.** Bluesky verification: https://bsky.social/about/blog/04-21-2025-verification. Bluesky profile links and find friends: https://bsky.social/about/blog. Mastodon 4.6 collections and profiles: https://blog.joinmastodon.org/2026/06/mastodon-4.6/. Instagram reposts and grid: https://about.fb.com/news/2025/08/new-instagram-features-help-you-connect/; grid aspect (secondary). Instagram Plus: https://about.instagram.com/blog/announcements/introducing-instagram-plus. WhatsApp usernames: https://blog.whatsapp.com/its-time-to-reserve-your-whatsapp-username, https://faq.whatsapp.com/658755553162769. Signal usernames: https://signal.org/blog/phone-number-privacy-usernames/. Telegram usernames and verification: https://telegram.org/faq, https://telegram.org/blog/gifts-verification-platform. Discord profile items and age checks: https://discord.com/blog/nitros-biggest-year-yet-a-look-back-at-2026, https://discord.com/blog/safer-for-teens-same-discord-for-adults. Facebook group nicknames: https://about.fb.com/news/2025/11/facebook-update-group-admins-flexibility-protecting-member-privacy/. LinkedIn page admins: unverified. Slack scheduled status: https://slack.com/help/articles/115004846068 (release notes). Bio limits: unverified.

### 2.2 Social graph and following (GRA)

Following is one capability: a being relates to a container it wants items from (`follows`, findings Round 11; the prototype's `feed` `source: followed`). What differs between platforms is *what* can be followed (a person's posts, a channel, a hashtag, a list, a feed, a community, a set of communities), whether it needs approval, and what the follower sees. The rows below keep those as options of following and of lists, not as separate mechanisms.

| ID | Feature | Who | Variants and options | Proto | Module | Needs |
| --- | --- | --- | --- | --- | --- | --- |
| GRA-01 | Follow a person (one-way) | @micro IG TT YT PI TW LI FB TU SU RD LE SC | YT "subscribe" with a bell (all, personalised, none); LI follow separate from connect (sending a connection invite also follows, and stays following if declined); FB follow separate from friend | Y: Follow, Following (Unfollow, asked first), Follow back and Requested, one capability on every site: the viewer's follows place relates to the person's being and invites them to read it (`following.tsx`, Round 21); Quipline and Photoloop | `following` | — |
| GRA-02 | Follow any container: channel, page, community, blog | TG WA IG DC YT RD LE SU TU MA LI FB | TG channels (unlimited subscribers); WA channels; IG broadcast channels; DC announcement channel follow (GRA-11); RD join community; LE subscribe to a remote community by `!name@instance`; SU subscribe; MA follow a remote account; LI follow company pages and newsletters (subscribing to a newsletter also follows the author; not the reverse) | P: `following` follows a person or a place (a place is fetched as it is, a person through the places a site names); every UI follows people; Join on a community can't be used (Round 13: needs a grant) | `following`, `feed` | PPR (Round 13 blocked item 3: joining needs a grant by an admin) |
| GRA-03 | Follow requests and approval | IG X MA TT TH FB SC | IG private account; X protected posts; MA locked account (manual approval); TT private account | Y: a private account's places grant no read to anyone; a follow is Requested (Pending on Quipline) until the account grants the follower read (Confirm or Accept), which the core enforces; Delete or Decline keeps it out of the list (`following` `requests`); Instagram's Private account and X's Protect your posts switch it (`following` `privacy`, Round 21) | `following` | INBOX (*has*: the request); a reader grant per approved follower |
| GRA-04 | Remove a follower | X IG MA TT | Soft block (X); remove without blocking (IG, MA) | N | `+follow` (P) | AG-19 (a public container's follower holds no grant to revoke) |
| GRA-05 | Mutual friendship | FB DC SC LI WC LN BR | FB friends; DC friends (1,000 limit, from search snippet); SC friends (two-way add); LI connections (mutual, enable direct messaging); BR friends-only feed | Y: friends on Roomful's home: both relate by `friends`, one side alone a request (Pending, Accept, Ignore, Cancel, Add Friend by username, Remove Friend), two relations each in its maker's place (`following` `friends`, Round 21; AG-21 provisional) | `following` | AG-21 (a mutual relation: two relations, or one scope both write) |
| GRA-06 | Friend request settings | DC FB SC LI | DC who may send: everyone, friends of friends, server members; warnings on requests from unknown people (2026 teen-safe defaults); FB everyone or friends of friends | N | `+friends` (P) | — |
| GRA-07 | Find people from contacts | WA SG TG IM SC BS LI | Phone or email address book upload; SG private contact discovery; BS "Find Friends" (2025-12) | N | `+contacts` (P) | EDGE; a discovery service that doesn't learn the address book (SG's design) |
| GRA-08 | Close friends and custom audiences | IG FB SC WA X | IG Close Friends for stories and notes, unlimited custom story audiences with Instagram Plus (2026) [plan]; FB custom friend lists; SC private stories; WA status "my contacts except" / "only share with"; X Circle (removed 2023) | N | `+lists` (P), `+audience` (P) | TREE or a group scope as readers (*has*: `role@scope`) |
| GRA-09 | Lists of people, as feeds | X BS MA FB TH | X Lists (public or private, pinnable as timeline tabs); BS curation lists (feeds) and moderation lists (mute or block all on it); MA lists with a replies policy (followed, list members, none) and "exclusive" (hide list members from home) (unverified); MA Collections (curated accounts for discovery, opt-in, 4.6, 2026-06); FB friend lists | P: X's Lists, public or private, a list's timeline (the list a feed source handed as a value), Pick a List from the menu on a person (`lists.tsx`, Round 21); not pinnable as timeline tabs, no moderation lists or Mastodon's replies policy | `lists`, `feed` | AG-12 (`feed`'s `source` is a closed set: items, followed, held) |
| GRA-10 | Starter packs | BS MA | BS: a list of up to 150 accounts (unverified) plus up to 3 custom feeds, follow-all, shareable link; MA Collections (4.6) are the nearest | N | `+lists` (P) | — |
| GRA-11 | Follow a channel into another space (announcement follow) | DC TG | DC: following an announcement channel makes a webhook in the target channel (needs Manage Webhooks there; the source needs Community); published messages appear there as crossposts. TG: a channel's posts auto-forwarded into its linked discussion group | P: Follow on an announcement channel into a channel you manage; a program holding a being copies what's published (`follow`, `publish`, `src/programs/announcer.ts`, Round 20); who follows is read by the channel's managers and the program only (`follow` `readers`, Round 21); the program has no key of its own (CF9, CF10) | `+republish` (P), `+follow` (P) | AG-6 (who posts the copy: RUN, or the target including the original, AG-22) |
| GRA-12 | Follow a hashtag or topic | MA TU TH LI IG | MA follow hashtags into home; TU follow tags; TH topics (one tag per post; Communities built on tags, 2026-06); LI and IG hashtag follow (status unverified) | N | `+tags` (P), `+follow` (P) | IDX (a tag's items across every container) |
| GRA-13 | Follow a set of communities (multireddit) | RD LE | RD custom feeds (formerly multireddits): named, public or private, shareable, followable; LE none (unverified) | N | `+lists` (P), `feed` | AG-12 |
| GRA-14 | Follow a custom feed | BS TH | BS feed generators: pin, like, share, follow (see FEE-03); TH custom feeds (unverified) | N | `+feeds` (P) | RUN (a generator), AG-12 |
| GRA-15 | Follow an outside feed (RSS, Atom) | SL DC MM TG | Through apps or bots only (SL RSS app, DC bots); no platform does it natively | N | `+feeds` (P), adapter | EDGE, RUN |
| GRA-16 | Hide their items from me (mute) | @social @chat -HN -IM | What is hidden: posts, reposts, replies, stories, notifications, a whole conversation; for how long (MA a duration; FB snooze 30 days); IG posts and stories separately; RD mute communities; TG, WA mute a chat | Y: `person-actions` `mute` (the viewer's `mute` setting): their items marked muted for the viewer alone, left out or folded (`muted`) as each site does | `+mute-block` (P) | — (private to the muter) |
| GRA-17 | Stop them reaching me | @social @chat -HN | DMs, mentions, tags, follow and friend requests, calls, adding me to lists or groups; IG Restrict sends their DMs to requests; WA, SG, TG block a contact | P: `quiet` stops their notices (`person-actions`); DMs, mentions and follow requests still reach (INBOX requests not built) | `+mute-block` (P) | Refusing ops into scopes I own (`deny` per being, *has*); OVR for one verb |
| GRA-18 | Stop them seeing my items | X BS MA IG FB TT TH WA SG TG SC LI | X: since late 2024 a blocked account sees a public account's posts again (secondary sources); BS, MA, IG, FB hide both ways in their own apps; WA hides last seen and photo | P: `deny` on the viewer's own places (posts, follows, stories, gallery) stops the relay serving them; a place anyone may read stays readable to them (AG-19) | `+mute-block` (P) | AG-19 (nothing to revoke on a container `*` may read) |
| GRA-25 | Stop them interacting with my items | X BS MA IG FB TT TH YT RD LI TU | Reply, react, repost, quote, follow, list; X keeps this for blocked accounts after its 2024 change | P: `deny` on the viewer's own places also refuses their writes there (replies, likes); interactions elsewhere aren't stopped (OVR) | `+mute-block` (P) | OVR (deny verbs on my items for one being); for replies, the post's writers |
| GRA-26 | Make their interactions visible only to them | IG YT FB | IG Restrict: their comments on my posts are seen only by them unless I approve; YT hide user from channel; FB restricted list (unverified) | P: `restrict` (`person-actions`): what they put in the viewer's things is shown only to them and the viewer (views honour `restricts`, the core doesn't); no approving one | `+mute-block` (P) | `hides` with the author exception (MOD-06) |
| GRA-27 | Whether they can tell | BS X MA IG DC | BS blocks are public records; X shows "You're blocked"; DC shows a blocked message as hidden with "show"; IG also blocks new accounts the same person makes | P: Roomful folds a blocked person's messages (`muted`, "Blocked message · Show message"); other sites leave them out; nothing tells the blocked person | `+mute-block` (P) option | — |
| GRA-28 | What is blocked: a person, a domain, a list | MA BS LE MX | MA user-level domain block; BS subscribe to a moderation list to mute or block everyone on it; LE block communities and instances; MX ignore users | N | `+mute-block` (P), `+lists` (P) | XBAN for a list's effect across spaces |
| GRA-19 | Suggestions of people | X IG FB LI TT BS MA SC YT | X Who to follow; IG Suggested for you; FB People You May Know; LI; MA admin-picked and trending; SC Quick Add | Y: `who-to-follow.tsx` (people the viewer doesn't follow, by the same relation; Quipline's Who to follow, Photoloop's Suggested for you), each with the site's follow button | `who-to-follow` | — |
| GRA-20 | Follower and following counts and lists | X BS MA TH IG TT YT LI FB TU | MA "hide your network"; YT rounds subscriber counts; IG private accounts hide lists | P: counts from the one relation (`following` `createCounts`): a private account's unapproved requests aren't counted where the viewer can see who was approved; no lists of names; counts are what the device holds | `profile`, `following` | CNT (CF3 past one fetch) |
| GRA-21 | Mutual spaces | DC | Mutual Servers in the full profile | Y: `person-modal.tsx` | `person-modal` | — |
| GRA-22 | Endorsements and recommendations | LI MA | LI skill endorsements and written recommendations; MA featured profiles | N | `+featured` (P) | — |
| GRA-23 | People nearby, and a map of friends | SC IG TT TG | SC Snap Map (Ghost Mode); IG Map (2025-08, off by default, friends, close friends, selected or no one; last active location); TT Nearby [region: EU, 18+] and Local Feed [region: US, 2026-02]; TG People Nearby (removed, unverified) | N | `+places` (P) | SIG (*has*); an `at` relation (findings Round 9) |
| GRA-24 | Share yourself by link or QR | SG WA TG IG LI DC | SG username link or QR; WA QR; IG profile QR | N | `+share` (P) | SID (a short link) |

**Mute, block and restrict as bundles.** No platform's "block" is the model: each is a bundle of GRA-16, 17, 18, 25, 26, 27 and 28. Cells say what each action does for those primitives; (unverified) where not checked this session.

| Action | Hide theirs from me (16) | Stop them reaching me (17) | Stop them seeing mine (18) | Stop their interactions (25) | Theirs seen only by them (26) | They can tell (27) |
| --- | --- | --- | --- | --- | --- | --- |
| X mute | yes | no | no | no | no | no |
| X block (since 2024) | yes | yes | no, for public accounts | yes | no | yes |
| Bluesky mute | yes | no | no | no | no | no |
| Bluesky block | yes | yes | yes, in the app (unverified) | yes | no | yes, public record |
| Mastodon mute | yes, with a duration | notifications optional | no | no | no | no |
| Mastodon block | yes | yes | yes, on their server too if it honours it (unverified) | yes | no | no (unverified) |
| Instagram restrict | no | DMs go to requests | no | no | yes, comments | no |
| Instagram block | yes | yes | yes | yes | no | not told (unverified); new accounts they make too, optionally |
| Discord block | collapsed, "show" | DMs and friend requests stopped | no | no (unverified) | no | no (unverified) |
| WhatsApp block | — | yes | last seen, online and photo hidden | — | no | no (unverified) |
| Facebook snooze / block | snooze 30 days / yes | no / yes | no / yes | no / yes | no | no |

**Sources.** LinkedIn connect and follow: https://www.linkedin.com/help/linkedin/answer/a702683; newsletters: https://www.linkedin.com/help/linkedin/answer/a517914. X block change (secondary): https://www.techspot.com/news/105440-x-rolls-out-changes-block-button-allowing-users.html. Instagram Map: https://about.fb.com/news/2025/08/new-instagram-features-help-you-connect/, https://help.instagram.com/402343555458995. Instagram Restrict: https://help.instagram.com/2638385956221960. TikTok Nearby and Local Feed: https://support.tiktok.com/en/using-tiktok/exploring-videos/nearby?lang=en, https://usdsjv.tiktok.com/Introducing-the-Local-Feed. Discord announcement follow: https://docs.discord.com/developers/resources/channel. Threads Communities: https://about.fb.com/news/2026/06/meta-launching-new-features-500-million-monthly-threads-users/. Mastodon Collections: https://blog.joinmastodon.org/2026/06/mastodon-4.6/. Lemmy remote communities: https://join-lemmy.org/docs/users/01-getting-started.html. Bluesky starter pack size, Mastodon list options, Reddit custom feeds: unverified.

### 2.3 Posting and composing (CMP)

| ID | Feature | Who | Variants and options | Proto | Module | Needs |
| --- | --- | --- | --- | --- | --- | --- |
| CMP-01 | Composer with rich text (markdown or toolbar) | @all -HN | DC markdown: bold, italic, underline, strike, inline and fenced code with language, block quotes, `#`/`##`/`###` headers, `-#` subtext, lists, masked links `[t](url)`; SL mrkdwn and a WYSIWYG toolbar; ZU markdown with LaTeX; MX HTML `formatted_body`; TG bold, italic, underline, strike, spoiler, monospace, quote and expandable quote, rich text editor (2026-07); WA bold, italic, strike, monospace, lists, quotes, inline code; RD markdown or rich editor; X, BS, MA, TH plain text with links, mentions, tags (X Premium bold and italic in long posts, unverified); TU NPF blocks | Y: GFM plus an HTML subset (`public/text/markdown.ts`), one grammar for editor and reader; editor toolbar (`public/text/editor.tsx`) | `composer` | — |
| CMP-02 | Character limit with counter | @micro @chat RD LI TU | X 280, 25,000 with Premium [plan]; BS 300 graphemes (unverified); MA 500 by default, set per instance, a link counts 23; TH 500 (unverified); DC 2,000 (4,000 with Nitro, unverified) [plan]; TG 4,096, 32,768 with Premium [plan]; RD title 300 | Y: `composer` option `limit` | `composer` | — |
| CMP-03 | Post titles | RD DI LE HN TU SE SU LI | Required (RD, DI, LE, HN, SE); optional (TU) | Y: `composer` `title`, `heading` | `composer`, `heading` | — |
| CMP-04 | Drafts kept and synced | X RD TU SL TG ZU IG DC SU | SL Drafts & Sent; TG cloud drafts per chat; ZU drafts synced; DC unsent text kept per channel; X drafts | N: `public/space/draft.ts` only keeps text through a failed send | `+drafts` (P) | A private scope per being (*has*) |
| CMP-05 | Scheduled posts and messages | X SL TG ZU IM TM LI FB IG TU RD MA | SL schedule, managed under Drafts & Sent, forwarded messages too (2026-04); TG schedule, "send when online" (1:1), repeating, reminders in Saved Messages; ZU scheduled messages; IM Send Later (unverified); TU queue (posts per day); RD scheduled posts for mods; MA scheduled posts (API, unverified in UI) | N | `+schedule` (P) | RUN (AG-6) |
| CMP-06 | Edit after posting | @all -BS -SC -BR | DC unlimited, "(edited)"; ZU edit window set by the org, only the author edits content; SL window set by the workspace; MX `m.replace`; TG no stated limit; WA 15 min, media can't be edited; MS 15 min up to 5 times; IM 15 min up to 5 times (iOS 16+; not over SMS or RCS); X 60 min up to 5 times, Premium only (secondary) [plan]; MA with history; HN about 2 h (unverified); RD body yes, title no; BS none (unverified) | Y: `edit` on one's own posts, messages and comments, with an edit window and limit as options (Round 19); pages and blocks in place (`document`) | `+edit` (P) | TEXT (*has*); a time window as a rule (rules see time, findings Round 9) |
| CMP-07 | Edit history shown | MA FB DI X ZU LI | MA, FB, DI revisions; X version history; ZU history if the org allows | Y: `edit` marker opens the versions, read from the core's own op history (`edits` projection) | `+edit` (P) | The core's history (*has*), readable per scope |
| CMP-08 | Delete own post or message | @all | Tombstone or removal (RD "[deleted]", HN); "delete for everyone" windows: MS unsend any time as "Delete for everyone", IM unsend within 2 min, TG delete for both in 1:1 without limit, WA "delete for everyone" window (unverified length); DC bulk delete 2-100 messages under 14 days old (mods) | N | `+delete` (P) | DEL (AG-5) |
| CMP-09 | Mentions with autocomplete and notification | @chat @micro @forum IG TT YT FB LI @notes -KE -AP | DC `@user`, `@role`, `@everyone`, `@here`, a mention toggle on replies; SL `@here`, `@channel`, `@usergroup`; ZU `@**name**`, silent `@_**name**`, `@all`, `@topic`; RD `u/`; NO `@` person, page, date | Y: `mentions`: `@handle`, `@role`, `@everyone`/`@here` suggested while writing, drawn and marked for whom they reach, and notified (stand-in, `src/notifications.ts`) | `+mentions` (P), `composer` | IDX (resolving handles), NAME |
| CMP-10 | Hashtags | X IG TT MA BS TH LI FB YT PI TU | IG up to 30 per post (unverified); TH one topic tag per post; MA followable and featured; TU tags (not in text) | N | `+tags` (P) | IDX |
| CMP-11 | Spoiler markup | DC TG RD ZU DI | DC `\|\|text\|\|` and spoiler attachments (description editable, 2026-06); TG spoiler entity; RD `>!text!<`; ZU spoiler blocks | N | `composer` (a markdown extension) | — |
| CMP-12 | Content warnings and self-labels | MA BS RD X TU DC IG | MA content warning text collapses the post and marks media sensitive; BS self-labels (adult, nudity, graphic); RD NSFW and spoiler flags on posts; TU community labels; DC age-restricted channels | N | `+labels` (P) | — |
| CMP-13 | Reply controls (who may reply) | X BS TH IG FB YT TT MA | BS threadgates: allow mention, following, follower, list members; at most 5 rules; empty means nobody, none means anyone; X everyone, people you follow, verified, mentioned (unverified); TH anyone, followers, mentioned (unverified); IG, FB, YT, TT turn comments off or limit them | N | `+reply-controls` (P), `composer` | The post's `writers` at make (*has* in `make`); changing them later is a grant on the post |
| CMP-14 | Quote controls and detaching quotes | BS MA X | BS postgates: disable quoting, detach existing quotes of your post; MA quote policy per post and default, revoke a quote (4.5, 2025-11) | N | `+reply-controls` (P), `repost` | AG-22 (a quote embeds another's item; detaching needs the quoter's item to honour the author's list) |
| CMP-15 | Repost, boost, reblog | @micro TU IG TT LI FB | MA boost keeps visibility; TU reblog chain with additions; IG reposts of public reels and posts (2025-08), shown in a Reposts tab; LI repost | Y: `repost.tsx` | `repost` | — |
| CMP-16 | Quote post | X BS MA TH TU LI FB | MA quote posts (4.5, 2025-11); TU reblog with addition; LI repost with thoughts | Y: `repost` `quote`, `quote.tsx` | `repost`, `quote` | — |
| CMP-17 | Crosspost into another community | RD DC FB TG | RD crosspost (keeps a link to the original); DC Publish from an announcement channel to followers (GRA-11); FB share into groups; TG forward from a channel | Y: `share-to` bundles: Threadhouse's Crosspost (a titled post quoting the source); Discord's Publish to following channels, copied by a program's being (Round 20) | `+republish` (P) | AG-22 |
| CMP-18 | Forward a message | DC TG WA SG MS IM SL TM MX | DC forward: a snapshot without the author, one level, not polls, calls or activities; must be able to read the original (2026-04); TG forward with or without "forwarded from"; WA forwarded and frequently forwarded labels, limited recipients (unverified count); SL share message | Y: `share-to` Forward on Roomful: search, up to five places, an optional note, the words and attachments copied (bytes the forwarder may read) with a provenance record (Round 20) | `+share` (P) | `copy` (*has* in `src/actions.ts`) or a reference (AG-22) |
| CMP-19 | Post types | TU RD LI FB SU YT | TU NPF blocks (text, image, link, audio, video, poll); RD text, images and video, link, poll; LI post, article, newsletter, event, poll, document; FB | P: a message with optional title, attachments and a poll; Reddit's Text and Poll post types through the composer's `kinds` (Round 20) | `composer`, each type's module | AG-1 (each new type edits `src/kinds.ts`) |
| CMP-20 | Long-form articles and newsletters | X LI SU TU MA | X Articles [plan: Premium+, unverified]; LI articles and newsletters; SU posts sent by email; MA email subscriptions to an account for people without one (4.6, admin-enabled) | P: notes pages are long text; no publishing as an article | `blocks`, `+publish` (P) | — |
| CMP-21 | Multi-post threads (author's own thread) | X BS MA TH | "Add another post" in the composer; MA self-replies | N | `composer` option | — |
| CMP-22 | Slash commands in the composer | DC SL TM ZU MX TG MM @notes -AP -KE | DC app commands (100 slash, 15 user, 15 message per app; 25 options, autocomplete); SL `/remind`, apps; ZU `/poll`, `/todo`, `/me`; MX `/me`, `/shrug`; TG bot command menu; NO, LS, RO, AT, CO, EV `/` to insert blocks; OB Slash commands core plugin | N (Jotter's "/" block menu is NOT-17; no app commands) | `+commands` (P) | — (the palette and command set exist in `public/commands.ts`) |
| CMP-23 | Emoji picker and shortcodes in the composer | @chat @micro IG FB LI TT YT | `:shortcode:` (DC, SL, ZU, MX, GH-style); frequently used; skin tones | P: `emoji` `:shortcode:` suggestions in every writer and every Unicode emoji on the pickers (emojibase 16); no skin tones or frequently used | `composer`, `+emoji` (P) | — |
| CMP-24 | Custom emoji | DC SL ZU MX TG MA TW YT MM | DC per server, slots by boost level (100/150/250 at Levels 1-3; per-type or total unclear), 256 KiB, animated and use elsewhere [plan: Nitro], apps own up to 2,000; SL per workspace; MA per instance, federated; TG custom emoji packs [plan: Premium]; TW emotes by subscription tier; YT channel emoji for members | Y: `emoji`: a space's own emoji drawn in words and offered on pickers; Server Settings → Emoji uploads, renames and lists them with their uploader and slots (Round 20); removal hides (AG-5), any writer may add one (PPR) | `+emoji` (P) | BLOB; read on the emoji's scope from where it's used |
| CMP-25 | Stickers | DC TG WA SG MS IM LN WC SC | DC server stickers (5 base, 15/30/60 by boost level), 3 per message; TG packs, animated and video; WA packs and AI stickers; LN sticker shop; IM Memoji, Genmoji (unverified) | N | `+stickers` (P) | BLOB; PAY (sticker shops) |
| CMP-26 | GIF search | DC SL TG WA IM MS X BS IG FB | A provider (Tenor, Giphy) searched from the composer; DC GIF favourites | N | `+gif` (P), adapter | EDGE |
| CMP-27 | Polls | DC ZU MX TG WA SG MS X MA TH RD DI LI YT IG FB TW TU | DC up to 10 answers (55 chars), question 300, up to 32 days (default 24 h), multi-select, can't be edited, creator may end early; TG up to 12 options, anonymous or public, multiple answers, quiz mode with a correct answer; WA single or multiple; X up to 4 options, 5 min to 7 days (unverified); MA up to 4 options of 25 chars, single or multiple, 5 min to 7 days in fixed steps; RD up to 6 options, 1-7 days (unverified); DI poll plugin (bundled); ZU `/poll` widget; IG story poll sticker; TW predictions are separate (CRE-09) | P: `poll` on any item: answers with emoji, multiple choice, a length, votes as marks, results as of the end, voters (Roomful, Quipline, Threadhouse, Round 20); no quiz or anonymous polls; counts of held marks (CF3); any writer can change the end (PPR) | `+poll` (P) | A `poll` kind (AG-1); one vote per person (the latest mark per author, as `markers` in `src/views.ts`); CNT; HIDE (*has*) for anonymous tallies |
| CMP-28 | Questions and asks to someone | TU IG SE | TU asks, anonymous asks, submissions; IG Questions sticker | N | `+ask` (P) | INBOX (*has*); ANON for anonymous asks |
| CMP-29 | Silent send (no notification) | TG DC ZU | TG send silently; DC `@silent`; ZU silent mention | N | `composer` option | — |
| CMP-30 | Translate a post | X MA BS IG FB TG SL TM | MA DeepL or LibreTranslate per instance; TG translate [plan: Premium]; SL AI translation (unverified) | N | `+translate` (P) | EDGE |
| CMP-31 | Language of a post | MA BS X | MA language per post; BS up to 3 languages | N | `composer` option | — |
| CMP-32 | Tag people and places in a post | IG FB LI TT X | IG people tags, location; FB tags, check-in | N | `+mentions` (P), `+places` (P) | — |
| CMP-33 | Co-authored posts | IG TT | IG Collab (co-author shown, shared post); TT (unverified) | N | `+coauthor` (P) | Two beings owning one item: `admin` to both, or VIA (*has*) |
| CMP-34 | Message and screen effects | IM TG | IM bubble and full-screen effects; TG message effects [plan: Premium] | N | `+effects` (P) | — |
| CMP-35 | Code blocks with syntax highlighting | DC SL ZU MX TG RD DI HN @notes | Fenced code with a language | P: fenced code renders (GFM); highlighting of code in messages unverified in `public/text/reader.tsx` | `composer` (reader) | — |
| CMP-36 | Maths (LaTeX) | ZU MX DI NO OB LS RO AT | ZU KaTeX; NO equations; OB MathJax | N | `composer` (a markdown extension) | — |

**Sources.** Discord markdown (support snippet): https://support.discord.com/hc/en-us/articles/210298617; polls, messages, forwarding, app commands: https://docs.discord.com/developers/resources/poll, https://docs.discord.com/developers/resources/message, https://docs.discord.com/developers/interactions/application-commands, https://docs.discord.com/developers/change-log. Telegram: https://telegram.org/faq, https://telegram.org/blog. WhatsApp edit: https://faq.whatsapp.com/6614640168569481. Messenger edit and unsend: https://www.facebook.com/help/messenger-app/349344207784626, https://www.facebook.com/help/messenger-app/194400311449172. iMessage: https://support.apple.com/guide/iphone/iphe67195653/ios. Zulip editing: https://zulip.com/help/restrict-message-editing-and-deletion. Slack scheduled send: https://slack.com/help/articles/1500012915082. Mastodon posting and polls: https://docs.joinmastodon.org/user/posting/; quotes: https://blog.joinmastodon.org/2025/11/mastodon-4.5. Bluesky threadgates: https://docs.bsky.app/docs/tutorials/thread-gates; postgates (lexicon mirror): https://tangled.org/oppi.li/indigo/blob/main/api/bsky/feedpostgate.go. Instagram reposts: https://about.fb.com/news/2025/08/new-instagram-features-help-you-connect/. X edit window and length (secondary): https://www.lilachbullock.com/twitter-edit-button-how-long-to-edit/, https://help.skedsocial.com/posting-more-than-280-characters-on-x.

### 2.4 Content types and media (MED)

| ID | Feature | Who | Variants and options | Proto | Module | Needs |
| --- | --- | --- | --- | --- | --- | --- |
| MED-01 | Attach an image | @all -HN -BR | Every platform; MA, BS, X focal point or crop | Y: `attachments` and the composer's upload tray with progress and failure in place; alt text (Round 19) | `+attachments` (P), `media` | BLOB (*has*), CF g16 |
| MED-02 | Several images: carousel, album, gallery | IG X BS MA TH RD DC TG WA FB LI TT PI | IG up to 20 photos and videos (since 2024-08); X, BS, MA 4; TH 20 (unverified); RD galleries 20 (unverified); DC 10 attachments per message; TG albums of 10; TT photo mode carousel with music | Y: `carousel` (Round 21): an item's pictures and videos one at a time, at the first one's shape within bounds, arrows, arrow keys, swipe, dots or a count, in the feed and the post modal (Photoloop, up to 20; Threadhouse's gallery with a count); the grid marks albums (`gallery`); X's and Discord's several pictures stay a grid (`attachments`); no Facebook-style mosaic (no site has one) | `carousel`, `attachments`, `gallery` | BLOB |
| MED-03 | Image viewer and post modal | IG X BS DC RD FB PI | IG post modal with previous and next; X media viewer; DC image viewer | Y: `post-modal`: a post opened over the page with the previous and next (Photoloop); no image lightbox elsewhere | `+gallery` (P) | — |
| MED-04 | Media grid | IG PI TT YT X BS | IG profile grid (3:4 since 2025-01); PI masonry; profile Media tabs | Y: `gallery`: a 3:4 grid with like and comment counts on hover (Photoloop's profile); albums and videos marked in the corner, a video tiled by its frame, Reels tiling videos alone at 9:16 (options `tabs`, Round 21) | `+gallery` (P), `profile` | — |
| MED-05 | Video upload and player | @micro @photo FB LI DC TG WA SG MS IM RD TU SL TM -BR | BS 3 min (2025-03) then 10 min (2026-08); IG reels up to 20 min recorded, over 3 min not recommended to non-followers; TT long uploads (limit unverified); YT Shorts (length unverified, believed 3 min); DC as a file | Y: `video` (Round 21): at its declared size from the first frame, a frame taken in the uploader's browser standing for it, muted autoplay while in view (X, Instagram, Reddit; never with reduced motion), loop, a sound button and time left as options; blobs served in byte ranges for seeking; no transcoding or server-made thumbnails (EDGE) | `video`, `attachments` | BLOB; transcoding at the edge (EDGE) |
| MED-06 | Files of any type | @chat @notes RD DI LI FB | DC per file 20 MB free (since 2026-08/09; 10 MiB from 2025-01, 25 MiB before), 50 MB Nitro Basic, 1 GB Nitro (2026) [plan]; TG 2 GB, 4 GB Premium [plan]; NO 5 MB on Free, 5 GB paid [plan]; OB Sync max file 5 MB or 200 MB by plan [plan]; SL (limit unverified); SG (unverified) | Y: any file as an attachment, drawn as a card with name, size and download | `+attachments` (P) | BLOB; CF g16 |
| MED-07 | Voice messages | DC TG WA SG MS IM SL LI IG LN WC | DC one Opus file, no text, can't be edited, needs Send Voice Messages; WA view-once voice; IM audio with transcription (unverified) | Y: `voice` (Round 21): recorded in the browser (MediaRecorder, Opus), sent as an attachment declaring its length and waveform, drawn as a player with the waveform filling as it plays, seeking, time and speeds (Roomful 1×, 1.5×, 2×); offered in Roomful's servers and DMs and Quipline's messages; no view-once (PRV-05), no transcription (EDGE) | `voice`, `attachments` | BLOB |
| MED-08 | Video messages | TG SL IM SC | TG round video messages; SL clips (audio, video, screen) with transcripts (2025-09) | N | `+video` (P) | BLOB |
| MED-09 | Short vertical video feed | TT IG YT SC FB X BS | TT For You; IG Reels and a Friends tab showing friends' activity (2025-08); YT Shorts; SC Spotlight; FB Reels | N | `feed` with `+video` (P), FEE-02 | FEE-02's needs |
| MED-10 | Sounds, remix, duet, stitch | TT IG YT SC | TT sounds library, duets, stitches; IG remix; YT Shorts remix | N | `+video` (P), `quote` | A relation from the new item to its source (as `quote`) |
| MED-11 | Edit media: crop, filters, text, effects | IG TT SC X TG FB | IG filters and the Edits app (2025); SC Lenses; TT effects; IG's AR effects platform closed 2025-01 (unverified date) | N | `+media-editor` (P) | — |
| MED-12 | Camera in the app | SC BR IG TT WA TG FB | SC camera first; BR both cameras at once | N | `+camera` (P) | — |
| MED-13 | Stories (ephemeral posts) | IG FB SC WA TG SG MS LI | IG 24 h (48 h with Instagram Plus "Story Extend", 2026) [plan], close friends, stickers (poll, question, quiz, link, music, countdown), replies go to DMs; SC My Story, private, public; WA status 24 h with audience; TG 6/12/24/48 h, channels post them with boosts; SG 24 h, can be turned off; YT, LI, X dropped theirs | P: Instagram's tray and viewer: posting with a picture and words, seen rings, hold to pause, replies into a DM (`stories.tsx`, Round 20); stories don't expire (CF12); no audience or stickers | `stories` | An end time readers honour (rules see time); RUN to remove; SEAL for audience |
| MED-14 | Story highlights and archive | IG FB | IG highlights on the profile, archive | Y: `highlights` on the profile, each an inclusion of one's stories (Round 20); the archive is one's own stories place | `stories` option | — |
| MED-15 | Seen by (viewers list) | IG WA SC TG FB | IG story viewers, searchable with Instagram Plus [plan]; WA status viewers | N | `stories` option | VIEW |
| MED-16 | Notes (tiny status above the inbox) | IG | Up to 60 characters, text and emoji, 24 h, one at a time, mutuals or close friends, replies to DMs, music notes | N | `stories` option | — |
| MED-17 | A daily timed post | BR IG | BR one daily notification for everyone in a time zone, 2 minutes to post, retakes allowed, late posts marked late, you must post to see friends' posts, bonus posts unlocked by posting on time, RealMoji (one per post); IG Instants (photo only, disappears once seen, 24 h, close friends or mutuals, 2026) | N | `stories` options | RUN (the daily prompt); a rule that gates reading on having posted |
| MED-18 | Location sharing, live | WA TG IM SC MS LN IG | WA live location for 15 min, 1 h, 8 h (unverified); TG live location; IG Map (GRA-23) | N | `+places` (P) | SIG (*has*), an `at` relation |
| MED-19 | Share a contact card | WA TG SG IM | vCard | N | `+share` (P) | — |
| MED-20 | Interactive things in a post (games, lists, widgets) | DC TG IM MX SL NO CO WC LN | DC Activities; TG Mini Apps and games; IM iMessage apps; MX widgets; SL lists and canvases in a channel | Y: `embeds` draws a game (noughts and crosses with the kind's verbs) and a list anyone can add to (`public/space/embed.tsx`) | `embeds` | VERB, RULES (*has*) |
| MED-21 | Link previews (unfurls) | @chat @micro @forum @gen @notes -HN | DC Open Graph embeds, suppressible; SL unfurls; TG preview above or below, small or large; SG previews made by the sender; BS cards made by the client; MA cards fetched by the server | Y: `link-preview`: OpenGraph cards fetched at the node's edge, images served by the node (`src/preview.ts`) | `+link-preview` (P) | EDGE (who fetches: the sender, as SG and BS, fits signed items); BLOB for the thumbnail |
| MED-22 | Embedding one item in another | X BS MA TU NO OB LS RO | X, BS quote embeds; NO, OB, LS, RO embeds and transclusion (NOT-08) | Y: `embeds` and `quote` draw things inside items | `embeds`, `quote` | — |

**Sources.** Instagram carousels and reels: https://help.instagram.com/269314186824048/, https://help.instagram.com/225190788256708; notes: https://help.instagram.com/427590629371317; Instants: https://about.instagram.com/blog/announcements/introducing-instants-for-sharing-in-the-moment; Plus: https://about.instagram.com/blog/announcements/introducing-instagram-plus. Bluesky video (secondary): https://engadget.com/2244638/bluesky-now-supports-10-minute-videos-larger-file-sizes/. Discord uploads, voice messages, emoji, stickers: https://docs.discord.com/developers/resources/message, https://docs.discord.com/developers/resources/emoji, https://discord.com/blog/nitros-biggest-year-yet-a-look-back-at-2026, Server Boosting FAQ (support snippet). Telegram: https://telegram.org/faq. TikTok photo mode: https://newsroom.tiktok.com/editing-tools?lang=en. BeReal: https://help.bereal.com/hc/en-us/articles/7350386715165, https://help.bereal.com/hc/en-us/articles/10388190752669, https://help.bereal.com/hc/en-us/articles/7536240858653. Notion and Obsidian plan limits: https://www.notion.com/pricing, https://obsidian.md/help/sync/plans. Slack clips: Slack release notes (via https://slack.com/help).

### 2.5 Reactions and engagement (RXN)

A reaction is one capability: a being marks an item with a value from a set (`mark` things, `reactions` with `prop` and `values`). Likes, reaction sets, any-emoji, votes and scores are options of it.

| ID | Feature | Who | Variants and options | Proto | Module | Needs |
| --- | --- | --- | --- | --- | --- | --- |
| RXN-01 | Like (one positive mark) | @micro IG TT YT FB LI TU SU PI SC DI | YT like and dislike (dislike count hidden); DI like only; X likes private since 2024 (only the liker sees their likes list) (unverified date) | Y: `reactions` `values: [1]`, double-click on media (`photos` preset) | `reactions` | CNT |
| RXN-02 | A fixed set of reactions | FB LI TM IM | FB Like, Love, Care, Haha, Wow, Sad, Angry (unverified current set); LI Like, Celebrate, Support, Love, Insightful, Funny (unverified); IM Tapbacks, any emoji since iOS 18 (unverified) | Y: `reactions` `values` is any list | `reactions` | — |
| RXN-03 | Any emoji as a reaction | DC SL TM ZU MX TG WA SG MS IM MM LN | TG reactions allowed per chat by admins; WA any emoji; DC custom emoji as reactions | Y: picker with search by name and quick reactions (`reactions.tsx`, `public/space/picker.tsx`, `item-tools.tsx`) | `reactions` | — |
| RXN-04 | Custom emoji as reactions | DC SL ZU MX TG TW | Needs CMP-24 | Y: a space's own emoji react as `:name:` (`reactions` `any`, `emoji`) | `reactions`, `+emoji` (P) | CMP-24's needs |
| RXN-05 | Paid or super reactions | DC TG IG | DC Super Reactions (burst, own colours, separate counts) [plan: Nitro quota unverified]; TG paid Star reactions, all Stars to the channel owner; IG Super Hearts [plan: Instagram Plus] | N | `reactions` option | PAY |
| RXN-06 | Up and down votes with a score | RD HN LE SE YT | HN downvote only after a karma threshold (over 500, secondary), stories can't be downvoted; RD score hidden for a time set per community (unverified), vote fuzzing; LE shows scores optionally | Y: `reactions` `values: [1, -1]`, `show: score` (`forum` preset) | `reactions` | CNT |
| RXN-07 | Who reacted | DC SL TG FB LI IG BS MA TM ZU | DC a tab per reaction; IG likes list, hideable; X private | Y: `who-reacted.tsx` over the `markers` projection | `who-reacted` | — |
| RXN-08 | Hide like and view counts | IG FB TH X | IG per post and for what you see; X likes private | N | `reactions` option | — |
| RXN-09 | View and impression counts | X TT YT IG TG LI RD FB TH | X views; TG channel post views; YT, TT plays; LI impressions | N | `+views` (P) | VIEW, CNT |
| RXN-10 | Bookmarks and saved items (private) | X BS MA IG TT RD FB LI SL TG WA ZU DI HN YT PI TH | X bookmarks, folders with Premium [plan]; BS private bookmarks (2025-09); MA bookmarks; IG saved collections; RD save; SL Saved, and "Later" became "To-dos" (2026-10); TG Saved Messages with tags [plan]; WA starred; ZU starred; DI bookmarks with reminders | Y: `saved`: a place of the viewer's own no one else reads, relating to what's saved; Quipline's Bookmarks page and Photoloop's Save; no folders | `+saved` (P) | A private scope per being (*has*) |
| RXN-11 | Collections and boards of saved things | PI IG TT YT | PI boards and sections (reorderable, suggested), secret boards, group boards with collaborator permissions (full edit, save and comment, request to join); IG collaborative collections; YT playlists | N | `+saved` (P), `+lists` (P) | — |
| RXN-12 | Pin an item in a container | DC SL TG WA SG MX MS RD DI LE YT IG X TM | DC Pin Messages permission (split from Manage Messages 2025-08, enforced 2026); TG several pins, notify or not; WA up to 3 for 24 h, 7 d or 30 d (unverified); RD sticky up to 2 (unverified); DI pin globally or in a category, with an end date; YT pin a comment; IG up to 3 pinned comments | P: pin and unpin from the More menu, a `pins` relation from the place, with Discord's "pinned a message" line (`pins.tsx`, Round 20); any writer may pin (PPR) | `pins` | PPR (pinning without write on the whole space: Round 13 blocked item 4) |
| RXN-13 | Pinned items list | DC SL TG MX ZU | DC pins popout; SL pins in channel details | Y: the Pinned Messages popout, newest first, with jump and unpin (`pins.tsx`, Round 20) | `pins` option | — |
| RXN-14 | Creator's heart or "liked by author" | YT TT | YT heart on a comment | N | `reactions` option | — |
| RXN-15 | Share counts and share to DM | IG TT X FB LI | IG share to DM | N | `+share` (P) | CNT |
| RXN-16 | Who may react | DC TG YT | DC Add Reactions permission; TG allowed reactions per chat | N | `reactions` | VERB (*has*: marking needs a role), OVR |

**Sources.** Discord pins and burst reactions: https://docs.discord.com/developers/resources/message, https://docs.discord.com/developers/change-log. Telegram Star reactions: https://core.telegram.org/api/stars. Instagram Plus: https://about.instagram.com/blog/announcements/introducing-instagram-plus. Bluesky bookmarks (secondary): https://techcrunch.com/2025/09/08/bluesky-adds-private-bookmarks. Slack To-dos: https://slack.com/help/articles/55757634348435. Pinterest boards: https://help.pinterest.com/en/article/group-boards, https://help.pinterest.com/en/article/create-a-board-section. Hacker News: https://news.ycombinator.com/newsfaq.html; thresholds (secondary): https://en.wikipedia.org/wiki/Hacker_News. Reaction sets (FB, LI): unverified.

### 2.6 Threads and replies (THR)

Replies differ in three independent ways, each an option rather than a mechanism of its own: **where a reply lives** (a new item in the same container that points at its original, or an item inside the original, or a sub-container), **how it's drawn** (a quoted line, nested in place, a count, a side panel), and **what rules the sub-container has** (archive, membership, privacy). Discord's threads, Slack's threads, Zulip's topics, Telegram's topics and forum posts are all sub-containers with different rules.

| ID | Feature | Who | Variants and options | Proto | Module | Needs |
| --- | --- | --- | --- | --- | --- | --- |
| THR-01 | Reply with a quoted preview, in the same container | DC TG WA SG MS IM MX MM LN WC | DC "Replying to" bar with a mention toggle and ×, a one-line preview that jumps to the original, "Original message was deleted"; TG, WA, SG quote a snippet; MX `m.in_reply_to` | P: Discord's shape (`reply-preview.tsx`, `composer.tsx`, jump and mark the original, "Original message was deleted"); loading history when the original isn't loaded isn't done (Round 13) | `reply-preview`, `composer` | CF1 cursor (*on gaps branch* via `src/paging.ts`) |
| THR-02 | Replies in a side panel | SL TM MM MX | SL "also send to channel", and pushing an existing reply to the channel later; follow every reply in a channel; MM collapsed reply threads; MX `m.thread` | P: `thread-panel.tsx` beside the list; no "also send to channel", no follow | `thread-panel`, `thread` | — |
| THR-03 | Nested comment trees | RD HN LE DI YT IG FB X BS MA TH TU | RD deep with "continue this thread"; YT and IG one level; FB two levels (unverified); X, BS, MA a reply tree under a post | Y: `thread` `show: nested`, `depth` up to 6 (`forum` preset) | `thread` | — |
| THR-04 | Reply count and link | @micro @forum @photo FB LI | "N comments", "N replies" | Y: `thread` `show: count`, `words` | `thread` | CNT |
| THR-05 | Collapse a branch | RD HN LE DI | Collapse line (RD, LE), `[–]` (HN) | Y: `replies-toggle` in `thread.tsx` | `thread` | — |
| THR-06 | Comment sort | RD YT FB IG LE HN X DI | RD Best, Top, New, Controversial, Old, Q&A; YT Top, Newest; FB Most relevant, Newest, All; LE Hot, Top, New, Old, Controversial | P: replies ordered top when the composition has `sort` (`modules.tsx` wiring); no control | `thread`, `sort` | CNT |
| THR-07 | Conversation view of a post (ancestors and replies) | X BS MA TH | A focused post with what it answers above and replies below | P: a focused post with its replies; ancestors not drawn (unverified in code) | `thread`, `feed` | — |
| THR-08 | Hide a reply on your own post | X BS IG FB YT | X hide replies; BS hidden replies in a threadgate; IG, FB hide comment | N | `+moderation` (P) | `hides` relation on the post (*has* in `src/views.ts`) |
| THR-09 | Lock a thread or post | RD DI DC YT FB LE | RD lock post or comment; DI close topic; DC lock thread (unlocking needs Manage Threads) | N | `+moderation` (P) | PPR (Round 13 blocked item 4) |
| THR-10 | Sub-container threads, from a message | DC SL TG | DC: a thread from a message takes the message's id, so one per message; not in forums | Y: Create Thread from a message: a `place.thread` born in it, the "N Messages" box, the side panel (`thread-start`, `thread-summary`, `thread-view`, Round 20) | `+threads` (P) composing `channels`, `feed`, `members` | — |
| THR-11 | Standalone threads | DC | DC: a thread not from a message, private by default | Y: threads started from nothing, from the Threads popout (Round 20) | `+threads` (P) | — |
| THR-12 | Private threads | DC | DC: only those added (and Manage Threads) see it; `invitable` says whether non-moderators can add people; older help said private threads needed boost Level 2 (unverified now) | N | `+threads` (P) | `readers` at make (*has*); OVR (Manage Threads sees all) |
| THR-13 | Auto-archive after inactivity | DC | DC 1 h, 24 h, 3 d, 1 week; a message in an archived thread unarchives it and joins the sender, unless locked | Y: archived by inactivity as readers read it (`archiveAfter`), or by hand; a message revives it (`public/space/threads.ts`, Round 20); locking needs PPR | `+threads` (P) | A state derived from the newest item's time (rules see time); RUN only if something must happen at the moment |
| THR-14 | Thread members, join and leave | DC SL ZU | DC thread member list (`member_count` stops at 50), join and leave, per-thread notification setting; SL follow or unfollow a thread; ZU follow or mute a topic | P: join and leave as marks, the member list (`thread-join`, Round 20); no per-thread notification setting | `+threads` (P), `members` | — |
| THR-15 | Threads browser (active and archived) | DC SL | DC Threads popout: active, archived public (needs Read Message History), archived private (needs Manage Threads); SL Threads view | Y: the Threads popout, active and archived, with search (`threads-browser`, Round 20) | `+threads` (P) | IDX or a listing of sub-containers |
| THR-16 | Topics on every message (Zulip model) | ZU TG | ZU: every channel message has a topic; "general chat" topic for none; topics required per org with per-channel overrides; a channel may be general chat only; TG forum topics in groups, each with its own history and notification settings | N | `+topics` (P) composing `channels`, `feed` | — |
| THR-17 | Resolve a topic or accept an answer | ZU DI SE RD | ZU resolve (✔ prefix, a bot notice, permission-gated, filterable); DI Solved (in core since 2025, unverified); SE accepted answer; RD Q&A sort | N | `+solved` (P) | VERB (*has*) |
| THR-18 | Move messages and topics | ZU DI DC | ZU move a topic or messages between channels, rename a topic, with time limits for members (admins and moderators exempt), who may move in and out set per channel; DI move posts to another topic, split and merge | N | `+moderation` (P) | AG-4 (items are born in their container; moving is `contains` plus `hides`, unverified for reads) |
| THR-19 | Reply privately | IG FB | IG story replies arrive as DMs; FB private reply to a comment (pages) | N | `composer` option | — |
| THR-20 | Summaries of a thread | SL DC TM TG | SL AI recaps [plan: Business+]; TG AI summaries (2026-01); TM Copilot | N | `+ai` (P) | VIA (an assistant being) |

**Sources.** Discord threads and forums: https://docs.discord.com/developers/resources/channel; Threads FAQ (support snippet): https://support.discord.com/hc/en-us/articles/4403205878423-Threads-FAQ. Slack threads: https://slack.com/help/articles/115000769927. Zulip topics: https://zulip.com/help/introduction-to-topics, https://zulip.com/help/general-chat-topic, https://zulip.com/help/require-topics, https://zulip.com/help/resolve-a-topic, https://zulip.com/help/restrict-moving-messages. Telegram topics and AI summaries: https://telegram.org/faq, https://telegram.org/blog. Bluesky hidden replies: https://docs.bsky.app/docs/tutorials/thread-gates. Discourse trust level 4 abilities (split, merge): https://blog.discourse.org/2018/06/understanding-discourse-trust-levels/.

### 2.7 Messaging (MSG)

| ID | Feature | Who | Variants and options | Proto | Module | Needs |
| --- | --- | --- | --- | --- | --- | --- |
| MSG-01 | Direct messages, one to one | @chat X BS MA IG TT FB LI RD TH PI SC WC LN | BS DM settings everyone, following, nobody, with a requests inbox (2025-03); MA "private mention" is a post with visibility; X DMs became XChat (end-to-end encrypted, 2025-2026; see PRV-01) | Y: `dms` preset over `place.chat` (`channels` `from: held`) | `channels`, `feed`, `composer` | — |
| MSG-02 | Group conversations | @chat X IG FB LI RD SC WC LN | DC group DM up to 10 (unverified); SL group DMs, named (2026-06); WA groups up to 1,024; TG groups up to 200,000; X XChat groups about 500 (secondary) | Y: create from the DM list's + (`channels` `create`) | `channels` | TREE (*has*) for large groups |
| MSG-03 | Manage a group conversation | DC SL WA TG SG IM MS | Rename, icon, add and remove people, leave, transfer ownership; TG group ownership passes to an admin a week after the owner leaves (2026-02); SG approve via link | P: rename by clicking the name (`title` `rename`); adding people via invite; no icon, remove, leave | `title`, `+membership` (P) | — |
| MSG-04 | Message requests from strangers | IG FB MS X DC BS SG WA TG | DC separate request inbox for strangers' DMs (2026 teen-safe default); SG accept or delete; WA username key gates first messages (2026); TG who may message you [plan: Premium] | N | `+requests` (P) | INBOX (*has*); spam limits are open (findings Round 5) |
| MSG-05 | Channels in a server or workspace | DC SL TM ZU MX MM TG TW | DC up to 500 channels per server; TM up to 1,000 channels per team | Y: `server` preset, `channels` over `place.channel` | `channels` | — |
| MSG-06 | Channel categories and sidebar sections | DC SL MX ZU TG TM | DC categories with permission sync; SL personal sidebar sections, shareable (2025-10); MX spaces as a hierarchy; TG chat folders (MSG-15) | N | `channels` option | OVR (category sync) |
| MSG-07 | Grouping by author and day dividers | @chat | Same author within a few minutes is grouped; dated dividers | Y: grouping mark in `public/space/windowed.tsx`, `day-divider.tsx` | `feed`, `day-divider` | SEQ (CF15) |
| MSG-08 | Display density | DC SL | DC cozy or compact | Y: `user-settings` `density` (`roomful.density`) | `user-settings` | — |
| MSG-09 | Unread markers and jumping | @chat RD DI LE | "New" line, jump to first unread, mark unread, mark all read | P: the NEW line, the "N new messages" bar with Mark As Read, opening at the first unread, mark a server read (`unreads`, `src/unreads.ts`, Round 20); the NEW mark on the day divider's line where they meet (Round 21); no mark unread | `+unreads` (P) | A private read position per being per container (*has*: a scope of their own) |
| MSG-10 | Read receipts | WA SG IM MS TG ZU MX TM IG LI SC | WA ticks, off in 1:1 by choice; ZU read receipts, users can opt out, sender excluded; MX public and private receipts; IG off via Restrict or settings | N | `+receipts` (P) | VIEW; SIG (*has*) if ephemeral |
| MSG-11 | Delivery status | WA SG IM TG MS | Sent, delivered, read | N | `+receipts` (P) | The relay's acknowledgement |
| MSG-12 | Typing indicators | @chat IG FB SC LN WC | "X is typing" | Y: `typing` over the core's signals, carried by the relay (Round 20) | `+typing` (P) | SIG (*has*) |
| MSG-13 | Search in conversations, with filters | @chat | DC `from:`, `mentions:`, `has:` (link, embed, file, image, video, sound, sticker), `before:`, `during:`, `after:`, `in:`, `pinned:`; SL `from:`, `in:`, `has:`, `before:`, `during:`; ZU narrows (`channel:`, `topic:`, `sender:`, `has:`, `is:starred`); MX server-side, and local for encrypted rooms (Element desktop) | P: `message-search.tsx`, `search-panel.tsx` with those filters, newest, oldest, relevance; across every DM at once not done (Round 13) | `message-search`, `search-panel` | IDX (CF14) |
| MSG-14 | Jump to a date or the present | DC SL TG ZU | TG calendar; SL jump to date; DC jump to present | N | `feed` option | CF1 cursor by time |
| MSG-15 | Chat folders and filters | TG WA IM SL | TG folders (Premium about doubles limits: 30 folders, 10 pinned chats) [plan]; WA lists; SL sections | N | `channels` option | — |
| MSG-16 | Archive, mute and pin conversations | TG WA SG IM MS SL DC | WA pin 3 chats (unverified), keep archived; TG archive, pin; SL temporary mute (2026-05) | N | `channels` options | A private scope per being |
| MSG-17 | Note to self | TG SG WA SL | TG Saved Messages; SG Note to Self; WA message yourself; SL DM yourself | N | `channels` option | — |
| MSG-18 | Broadcast channels (one to many) | TG WA IG DC SL ZU FB | TG channels: unlimited subscribers, posts as the channel, optional signatures, view counts, comments through a linked discussion group; WA channels; IG broadcast channels; DC announcement channels; SL and ZU channels where only some may post | P: Discord's announcement channel, written by the server's moderators and read by its members (`create-channel.tsx`, Round 21); no channel signatures or view counts | `feed`, `composer` with writers a subset of readers | — (`readers`, `writers` at make, *has*) |
| MSG-19 | Publish to followers (crosspost) | DC TG | DC Publish: your own needs Send Messages, others' Manage Messages; a rate limit per channel (unverified); flags show crossposts | P: Publish in an announcement channel, copies made in following channels by a program's being with the source's files attached again and its server's picture (`publish`, `src/programs/announcer.ts`, Rounds 20-21); no unpublish (AG-5) | `+republish` (P) | AG-22, AG-6 |
| MSG-20 | Slow mode | DC TG TW YT DI | DC 0-6 h per channel, and per forum post (copied into each new post); Bypass Slowmode permission (2025-11); TG 10 s to 1 h (unverified); YT live chat; TW slow mode | N | `+moderation` (P) | RULEX (a rule over the author's last item time in a container) |
| MSG-21 | Message reminders | SL TG ZU DI | SL "Remind me about this", `/remind`, daily but not hourly repeats; TG scheduled message to Saved Messages | N | `+schedule` (P) | RUN |
| MSG-22 | Shared channels across organisations | SL TM MX MM ZU | SL Connect: free 1:1 external DMs; paid channels with up to 250 organisations; TM shared channels with up to 50 teams; MX federation; RC native Matrix federation (no E2EE, broadcast or calls in federated rooms) [plan: premium] | P: there are no organisations; any being can be in any space, so sharing is the default; no admin of what crosses | `channels` | — |
| MSG-23 | Channel topic and description | DC SL ZU MX TG | DC topic up to 1,024 characters, 4,096 as forum guidelines | Y: `title` shows the topic | `title` | — |
| MSG-24 | Browse and join channels | SL ZU MX MM DC | SL browse channels; MX room directory; DC Channels & Roles (onboarding opt-in) | N | `channels` option | IDX or a directory scope |
| MSG-25 | Channel bookmarks and tabs | SL TM | SL bookmarks bar, canvases and lists as tabs; TM tabs | N | `+tabs` (P) | — |
| MSG-26 | System messages | DC SL TG ZU WA | DC joins, boosts, pins in a system channel; ZU notification bot notices | P: Discord's "pinned a message" line, an item the pinner writes (Round 20); no joins or boosts | `feed` | RUN, or items the acting client writes |
| MSG-27 | Welcome message when joining | DC TG SL | DC welcome screen (up to 5 channels); TG welcome messages (2026-08) | P: the space's welcome over its onboarding (`onboarding.tsx`, Round 21); no welcome screen with channels, no welcome message on joining (RUN) | `onboarding` | — |

**Sources.** Discord: https://docs.discord.com/developers/resources/channel, https://docs.discord.com/developers/resources/guild, https://docs.discord.com/developers/change-log, account caps (support snippet). Slack: https://slack.com/pricing, https://slack.com/help/articles/208423427, https://slack.com/help/articles/29873996048019. Zulip read receipts: https://zulip.com/api/get-read-receipts. Telegram: https://telegram.org/faq, https://telegram.org/blog. WhatsApp username key: https://faq.whatsapp.com/658755553162769. Teams limits: https://learn.microsoft.com/en-us/microsoftteams/limits-specifications-teams. Rocket.Chat federation: https://docs.rocket.chat/docs/federation-architecture-and-capabilities. Bluesky chat requests (secondary): https://opentweet.io/answers/bluesky-limits. XChat (secondary): https://cyberinsider.com/x-chat-officially-launched-with-encrypted-messages-and-calls/.

### 2.8 Real-time: presence, voice, video, live (RT)

| ID | Feature | Who | Variants and options | Proto | Module | Needs |
| --- | --- | --- | --- | --- | --- | --- |
| RT-01 | Presence | DC SL TM ZU MX TG WA MS IG FB LI SC LN WC TW | DC online, idle, do not disturb, invisible; SL active, away, DND schedule; TM available, busy, DND, be right back, away, appear offline; ZU active, idle, offline, invisible; TG last seen with privacy (nobody, contacts, "recently"); WA last seen and online privacy; IG activity status | P: online, idle, do not disturb, invisible as signals on one's own being (`presence`, Round 20); no last seen, no per-audience presence | `+presence` (P), `members` | SIG (*has*) |
| RT-02 | Live arrival of new items | @all | New items appear without reloading | Y: `changes` on every read, list arrival motion (`public/motion/list.ts`) | `feed` | FAN (CF5) |
| RT-03 | Voice channels (drop in) | DC SL TG WA MX MM ZU | DC voice channels: user limit up to 99, bitrate 8-96 kbps, 128/256/384 at boost Levels 1-3, status text up to 500 chars, video quality auto or 720p; SL huddles: 2 people on Free, up to 50 (25 with video) paid [plan]; TG voice chats in groups; WA voice chats (unverified) | N | `+calls` (P) | RTC (AG-7) |
| RT-04 | Calls, one to one | DC SL TM TG WA SG MS IM IG SC LN WC FB LI | Voice and video; SG call links (approval to join, expire after 90 days unused); IM FaceTime | N | `+calls` (P) | RTC |
| RT-05 | Group video and meetings | TM DC SL MX ZU WA SG TG FB LI | TM meetings (lobby, breakout rooms, recording, transcription; private channels hold meetings, 2026); DC video in voice channels (cap unverified); SG group calls of 75 (2026, secondary); TG video chats with thousands of viewers; MX Element Call over MatrixRTC; ZU through Jitsi, Zoom or BigBlueButton | N | `+calls` (P) | RTC |
| RT-06 | Screen share | DC SL TM MX TG WA SG | DC Go Live: 720p30 free, up to 4K60 with Nitro (sources conflict: 1080p60), boost levels raise it [plan]; SL two sharers at once, system audio (2026-06) | N | `+calls` (P) | RTC |
| RT-07 | Stage and audio rooms | DC X TG LI | DC stage channels: up to 10,000 listeners, 64 kbps, request to speak, not end-to-end encrypted; X Spaces (status unclear: creating broke on Android 2026-07, secondary); TG voice chats in channels | N | `+stage` (P), `+calls` (P) | RTC |
| RT-08 | Soundboard | DC | Sounds 512 KB, up to 5.2 s, MP3 or Ogg; 8 slots, 24/36/48 by boost level; Use Soundboard and Use External Sounds permissions; sounds from other servers [plan: Nitro] | N | `+calls` (P) option | RTC, BLOB |
| RT-09 | Activities in a call (apps, games, watch together) | DC IM MS TG | DC Activities (Embedded App SDK, GA 2024-09, Use Activities permission); IM SharePlay | N | `+apps` (P), `+calls` (P) | AG-11, RTC |
| RT-10 | Live streaming to an audience | TW YT TT IG FB LI X DC | TT LIVE: hosts 18+, a follower minimum under test; IG Live; YT live and Premieres; DC Go Live to a channel (cap 50 viewers, support snippet) | N | `+live` (P) | RTC at broadcast scale |
| RT-11 | Live chat beside a stream | TW YT TT IG FB | YT slow mode (owner, mods, members exempt), subscribers-only or members-only (not both), hold for review None/Basic/Strict, Super Chat; TW chat modes (followers-only, subscriber-only, emote-only, slow) and Shield Mode | N | `feed`, `composer` over the live item, `+moderation` (P) | — |
| RT-12 | Voice controls | DC SL TM | Mute, deafen, push to talk, voice activity, noise suppression, per-person volume; DC Priority Speaker, Mute/Deafen/Move Members | N | `+calls` (P) | RTC |
| RT-13 | Recording, transcription and notes of calls | TM SL IM ZU | SL AI huddle notes, transcription switchable (2026-11) [plan]; TM recording and transcription | N | `+calls` (P), `+ai` (P) | RTC |
| RT-14 | Encrypted calls | DC SG WA IM TG MX | DC DAVE: every DM, group DM, voice channel and Go Live end-to-end encrypted, unencrypted clients rejected since 2026-03, stage excluded; SG, WA, FaceTime by default | N | `+calls` (P) | RTC, SEAL or TREE (*has*) for keys |
| RT-15 | Collaborative editing with others' cursors | NO CO GD AT LS SL TM OB | NO, GD live cursors; SL canvases; TM Loop components; LS RTC in alpha (DB version); OB shared vaults through Sync (not live) | P: blocks merge concurrent edits (Loro text, `blocks.tsx`); no cursors or who's here | `blocks`, `+presence` (P) | TEXT (*has*), SIG (*has*) for cursors |

**Sources.** Discord voice, stage, soundboard, activities, DAVE: https://docs.discord.com/developers/resources/channel, https://docs.discord.com/developers/resources/soundboard, https://discord.com/blog/every-voice-and-video-call-on-discord-is-now-end-to-end-encrypted; Go Live (support snippet): https://support.discord.com/hc/en-us/articles/360040816151-Go-Live-and-Screen-Share. Slack huddles: https://slack.com/help/articles/4402059015315. Signal call links: https://support.signal.org/hc/en-us/articles/7860719423002. Matrix calls: https://matrix.org/ecosystem/clients/element-x/. Teams: https://learn.microsoft.com/en-us/microsoftteams/limits-specifications-teams. YouTube live chat: https://support.google.com/youtube/answer/9826490. TikTok LIVE: https://support.tiktok.com/legal/virtual-items?lang=en. Twitch: https://help.twitch.tv/s/article/how-to-manage-harassment-in-chat. X Spaces (secondary): https://hashout.jp/sns/4528/.

### 2.9 Discovery and search (DSC)

| ID | Feature | Who | Variants and options | Proto | Module | Needs |
| --- | --- | --- | --- | --- | --- | --- |
| DSC-01 | Full-text search with operators | @all | X advanced search (`from:`, `to:`, `since:`, `min_faves:`); BS (`from:`, `mentions:`, `since:`, `until:`, `lang:`, `domain:`, unverified); MA full-text over posts that opted in (`indexable`), `from:`, `has:`, `is:`, `language:`, `before:`, `after:`; OB `file:`, `path:`, `content:`, `tag:`, `line:`, `block:`, `section:`, `task:`, properties `[prop:value]`, `OR`, `-`, regex, embedded query blocks; NO, LS, RO, AP search | P: a stand-in index with `from`, `in`, `has`, `mentions`, `kinds`, `before`, `after`, sorts; every word required, the last a prefix; no phrases or negation; marks not indexed (`src/search.ts`) | `search-box`, `search-results`, `note-search`, `message-search` | IDX (CF14) |
| DSC-02 | People search with suggestions | @social @chat | Typeahead of accounts | Y: `search-box` `suggest` | `search-box` | IDX |
| DSC-03 | Result tabs | X RD IG TT YT BS MA LI FB | X Top, Latest, People, Media, Lists; RD Posts, Communities, Comments, Media, People | Y: `search-results` tabs, each its own kinds, `has`, sort | `search-results` | — |
| DSC-04 | Matched words highlighted in snippets | @all | Bold matches | P: snippets, no highlighting (Round 13) | `search-results` | IDX |
| DSC-05 | Recent and saved searches | X IG DC TT YT OB | X saved searches; OB bookmarked searches | N | `search-box` option | A private scope per being |
| DSC-06 | Trending | X MA BS TT RD TH YT LI | X Trends by place; MA trending tags, posts and links, reviewed by admins; BS trending topics (unverified); YT trending page (status 2025 unverified) | P: `trends` over topics: tags, terms that aren't stopwords and two-word phrases, from the stand-in index (CF14); no places or ranking by velocity | `trends` | IDX, CNT |
| DSC-07 | Explore (recommended) | IG TT X PI YT RD LI TH SC FB | IG Explore; TT For You; RD Popular; PI home | P: Quipline's Explore under X's tabs (For You, Trending, News, Sports, Entertainment) from trends and the search stand-in (Round 20); no recommended feed (FEE-02, CF3, CF14) | `feed` with a ranked source | FEE-02's needs |
| DSC-08 | Community and server directory | DC RD MX MA TG WA LE | DC Server Discovery (Community servers); MX room directory; MA instance directory; WA channel directory; LE instances and communities | N | `+directory` (P) | IDX; a directory is a scope listing things (findings Round 5) |
| DSC-09 | Hashtag and tag pages | X IG MA TU TT TH | All items with a tag | N | `+tags` (P), `feed` | IDX |
| DSC-10 | Places and maps | IG SC FB TT ND | IG places; SC Snap Map; TT Local Feed [region] | N | `+places` (P) | — |
| DSC-11 | Kept out of search engines | MA BS X RD DI | MA noindex; BS logged-out visibility | N | `user-settings` option | — |
| DSC-12 | A search engine over every site | — | Rummage: All, People, Posts, Places, Images, each leading to the site that shows it | Y: `rummage.search` (`public/rummage.tsx`, `public/search-links.ts`) | `search-results` | IDX |
| DSC-13 | Related and similar | YT PI RD TT IG | PI more like this; YT up next | N | `feed` with a ranked source | RUN |
| DSC-14 | Interests at sign-up | TH BS PI TT IG | Pick topics to seed feeds | N | `onboarding` | — |
| DSC-15 | AI answers over the platform | RD SL NO EV | RD Answers (US beta 2024-12, merging into search) [region]; NO Enterprise Search [plan]; EV semantic search | N | `+ai` (P) | IDX, VIA |

**Sources.** Mastodon search opt-in: unverified; posting docs https://docs.joinmastodon.org/user/posting/. Obsidian search: https://obsidian.md/help/plugins/search. Reddit Answers (secondary): https://techcrunch.com/2024/12/09/reddit-tests-a-conversational-ai-search-tool. Notion Enterprise Search: https://www.notion.com/pricing. X and Bluesky operators: unverified.

### 2.10 Feeds and ranking (FEE)

A feed is one capability: items from a **source**, in an **order**, for a reader. Sources are a container's items, the merge of what someone follows, a list of people or communities (X Lists, MA lists, BS lists, RD custom feeds), a tag, a search, or a generator's output (BS feed generators). Orders are newest, oldest, hot, top over a range, rising, controversial, or a generator's. Today `feed`'s `source` is a closed set (`items`, `followed`, `held`, in `public/space/modules/feed.tsx`): AG-12.

| ID | Feature | Who | Variants and options | Proto | Module | Needs |
| --- | --- | --- | --- | --- | --- | --- |
| FEE-01 | Chronological following feed | @micro IG FB LI TU YT RD LE DI SU | X Following; MA home; IG Following (option); FB Feeds tab; TU dashboard | Y: `feed` `source: followed`, a source value from `following` (each followed person's places a site names: Quipline's posts, Photoloop's pictures, Round 21) | `feed` | FAN (CF5) |
| FEE-02 | Ranked feed for you | X BS TH IG TT FB YT LI PI SC RD | X For You; BS Discover (a feed generator); TH For You with "Your Algo" steering (2026); IG Reels over 3 min not shown to non-followers | N | `feed` with a ranked source, `+feeds` (P) | RUN (a ranker), CNT, VIEW |
| FEE-03 | Custom feeds from third parties | BS TH RD | BS feed generators: anyone runs one, readers pin, like and share them; RD custom feeds (multireddits, GRA-13); TH custom feeds (unverified) | N | `+feeds` (P) | RUN, AG-12 |
| FEE-04 | Feed tabs and pinned feeds | X BS TH | X For You, Following, pinned Lists; BS pinned feeds | N: one title, no tabs | `+feed-tabs` (P) | — |
| FEE-05 | Sort orders for a community | RD LE HN DI YT | RD Best, Hot, New, Top, Rising, Controversial; LE Active, Hot, New, Old, Most comments, New comments, Top over day to all time, Scaled, Controversial; HN front page by points over a power of age, with penalties, plus new, best, active; DI Latest, Top, Hot | P: `sort` with newest, oldest, hot, top (`sort.tsx`, `feed.tsx`); no time range, rising, controversial | `sort`, `feed` | CNT |
| FEE-06 | Top over a time range | RD LE DI YT | Day, week, month, year, all | N | `sort` option | CNT |
| FEE-07 | Card, compact and gallery views of a feed | RD LE DI DC | RD card or compact; DC forum list or gallery layout | P: Discord's forum list or gallery, a viewer's choice (`choice`, Round 20); no card or compact views | `feed` option, `+gallery` (P) | — |
| FEE-08 | Muted words and filters | X BS MA IG TT YT TU DC | MA filters: warn, hide or blur, by context (home, notifications, public, threads, profiles), with expiry; BS muted words and tags, with duration and "exclude people I follow"; X muted words with duration and scope; IG Hidden Words for comments and message requests (on by default for teens) | N | `+filters` (P) | — (private to the reader) |
| FEE-09 | Show fewer, not interested | TT IG X BS YT | BS feed feedback; YT don't recommend channel | N | `+feeds` (P) | RUN |
| FEE-10 | A home feed of joined communities | RD LE DI | RD Home; LE Subscribed | P: `feed` merges followed containers; the forum UI shows one community at a time | `feed` | FAN |
| FEE-11 | "N new posts" | X BS MA FB | A banner that loads newer items | N | `feed` option | — |
| FEE-12 | Local and global timelines | MA LE RD HN BS | MA local and federated; LE Local and All; RD r/all and Popular | N | `feed` source | IDX or relay listings |
| FEE-13 | RSS and Atom out | MA BS RD DI YT LE HN TU SU | MA profile and tag feeds; YT channel RSS | N | adapter | — |
| FEE-14 | Paged, windowed feeds | @all | Infinite scroll, cursor paging | Y: `cursorPages` and `windowing` (`public/space/windowed.tsx`, `src/paging.ts`) | `feed` | CF1 (*has* on gaps branch) |
| FEE-15 | Keyboard navigation in feeds | X MA DC SL ZU RD | j and k | Y: `feed` `keys` | `feed` | — |
| FEE-16 | Feed preferences | X BS MA IG | BS hide replies, reposts, quote posts per feed; MA show boosts and replies per list; X content preferences | N | `feed` options | — |
| FEE-17 | Ads in feeds | X IG FB TT RD LI YT SC PI TU TG | TU Blaze (pay to promote a post); TG ads in channels; PI Promote a Pin (2026-03) | N | `+ads` (P) | PAY |

**Sources.** Bluesky feeds: https://bsky.social/about/blog (no 2025-2026 changes found); Threads "Your Algo": https://about.fb.com/news/2026/06/meta-launching-new-features-500-million-monthly-threads-users/. Hacker News ranking: https://news.ycombinator.com/newsfaq.html. Lemmy: https://join-lemmy.org/docs/users/01-getting-started.html (sorts unverified). Instagram Hidden Words: https://help.instagram.com/700284123459336/. Pinterest: https://newsroom.pinterest.com/news/promote-a-pin-a-new-way-for-businesses-and-creators-to-reach-more-people-on-pinterest/. Mastodon filters, Bluesky muted words, X muted words: unverified.

### 2.11 Notifications (NTF)

| ID | Feature | Who | Variants and options | Proto | Module | Needs |
| --- | --- | --- | --- | --- | --- | --- |
| NTF-01 | Notifications page (activity) | @social @chat -BR | X, BS, MA (filter by type; grouped); DC Inbox (For You, Unreads, Mentions); SL Activity; TM Activity; ZU Inbox, Recent conversations, Mentions; BS moderation inbox with reports, actions, appeals and strikes (2026-10, beta) | Y: `notifications` (stand-in, `src/notifications.ts`): Quipline's page and Roomful's Inbox, under tabs, worded and grouped by options, each site showing its own places | `+notifications` (P) | IDX or a derived index of what relates to the reader (CF2, `relatedTo` on gaps branch); AG-18 |
| NTF-02 | Push to a device | @all | Web Push, APNs, FCM, UnifiedPush | N | `+notifications` (P) | PUSH; for sealed scopes the push says nothing readable |
| NTF-03 | Email notifications and digests | RD DI LI FB SL ZU YT MA SU GD | DI digests and mailing-list mode; ZU missed messages; SL email when away | N: SMTP exists for accounts only (`src/accounts/smtp.ts`) | `+notifications` (P) | RUN |
| NTF-04 | Notification level per space and per container | DC SL ZU TM MX TG WA DI RD | DC all, mentions, nothing; suppress `@everyone` and role mentions; mute for a time; per channel and category; SL per channel; ZU muted or followed per channel and topic, separately for desktop, mobile, email and sound; DI watching, tracking, normal, muted per category, tag or topic; TG mute for a time, per-chat sounds | Y: `notify-settings`: a level per space, per place and per item, Discord's "Use Server Default" and timed mutes (Round 20), kept in the viewer's prefs | `+notify-settings` (P) | A private scope per being |
| NTF-05 | Keyword notifications | SL ZU MX | SL keywords; ZU watched phrases | N | `+notify-settings` (P) | IDX |
| NTF-06 | Do not disturb and quiet hours | SL TM DC IG | SL DND schedule; TM quiet hours; IG quiet mode; SL Focus mode (2026-05) | N | `+notify-settings` (P) | — |
| NTF-07 | Grouped notifications | IG X MA BS FB LI | "X and 5 others liked" | Y: `notifications` groups by cause and item ("dae and tomek liked your post") | `+notifications` (P) | CNT |
| NTF-08 | Unread badges and mention counts | @chat RD | DC pill and mention count on servers and channels | Y: pills and mention counts on servers and channels, the DMs button's count (`unreads`, Round 20); Quipline's nav counts unseen notices | `+unreads` (P), `spaces`, `channels` | — |
| NTF-09 | Mentions highlighted | DC SL ZU MX TG | The message of a mention drawn differently | Y: `mentions` draws a mention of the viewer, a role they hold or everyone, and marks the item | `+mentions` (P) | — |
| NTF-10 | Filters by who it's from | MA X BS | MA from people you don't follow, new accounts, private mentions; BS everyone or people I follow (2025-07) | Y: `notify-from`: per cause, off, only people the viewer follows, or everyone, kept in their `notify.from` and honoured by the notices (Photoloop's Likes, Comments, New followers; Quipline's Notifications from, Round 21) | `notify-from` | — |
| NTF-11 | Reminders and due dates | SL DI NO KE EV AP TM | KE time and place reminders; NO reminders on dates in pages | N | `+schedule` (P) | RUN, PUSH |
| NTF-12 | Notify me about this account or post | X YT IG TW RD | YT bell (all, personalised, none); X account notifications; RD follow post | P: Threadhouse's Follow post (`notify-settings` in items); no bell on an account | `+notify-settings` (P) | — |

**Sources.** Bluesky notification controls and moderation inbox: https://bsky.social/about/blog, https://bsky.social/about/blog/10-30-2026-moderation-inbox. Slack Focus mode and DND: Slack release notes via https://slack.com/help. Discord Inbox and notification levels: unverified (support pages refused). Zulip, Discourse notification levels: unverified.

### 2.12 Moderation and safety (MOD)

No platform's action set is the model. Discord's kick and ban, Reddit's ban and mute, Mastodon's limit and suspend are each a **bundle** of a few independent primitives. The rows MOD-01 to MOD-12 are those primitives. The table after them maps each platform's actions onto them. A moderation module offers primitives and lets a composition name the bundles it shows, so a platform's actions are options, not code.

| ID | Feature | Who | Variants and options | Proto | Module | Needs |
| --- | --- | --- | --- | --- | --- | --- |
| MOD-01 | Revoke membership | @chat @forum FB LI TW YT MA | Remove someone from a space. They keep what they could read before and can come back if anything lets them in (an invite, open joining) | Y: the `revoke-membership` primitive of the moderation module, in Roomful's Kick, asking first; each act judged by the core (`moderation.tsx`, Round 18) | `moderation` | `revoke` (*has*); PPR (a moderator who isn't admin) |
| MOD-02 | Revoke roles | @chat @forum FB LI TW | Take away some roles and leave membership | Y: grant and revoke per role in Server settings → Roles (`space-settings.tsx`) | `space-settings` Roles, `roles` | HIER (who may revoke whose) |
| MOD-03 | Deny coming back, for a time | DC RD TG MX LE FB TW MA DI SL ZU | Permanent, or until a date (RD 1-999 days or permanent, unverified range; TG until a date; LE an expiry); DC bans are permanent until lifted | P: the `deny` primitive, in Roomful's Ban (permanent; no end date) (`moderation.tsx`) | `moderation` | BAN (*has*: deny `*`); whether a deny takes `until` is unverified in the core (grants do) |
| MOD-04 | Mute or time out | DC TG TW YT FB DI RD MX SL | Stop writing and keep reading, for a time: DC timeout up to 28 days leaves only View Channel and Read Message History; TG restrict each right (messages, media, stickers and GIFs, links, polls, invites, pins) until a date; TW timeout; YT live-chat timeout; FB group mute (unverified durations); DI silence; MX power level below `events_default`; RD modmail mute for 3, 7 or 28 days (unverified) stops one channel (messaging the mods) | N | `+moderation` (P) | OVR (deny some verbs, keep read), a revoke that ends |
| MOD-05 | Restrict visibility (limit, silence) | MA X RD YT LE | MA limit (formerly silence): posts reach only followers, new follows need approval, hidden from public timelines; X reduced visibility of posts; YT "hide user from channel" | N | `+moderation` (P) | IDX and listings that honour a per-author limit; relays choose (findings Round 11) |
| MOD-06 | Shadow-limit | RD HN YT IG TW | Items visible only to their author: RD shadowban and spam filter; HN dead posts (others need showdead; vouching can restore); YT held or hidden comments; IG Restrict, comments seen only by their writer | N | `+moderation` (P) | `hides` (*has*) with an exception for the author's own view |
| MOD-07 | Remove a range of someone's content | DC TG DI MA RD MX FB LE ZU | DC delete their messages from the last 0 h to 7 days with a ban; TG delete all their messages in the group; DI delete the user and their posts; MA suspended accounts' content deleted after 30 days (unverified); MX redact; FB "remove recent activity" (unverified) | N | `+moderation` (P) | `hides` (*has*) per item; cancel (*has*, concurrent ops only); DEL (AG-5) |
| MOD-08 | Remove one item, with a reason | @social @chat -IM -WA -SG | RD remove with a removal reason (sent as a comment or message, or not), mark as spam; DC Manage Messages, bulk delete of 2-100 under 14 days old; ZU who can delete any message, with time limits; MX redact by power level | N | `+moderation` (P) | `hides` (*has*); PPR (Round 13 blocked item 4) |
| MOD-09 | Suspend an account | MA DI SL ZU X RD TG MX MM LE FB IG | The person can't act anywhere a node or platform covers; temporary or permanent; MA freeze (can't log in, nothing deleted) or suspend; DI suspend with an end date; SL and ZU deactivate (signed out, content kept) | P: node settings remove a member, who is signed out everywhere and can't sign in again (README "Node settings"); not temporary | node settings | BAN at the being's own scope can't be done by a node: the node can only stop signing for it (it holds the key) and stop relaying |
| MOD-10 | Where an action applies | @social @chat | One item, one container, a space and its children, a node or instance, the whole platform, a remote domain (MA domain limit and suspend, MX server ACLs, LE blocked instances), or everyone who subscribes to a labeller or list (BS) | P: a space (roles) and a node (members) | `+moderation` (P) option | XBAN (AG-14) for a space reaching its children, and a group's bans reaching scopes that trust it |
| MOD-11 | Reason, message and record | @social @chat -IM | Whether a reason is kept (DC audit log only), sent to the person (RD ban message, MA warning, DI silence and suspend messages), kept as a private note (RD mod notes, DI staff notes) or shown publicly (RD and LE public mod logs); templates (RD removal reasons) | P: the record, as the audit log over history (Round 20); no reasons (ops carry none) or messages to the person | `+moderation` (P), `+audit-log` (P) | INBOX (*has*) for the message; the core's history (*has*) for the record |
| MOD-12 | Appeals | BS RD YT MA X | BS appeals in the moderation inbox (2026-10); MA appeals of strikes | N | `+moderation` (P) | INBOX |
| MOD-13 | Report content or a person | @social @chat -IM | RD to the community's mods or to Reddit; MA to your admin, optionally forwarded to the remote instance; BS to the labeller you choose, with status in the moderation inbox; DI flags hide at a threshold; EU notice-and-action [region] | N | `+moderation` (P) | INBOX (*has*) |
| MOD-14 | Moderation queue | RD DI MA LE YT FB TW DC | RD mod queue (reported, removed, edited, unmoderated; filter by awards); DI review queue (flags, approvals); YT held for review (None, Basic, Strict in live chat); FB pending posts; DC AutoMod alerts channel | N | `+moderation` (P) | IDX over reports; PPR |
| MOD-15 | Automatic rules | DC RD TW YT DI IG TG FB | DC AutoMod: keyword rules (6 per server, 1,000 words, 10 regexes, an allow list), spam, keyword presets, mention spam (up to 50, raid protection), member profile; actions block (custom message), alert, timeout up to 4 weeks, block interaction; up to 20 exempt roles and 50 channels; RD AutoModerator; TW AutoMod levels 0-4; DI watched words (block, censor, require approval, flag, link, replace, tag, silence); YT blocked words; TG aggressive anti-spam and AI group guardians (2026-06) | N | `+automod` (P), whose actions are the primitives above | AG-17; RUN for actions after the fact |
| MOD-16 | Audit log | DC SL TM DI RD LE MX NO | DC audit log (positions and merged entries, 2026-10; retention unverified); RD, LE public mod logs; NO [plan: Enterprise] | Y: `audit-log` over the core's history, worded by rules, filtered by who and action (Roomful's Audit Log, Threadhouse's Mod log, Round 20); no reasons | `+audit-log` (P) | The core's signed history (*has*), read by verb and actor |
| MOD-17 | Message the moderators | RD DC LE | RD Modmail with folders, filtered for suspected ban evaders by default | N: the Moderators card lists them (`moderators.tsx`) | `+modmail` (P), `moderators` | INBOX (*has*) for the space |
| MOD-18 | Rules shown and accepted | DC RD FB DI MA TG | DC rules screening (Community); RD rules as report reasons; MA server rules at sign-up | P: rules agreed to in onboarding, which roles from answers wait for (`onboarding.tsx`, Round 21); agreeing gates nothing the core enforces (RULEX) | `+rules` (P) | RULEX or a moderator's grant after acceptance |
| MOD-19 | Join requests and questions | FB DC RD TG WA LI DI | FB membership questions; DC apply to join; RD private communities take requests; TG invite links with approval; WA approve participants | N | `+membership` (P) | INBOX (*has*); PPR (Round 13 blocked item 3) |
| MOD-20 | Gates on new and unverified accounts | DC TW MA RD | DC verification levels 0-4 (email, registered 5 min, member 10 min, phone), explicit media filter 0-2, raid alerts, pause invites or DMs up to 24 h; TW Shield Mode (a preset bundle: followers- or sub-only, no first-time chatters, verified only, an AutoMod level, bulk bans by term); MA approval-only sign-ups | P: Pause Invites (`space-invites`, Round 20); no verification levels | `+automod` (P) | RULEX (rules see time) |
| MOD-21 | Crowd control and low-trust filtering | RD YT X | RD Crowd Control (Moderate, High, Maximum; approved users exempt), ban evasion filter | N | `+automod` (P) | RULEX, CNT |
| MOD-22 | Trust levels and reputation | DI SE HN RD | DI trust levels 0-4 promoted by reading and activity (2018 figures); SE privileges by reputation; HN downvote over 500 karma, flag at 30 (secondary) | N | `+trust` (P) | RUN or RULEX; CNT |
| MOD-23 | Labellers and community notes | BS X TT FB IG | BS labellers chosen per reader, hide, warn or show per label; X Community Notes; TT Footnotes (US; contributors 18+, 6 months on TikTok; rated helpful by people who usually disagree); FB and IG Community Notes (US, unverified) | N | `+labels` (P) | Attestations by a being the reader chose |
| MOD-24 | Shared ban and block lists | TW MX BS MA | TW shared ban info; MX policy lists; BS moderation lists; MA blocklist import | N | `+lists` (P), `+moderation` (P) | XBAN |
| MOD-25 | Teen safety and supervision | DC IG TT SC YT MS | DC Family Center, teen-safe defaults with age checks (2026) [region]; IG Teen Accounts; TT Family Pairing; SC Family Center | N | `+supervision` (P) | VIA (*has*) |
| MOD-26 | Sensitive media blurred | DC X BS MA IG TG | DC blurring by default (2026); BS adult content toggle plus labels | N | `+labels` (P) | — |
| MOD-27 | Spam filtering of DMs | DC IG WA TG | DC DM spam filter and separate request inbox | N | `+requests` (P) | RULEX |
| MOD-28 | Age-restricted spaces | RD DC TU | RD 18+ communities, quarantine; DC age-restricted channels | N | `+labels` (P) | — |
| MOD-29 | Warnings and strikes | MA YT BS DI | MA warnings; BS strikes in the moderation inbox; YT strikes | N | `+moderation` (P) | A scope the moderators read |

**Each platform's actions as bundles of the primitives.** Numbers are MOD rows. "Reason" is MOD-11's options. Details marked (unverified) weren't checked this session.

| Platform action | Revoke membership (01) | Revoke roles (02) | Deny return (03) | Mute (04) | Restrict visibility (05) | Shadow-limit (06) | Remove a range (07) | Suspend (09) | Where (10) | Reason (11) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Discord kick | yes | all | no | | | | | | server | audit log only |
| Discord ban | yes | all | permanent | | | | 0 h to 7 days of messages | | server | audit log only |
| Discord timeout | | | | up to 28 days, read kept | | | | | server | audit log; the person sees a notice |
| Discord AutoMod block | | | | the one message | | | | | channel or server | custom message to the sender |
| Reddit ban | from posting and commenting (still reads a public community) | | 1-999 days or permanent (unverified) | | | | | | community | message sent, mod note |
| Reddit mute | | | | messaging the mods, 3/7/28 days (unverified) | | | | | modmail | — |
| Reddit removal | | | | | | | one item | | community | removal reason, optionally sent |
| Reddit shadowban / suspension | | | | | | site-wide (shadowban) | | site-wide (suspension) | platform | message on suspension (unverified) |
| Slack deactivate | yes, every channel | all | until reactivated | | | | | workspace | workspace | — (unverified) |
| Telegram restrict | | | | per right, until a date | | | | | group | — |
| Telegram ban | yes | all | until a date or forever | | | | optional: all their messages | | group | — |
| Telegram kick | yes | all | no (ban then unban) | | | | | | group | — |
| Mastodon limit | | | | | followers only, follows need approval | | | | instance or remote domain | warning optional |
| Mastodon suspend | yes (all follows) | | until lifted | | | | content deleted after 30 days (unverified) | instance | instance or remote domain | warning optional; appeal |
| Mastodon freeze | | | | everything, read kept | | | | sign-in blocked | instance | warning optional |
| Discourse silence | | | | node-wide, until a date | | | | | site | reason and message |
| Discourse suspend | | | until a date | | | | | site, until a date | site | reason and message |
| Discourse delete user | yes | all | | | | | all posts | | site | — |
| Matrix kick / ban | yes | (power level) | ban: until unbanned | | | | redact | | room, or server ACL for a domain | reason in the event |
| Twitch timeout / ban | | | ban: permanent | timeout: a duration (range unverified) | | | messages cleared | | channel; shared ban info across channels | reason optional |
| YouTube hide user | | | | | | in that channel | | | channel | — |
| Facebook group mute / suspend / remove / block | remove: yes | | block: permanent | mute and suspend: a duration (unverified ranges) | | | "remove recent activity" (unverified) | | group | — (unverified) |
| Hacker News | | | | rate limit (unverified) | | dead posts, banned accounts' posts dead by default (unverified) | | | site | — |
| Lemmy community / site ban | yes | | with an expiry | | | | remove content optional | site ban | community or instance | reason |
| Bluesky takedown and labels | | | | | labels warn or hide per reader | | | takedown by the moderation service | everyone subscribed to that labeller | moderation inbox, appeals |

**Sources.** Discord: https://docs.discord.com/developers/resources/guild, https://docs.discord.com/developers/resources/auto-moderation, https://docs.discord.com/developers/topics/permissions, https://docs.discord.com/developers/change-log, https://discord.com/blog/safer-for-teens-same-discord-for-adults. Reddit: https://support.reddithelp.com/hc/en-us/articles/15484546290068-Community-settings, https://support.reddithelp.com/hc/en-us/articles/15484545006996-Crowd-Control, https://support.reddithelp.com/hc/en-us/articles/15484158762260-Mod-mail-folders, https://support.reddithelp.com/hc/en-us/articles/15484440494356-Moderation-Queue. Telegram restrict rights: https://telegram.org/faq (admin rights); per-right restriction list unverified. Twitch: https://help.twitch.tv/s/article/how-to-manage-harassment-in-chat, https://help.twitch.tv/s/article/shared-chat. YouTube live chat: https://support.google.com/youtube/answer/9826490. Hacker News: https://news.ycombinator.com/newsfaq.html. Bluesky: https://bsky.social/about/blog/10-30-2026-moderation-inbox. TikTok Footnotes: https://support.tiktok.com/et/using-tiktok/exploring-videos/footnotes. Discourse trust levels: https://blog.discourse.org/2018/06/understanding-discourse-trust-levels/. Mastodon limit, suspend and freeze; Discourse silence and suspend; Slack deactivate; Facebook group actions; Lemmy bans: unverified (from knowledge; their help pages weren't fetched this session).

### 2.13 Roles and permissions (PRM)

Discord's rules are written out because they're the deepest of any platform here, not because they're the target. From the developer docs (read this session):

1. A member's **base** permissions are `@everyone`'s server permissions OR'd with every role they hold.
2. **Administrator**, or being the owner, gives everything; channel overwrites are skipped.
3. In a channel, the `@everyone` overwrite is applied (deny, then allow); then **all the member's roles' overwrites together** (OR every role's deny and remove it, then OR every role's allow and add it); then the **member's own overwrite** (deny, then allow).
4. Implicit rules come last: without View Channel nothing else applies; without Send Messages, Mention Everyone, TTS, Attach Files and Embed Links are off; without Connect the other voice permissions are off.
5. Threads take their parent channel's overwrites.
6. **Role order doesn't change the result.** If one role allows and another denies, allow wins. Order matters only for management: a member may manage, assign or reorder only roles below their highest, grant only permissions they hold, and kick, ban or rename only members whose highest role is below theirs. `@everyone` is position 0; equal positions order by id.
7. Categories carry overwrites; a channel can be **synced** with its category (copying its overwrites) or not (sync behaviour unverified in detail).

Discord's model is one bundle, not the model. The primitives under every platform's permissions are: **(a)** grants of verbs to principals per scope; **(b)** an overwrite layer per child scope that allows or denies a verb for a role principal or a being; **(c)** a resolution order between those layers; **(d)** inheritance from a parent scope, optionally synced; **(e)** implicit dependencies between verbs; **(f)** an order over roles that governs who may change whom; **(g)** how a role is held (granted by someone, numeric threshold, chosen by the member, derived from something external). Platforms combine them differently:

| Platform | (a) grants | (b) overwrites | (c) resolution | (d) inheritance | (e) dependencies | (f) order | (g) how held |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Discord | about 50 flags per role | per channel and category, per role and member | `@everyone`, then roles together, then member; allow beats deny between roles | from category, synced or not; threads from parent | yes (View, Send, Connect) | positions; manage only below | granted; onboarding picks; linked roles |
| Matrix | a power level per event type, plus ban, kick, redact, invite | per room only | the user's level against the required level | none between rooms (restricted joins read a space's membership) | none | numeric levels; can't raise others to your own | numeric; creators unlimited (room v12) |
| Telegram | rights chosen per admin | per topic (unverified) | — | — | — | admins added by you | granted per person |
| Zulip | each permission given to any mix of roles, groups and users | per channel (posting, moving, deleting) | union of what's given | groups contain subgroups | — | role order owner, admin, moderator, member, guest | granted; groups |
| Reddit | mod permission sets | — | — | — | — | mod list order (unverified) | granted by invite |
| Slack | workspace roles | per channel posting permissions | — | — | — | owner, admin, member, guest | granted; custom roles [plan] |
| Anytype | viewer, editor, admin, owner per space | none ("no per-object permissions") | — | — | — | the four roles | granted |

None of that is per-site; it's a permission model in the core (AG-3), and it depends on PPR, because many verbs are about props (the name, the look, the layout).

| ID | Feature | Who | Variants and options | Proto | Module | Needs |
| --- | --- | --- | --- | --- | --- | --- |
| PRM-01 | Named roles given to members | DC SL TM ZU MX TG WA RD DI LE TW YT FB LI NO CO AT MM MA | DC up to 250 roles; SL owner, admin, member, guests, custom roles [plan: Enterprise]; ZU owner, admin, moderator, member, guest, plus groups holding permissions; MX numeric power levels 0-100 (room v12: creators have unlimited power, extra creators allowed); TG admins with individual rights and custom titles; RD mod permission sets (everything, users, config, flair, posts, mail, wiki, chat); TW broadcaster, lead mod, mod, VIP; YT owner, manager, editor, live-chat moderator; FB admin, moderator, expert; AT viewer, editor, admin, owner, with no per-object permissions | P: the core's roles on a space, named, coloured and ordered by a role thing its admins write over each (`roles.tsx`, Round 21), given and taken from Server Settings → Roles; Threadhouse's Mod tools grant `mod` (`space-settings.tsx`); what a role may do per prop or channel needs PPR and OVR | `space-settings` Roles, `roles` | — |
| PRM-02 | Role appearance: colour, separate listing, mentionable, icon | DC TW SL | DC colours: primary, plus secondary for a gradient and tertiary for holographic (2025-07; needs the Enhanced Role Styles perk, 3 boosts) [plan]; hoist (listed separately); mentionable; icon or unicode emoji (boost level unverified) [plan]; TW badge per role | P: colour (one, from a palette), shown apart in the member list, mentionable (`roles.tsx`, `members.tsx`, `byline.tsx`, Round 21); no icon, gradient or custom colour, and anyone who may write the role's thing may restyle it (PPR) | `roles`, `members` | PPR |
| PRM-03 | Permission flags per role | DC TG MX ZU RD SL FB DI TM | DC about 50 flags. Server-wide only: Kick, Ban, Administrator, Manage Server, View Audit Log, View Server Insights, Change Nickname, Manage Nicknames, Manage Expressions, Moderate Members, View Monetization Analytics, Create Expressions. Text, voice and stage: Create Invite, Manage Channels, Add Reactions, View Channel, Send Messages, TTS, Manage Messages, Embed Links, Attach Files, Read History, Mention Everyone, External Emoji, Manage Roles, Manage Webhooks, Use App Commands, External Stickers, Voice Messages, Send Polls, External Apps, Bypass Slowmode. Voice: Priority Speaker, Speak, Deafen, Voice Activity, Soundboard, External Sounds, Set Voice Status, Stream, Connect, Mute, Move, Manage and Create Events. Stage: Request to Speak. Text: Manage Threads, Create Public and Private Threads, Send in Threads, Pin Messages. Splits: Pin Messages (2025-08, enforced 2026-01) and Bypass Slowmode (2025-11). TG admin rights (change info, delete, ban, invite, pin, manage topics, video chats, post stories, stay anonymous, add admins); MX power level per event type plus ban, kick, redact, invite; ZU most permissions given to any mix of roles, groups and users | N: one set of core roles (read, write, admin, mod); anyone who can write a space can set every prop (Round 6 finding) | `roles` | VERB (*has*), PPR, MAY (CF13) |
| PRM-04 | The base role everyone has | DC MX ZU SL TG | DC `@everyone` (position 0); MX `users_default`; ZU defaults per role | P: readers and writers given at make, `read@related:contains` (`src/actions.ts`) | `roles` | — |
| PRM-05 | Administrator and owner | DC SL TG RD MX FB NO ZU | DC Administrator bypasses overwrites, owner above all, 2FA required for some flags when the server asks; SL primary owner; MX creators (room v12) | P: owner is the creator, `admin` role; who may see settings (`owns` in `modules.tsx`) | `space-settings` | HIER |
| PRM-06 | Transfer ownership | DC SL TG RD WA FB | TG ownership to an admin after the owner leaves for a week (2026-02); DC transfer with 2FA | N | `space-settings` | — (exchange is handing over `admin`, findings Round 9) |
| PRM-07 | Role hierarchy for managing others | DC TG MX ZU | DC manage only roles below your highest; grant only what you hold; act only on members below; MX can't raise anyone to or above your own level | N | `roles` | HIER (AG-3) |
| PRM-08 | Overwrites per category and channel | DC SL ZU MX TM TG | DC allow and deny per role and per member, layered as above; SL posting permissions per channel; ZU per-channel posting and moving policies; MX per-room power levels; TG per-topic (unverified) | N (Round 13 blocked item 2) | `+permissions` (P) | OVR (AG-3), PPR |
| PRM-09 | Category sync | DC | A channel copies its category's overwrites while synced | N | `+permissions` (P) | OVR (inheritance from the parent scope) |
| PRM-10 | Implicit permission dependencies | DC MX | DC: no View Channel means nothing else; no Send means no attachments, embeds, mentions; no Connect means no voice | N | `+permissions` (P) | OVR (verbs implying others) |
| PRM-11 | Private channels and rooms | DC SL TM ZU MX TG MM | DC by View Channel overwrites; SL private channels; TM private channels (up to 5,000 members since 2026-04, rolling out) and shared channels; ZU private with or without shared history; MX invite, knock (room v7), restricted to a space's members (v8), knock-restricted (v10) | P: `readers` set when a channel is made; no UI to choose | `channels` option, `+permissions` (P) | — (`readers` at make, *has*) |
| PRM-12 | History for new members | ZU MX TG WA SG DC SL | ZU shared or protected history; MX `history_visibility` world-readable, shared, invited, joined; TG history for new members on or off; DC Read Message History | N | `channels` option | SEAL (*has*: history per reader) |
| PRM-13 | Guests and single-channel members | SL TM ZU NO CO DC | SL single- and multi-channel guests; NO guests (limit by plan); DC temporary membership (removed on disconnect without a role) | N | `roles` | `readers` per channel (*has*) |
| PRM-14 | Groups for mentions | SL ZU DC TM | SL user groups (`@design`) [plan: sources conflict]; ZU user groups with subgroups; DC mentionable roles; TM tags | P: a mentionable role is suggested by its name and drawn as it in its colour; its key is the word in the text and shows as the key while writing (`mentions.tsx`, `roles.tsx`, Round 21) | `roles`, `+mentions` (P) | — |
| PRM-15 | Roles members choose themselves | DC | DC Channels & Roles in onboarding (roles marked "in prompt"), reaction roles through apps | P: roles chosen in onboarding, given by a program holding an admin's being (`src/programs/onboarder.ts`, Round 21); no reaction roles | `onboarding` | RULEX (a grant made by a rule on request) |
| PRM-16 | Roles from linked accounts | DC | DC linked roles: an app verifies something external and the role follows | N | `roles` | EDGE, RUN |
| PRM-17 | Invite links | DC SL TG WA SG MX ZU MA FB RD | DC expiry 30 min to 7 days or never, max uses, temporary membership, vanity URL [plan: boost level 3]; TG expiry, limits, approval, named links, paid subscription links; WA reset link; SG approve; MA invite links for sign-up (expiry, uses) | P: invite links from a space, listed with inviter, uses and time left, revoked, paused (`space-invites`, Round 20); no codes or vanity URLs | `invite` | SID for vanity links |
| PRM-18 | Node administrators | MA LE DI MX MM ZU | Instance or server admins and moderators | Y: Node settings (members, admins, invites, SMTP, providers, apps; README "Node settings") | node settings | — |

**Sources.** Discord permissions, roles, channels, timeouts, changes: https://docs.discord.com/developers/topics/permissions, https://docs.discord.com/developers/resources/channel, https://docs.discord.com/developers/change-log; role styles: https://discord.com/blog/get-more-from-your-boosts-with-new-server-perks; caps (support snippet): https://support.discord.com/hc/en-us/articles/33694251638295-Discord-Account-Caps-Server-Caps-and-More. Matrix room versions: https://spec.matrix.org/v1.19/rooms/. Zulip permissions: https://zulip.com/api/group-setting-values, https://zulip.com/api/roles-and-permissions. Teams channels: https://learn.microsoft.com/en-us/microsoftteams/limits-specifications-teams, https://learn.microsoft.com/en-us/microsoftteams/private-channels. Telegram: https://telegram.org/faq, https://telegram.org/blog. Anytype roles: https://doc.anytype.io/anytype/collaborate/collaboration. Slack user groups: https://slack.com/pricing (conflicting with the free-limits article).

### 2.14 Communities and servers (COM)

Discord's channel types are compositions, not new mechanisms: a channel is a space whose own `composition` prop says how it's drawn (Round 6: any space may carry one). A **forum channel** is a container of posts where each post is a sub-container (`+threads`), with `+tags`, a list or gallery layout of `feed`, a `heading`, and a composer that requires a title and maybe a tag. A **media channel** is the same with an image required and the gallery layout. An **announcement channel** is a text channel plus `+republish`. A **stage channel** is `+stage`. A **voice channel** is `+calls` with a text chat beside it.

| ID | Feature | Who | Variants and options | Proto | Module | Needs |
| --- | --- | --- | --- | --- | --- | --- |
| COM-01 | Create a server or community | DC SL TM ZU MX TG WA RD DI LE FB LI MM | DC from a template (gaming, school club…) or from scratch; RD name, description, topics, type, mature flag; FB public or private, visible or hidden; WA community of up to 100 groups with an announcement group | Y: `create-space` (with a first #general), Create a community | `create-space` | — |
| COM-02 | Server templates | DC NO SL TM | DC template by link: channels, roles, settings, no messages | N | `create-space` option | `copy` (*has*) |
| COM-03 | Overview: name, icon, banner, description | DC RD SL TG WA FB MX ZU | DC icon, banner (boost level), invite splash, description | Y: name, description, icon and banner pictures (`space-settings`, Round 20) | `space-settings` | BLOB; PPR (a role for names but not the look) |
| COM-04 | Community appearance by its owner | RD DI MA TU DC | RD base and highlight colours, banner, icon (old Reddit: a stylesheet); DI themes and components; MA admin CSS; TU blog themes | Y: owner CSS through the sanitiser, the look editor (`src/owner-css.ts`, Round 15) | `space-settings` Appearance | PPR |
| COM-05 | The space's arrangement by its owner | TU DI NO CO | TU themes rearrange a blog; NO and CO pages are layouts | Y: the layout editor, "For everyone" (Round 13) | layout editor | PPR |
| COM-06 | Join and leave | RD DC FB LE TG MX ZU WA LI | RD join; RD public, restricted (approved users post or comment), private (join requests); DC join by invite or discovery; LE subscribe | P: Join is shown and says it needs an invite (Round 13); invite links work | `community-header`, `+membership` (P) | PPR (Round 13 blocked item 3), MAY |
| COM-07 | Member list by role, online and offline | DC ZU MX TG TW WA SL | DC hoisted roles, then Online and Offline counts; ZU with presence | Y: roles shown apart, each member once under the first, then Online — N and Offline — N with presence; names in their role's colour (`members`, `presence`, `roles`, Rounds 20-21) | `members`, `+presence` (P) | CNT, SIG |
| COM-08 | Member and online counts | RD DC FB TG YT | RD members and weekly visitors (unverified); DC member and online counts in invites | N | `about`, `community-header` | CNT |
| COM-09 | Channel management | DC SL ZU MX TG | Create, rename, topic, reorder, delete, archive, convert to private, NSFW flag, slow mode; ZU channel colour, description, posting policy | P: Create Channel from the server menu and the + beside a channel list, as any type the space allows, private or not (`create-channel.tsx`, Round 21); rename by title (`title` `rename`); no reorder, delete or slow mode | `space-menu`, `channels`, `title` | PPR |
| COM-10 | Channel types | DC | Text, voice, announcement, stage, forum, media, category | P: text, announcement and forum channels, each made from Create Channel by a type that is data (the preset's list, or the space's own: `create-channel.tsx`, Round 21); no voice, stage or media | compositions per channel | (see above) |
| COM-11 | Forum channels: posts as threads | DC TG FB DI | DC: a post is a public thread that starts with a message; needs Send Messages; first message up to 25 MiB and 3 stickers; a post can be pinned to the top; TG forum groups with topics; DI categories are forums | Y: a forum channel whose posts are threads with titles, tags, reply counts and pictures (`INNER["forum-channel"]`, Round 20) | `feed`, `+threads` (P), `heading`, `composer` | — |
| COM-12 | Forum tags, required and moderated | DC DI SE RD | DC up to 20 tags per channel (20 chars, optional emoji), at most 5 on a post, a "moderated" tag only Manage Threads may set, "require tag" for new posts; DI tag groups and required tags per category; RD post flair (COM-14) | P: tags offered by the channel, required as an option (`labels`, `thread-start`, Round 20); moderated tags need PPR | `+tags` (P) | VERB with a role for moderated tags; RULEX for required |
| COM-13 | Forum sort, layout, guidelines, default reaction | DC | Sort by latest activity or creation; list or gallery layout; post guidelines up to 4,096 chars; one default reaction emoji; per-post slow mode copied into each new post at creation | P: sort by activity or date and list or gallery (Round 20); no guidelines or default reaction | `feed`, `sort`, `title`, `reactions`, `+moderation` (P) options | — |
| COM-14 | Post and user flair | RD TW YT DC | RD post flair (templates, colours, mod-only), user flair per community (user- or mod-set); TW chat badges; YT member badges | P: post flair from the community's list and user flair, both with colours (`labels`, `space-profile`, Round 20); mod-only flair needs PPR | `+tags` (P), `+space-profile` (P) | AG-20 |
| COM-15 | Media channels | DC | A forum where posts need an image, gallery first; option to hide download buttons; still in development in the docs | N | `+gallery` (P), `+threads` (P) | — |
| COM-16 | About, rules and moderators cards | RD LE DI | About (description, created, members), rules, moderators with "Message the mods" | P: About (`about.tsx`) and Moderators (`moderators.tsx`); no rules | `about`, `moderators`, `+rules` (P) | — |
| COM-17 | Wiki pages for a community | RD DI | RD wiki with permissions; DI wiki posts (TL3 can make own posts wiki) | N | `blocks`, `tree` in a community | PPR |
| COM-18 | Sidebar widgets | RD DI | RD community bookmarks, text, image, calendar, button widgets | P: a community's coming events as a side card, made from it (`events` `surface: card`, Round 21); no other widgets | layout regions with `about`-like modules | — |
| COM-19 | Onboarding | DC SL FB | DC onboarding: at least 7 default channels (5 where everyone can post), questions (multiple choice or dropdown) that give roles and channels, server guide, welcome message, to-dos, resource pages; welcome screen | P: questions whose options name channels (the member's own choice, from their answers) and roles (given by a program), rules to agree to, a welcome, Channels & Roles to answer again (`onboarding.tsx`, `src/onboarding.ts`, Round 21); no admin editor, default-channel limits, server guide, to-dos or resource pages | `onboarding` | RULEX (grants from answers) |
| COM-20 | Community types | RD FB LI DC TG MX | RD public, restricted, private; FB public or private and visible or hidden; private groups may now become public with a 3-day cancel window, and earlier content stays visible only to earlier members (2025-11); LI public or private groups; MX public, invite, knock, restricted | P: readers and writers at make give all of these; no UI | `create-space`, `space-settings` options | SEAL for "earlier content to earlier members" (*has*) |
| COM-21 | Spaces inside spaces | MX DI NO SL DC | MX spaces of spaces; DI subcategories (3 levels); NO teamspaces; DC categories | P: any space can contain others (a server contains channels); one level drawn | `channels`, `tree` | — |
| COM-22 | Server folders in the rail | DC TG SL | DC folders with name and colour | N | `spaces` option | — |
| COM-23 | Short and vanity addresses | DC RD TG MX SL FB | DC vanity URL [plan: Level 3]; RD `r/name`; TG `t.me/name`; MX `#alias:server` | N: addresses carry 43-character keys (CF16) | URLs | SID (CF16), NAME |
| COM-24 | Server boosts and perks | DC TG | DC boosts: Level 1 at 2 boosts, 2 at 7, 3 at 14; perks by level (emoji, stickers, soundboard slots, audio quality, uploads, banner, vanity URL); Server Tags and Enhanced Role Styles at 3 boosts each, independent of level (2025); TG channel boosts unlock stories, colours, custom emoji | N | `+entitlements` (P) | AG-10, PAY |
| COM-25 | Server tags (a tag beside members' names) | DC | 4 characters and an icon, not unique, 3 boosts; people can apply to join from it (2025) | N | `+badges` (P) | — |
| COM-26 | Archive or close a space | SL ZU DI RD MX | SL archive channel; ZU archive channel; RD archive posts after 6 months (option); MX tombstone on room upgrade | N | `space-settings` | Revoking `write@*` (*has*) |
| COM-27 | Leave and delete a space | @chat @forum FB LI | Leave server; delete server (owner) | N | `space-menu` | DEL |
| COM-28 | Insights for a community | RD DC FB YT LI TG | DC View Server Insights permission; TG channel stats | N | `+analytics` (P) | VIEW, CNT |
| COM-29 | Place-scoped communities | ND FB | ND neighbourhood by verified address | N | `+places` (P), `+membership` (P) | EDGE (address verification) |

**Sources.** Discord forums, media channels, onboarding, boosts and server tags: https://docs.discord.com/developers/resources/channel, https://docs.discord.com/developers/resources/guild (the onboarding, prompt and option objects read in Round 21), https://discord.com/blog/get-more-from-your-boosts-with-new-server-perks; Server Boosting FAQ and Server Tags (support snippets). Reddit community types: https://support.reddithelp.com/hc/en-us/articles/15484546290068-Community-settings. Facebook groups: https://about.fb.com/news/2025/11/facebook-update-group-admins-flexibility-protecting-member-privacy/. WhatsApp communities: https://faq.whatsapp.com/1088878800305460. Matrix rooms: https://spec.matrix.org/v1.19/rooms/. Reddit flair, wiki, widgets: unverified.

### 2.15 Events (EVT)

| ID | Feature | Who | Variants and options | Proto | Module | Needs |
| --- | --- | --- | --- | --- | --- | --- |
| EVT-01 | Scheduled events | DC FB LI WA TM DI ND | DC types stage, voice, external (external needs a place and an end); name 1-100, description up to 1,000; up to 100 scheduled or active per server; scheduled → active → completed or cancelled; not started a few hours after its time is cancelled, voice and stage end when the last person leaves; FB public or private, co-hosts, online; LI online or in person, with Live; WA events in groups and communities (unverified); DI calendar plugin | P: Discord's events: create, cards, an event's own page, state from times, cancelling (`events`, Rounds 20-21); no state changes without RUN | `events` | An `event` kind (AG-1); RUN for automatic changes |
| EVT-02 | RSVP and interest | FB LI DC WA DI | FB going, interested; WA going, maybe, not going (unverified); DC interested | P: answers as data, Discord's Interested or Going, Maybe and Can't go, each a mark, with who gave each on the event's page (`events`, Round 21); counts of held marks (CF3) | `events`, `reactions` | CNT |
| EVT-03 | Recurring events | DC FB TM | DC yearly, monthly, weekly or daily, restricted combinations, only weekly may use every 2 | P: Discord's repeats (weekly, every other week, monthly by weekday, yearly, weekdays), each time worked out by readers (`events`, Round 21); no exceptions for one time, no end | `events` | — |
| EVT-04 | Calendar views and export | FB DC DI NO CO TM | ICS, add to calendar; NO calendar view | N | `events`, `+db-views` (P) | — |
| EVT-05 | Event reminders | FB DC LI IG | IG countdown sticker reminders | N | `events`, `+notifications` (P) | RUN, PUSH |
| EVT-06 | Tickets | FB LI TT | Paid events (status unverified); TT GO bookings (2026-05) | N | `+shop` (P) | PAY |

**Sources.** Discord events: https://docs.discord.com/developers/resources/guild-scheduled-event (recurrence rule fields and limits read in Round 21). TikTok GO: https://newsroom.tiktok.com/introducing-tiktok-go?lang=en. Facebook, LinkedIn, WhatsApp events: unverified.

### 2.16 Commerce (SHP)

| ID | Feature | Who | Variants and options | Proto | Module | Needs |
| --- | --- | --- | --- | --- | --- | --- |
| SHP-01 | Marketplace listings | FB ND WA TG | FB Marketplace: category, price, place, condition, messaging the seller, mark sold (shipping status unverified); ND for sale and free; WA Business catalogue | N | `+listing` (P) | A `listing` kind (AG-1); PAY outside |
| SHP-02 | Shops and product tags | IG FB TT PI YT WA | TT Shop; PI product pins and shop tab on boards; YT shopping; IG product tags | N | `+shop` (P) | PAY |
| SHP-03 | Payments between people | WA TG IM WC LN X | WA payments [region: India, Brazil]; TG Stars (digital goods; withdrawable through Fragment after 21 days); X Money (status unverified) | N | `+payments` (P), adapter | PAY |
| SHP-04 | Digital goods for your profile | DC TG SC | DC Shop (decorations, effects, nameplates) and Orbs from Quests (not cashable); TG gifts, upgradable to collectibles on TON, a gift marketplace, crafting (2026-02) | N | `+shop` (P) | PAY |
| SHP-05 | Ads and promotion | X IG FB TT RD LI YT PI SC TU TG | TU Blaze; PI Promote a Pin (2026-03), Visual Search Ads (2026-09) [region: US, Canada] | N | `+ads` (P) | PAY |
| SHP-06 | Business messaging | WA IG MS TG | WA Business catalogues, quick replies, labels, greeting and away messages; TG Business hours, location, quick replies, chatbots [plan: Premium] (unverified details) | N | `+business` (P) | RUN |

**Sources.** Telegram Stars and gifts: https://core.telegram.org/api/stars, https://telegram.org/blog/collectible-gifts-and-more. Discord Orbs (support snippet): https://support.discord.com/hc/en-us/articles/30593690165783-Discord-Orbs-FAQ. Pinterest: https://newsroom.pinterest.com/news/new-pinterest-visual-search-performance-ads/. The rest unverified.

### 2.17 Creator tools and monetisation (CRE)

| ID | Feature | Who | Variants and options | Proto | Module | Needs |
| --- | --- | --- | --- | --- | --- | --- |
| CRE-01 | Paid memberships and subscriptions | X YT TW PT SU IG FB TG DC TT | YT memberships: channel needs 500 subscribers and recent uploads, buyers 18+, perks by level (badges, emoji, members-only posts and chat); TW tiers 1-3; TG paid channel subscriptions in Stars; DC Server Subscriptions [region: unverified]; TT LIVE Subscription needs 1,000 followers | N | `+subscriptions` (P) | PAY; grants with `until` (*has*) |
| CRE-02 | Members-only content | YT PT SU TG IG X DC | YT posts by membership level; TG paid media; PT posts by tier | N | `+subscriptions` (P) | SEAL (*has*: readers only, sealed for real protection) |
| CRE-03 | Tips and paid messages | YT TW TT IG FB TG X SC | YT Super Chat and Super Stickers (no refund if deleted), Super Thanks; TW Bits; TT LIVE gifts (18+ to buy, 19+ in South Korea); TG Star messages | N | `+tips` (P) | PAY |
| CRE-04 | Paid boosts of a post or creator | YT | YT Hype: long videos in their first 7 days, from partner channels with 500 to 500,000 subscribers, 3 free a week, more for Jewels, a leaderboard [region] | N | `+tips` (P) | PAY, CNT |
| CRE-05 | Creator revenue programmes | X YT TT SC IG FB | X ads revenue sharing; YT Partner Programme; TT Creator Rewards | N | out of scope for modules | PAY |
| CRE-06 | Analytics for creators | YT TT IG X LI TG PI SU DC | TG channel statistics; X analytics [plan] | N | `+analytics` (P) | VIEW, CNT |
| CRE-07 | Newsletters by email | SU LI MA | SU; LI newsletters; MA email subscriptions to accounts (4.6) | N | `+publish` (P) | RUN, an email edge |
| CRE-08 | Premium tiers for people | DC X TG RD LI YT SC IG SL NO OB EV | DC Nitro and Nitro Basic; X Basic, Premium, Premium+ (said to merge into one subscription 2026-10, unverified); TG Premium; SC Snapchat+, Platinum, Lens+ [region]; IG Plus (2026); OB Sync and Publish | N | `+entitlements` (P) | AG-10, PAY |
| CRE-09 | Channel points and predictions | TW YT | TW points from watching, following, raids; predictions (Affiliates and Partners; winners split the pool by stake) | N | `+points` (P) | CNT; RUN to settle |
| CRE-10 | Raids (send your audience to another) | TW | TW raid at the end of a stream | N | `+live` (P) | — |
| CRE-11 | Clips of live moments | TW DC YT | TW clips; DC Clips (early access, 2026) | N | `+video` (P) | — |

**Sources.** YouTube memberships, Super Chat, Hype: https://support.google.com/youtube/answer/7636690, https://support.google.com/youtube/answer/7288782, https://support.google.com/youtube/answer/15509925. Twitch points and predictions: https://help.twitch.tv/s/article/viewer-channel-point-guide. TikTok LIVE: https://support.tiktok.com/legal/virtual-items?lang=en, https://newsroom.tiktok.com/en-us/live-subscription-invite-only. Snapchat plans: https://help.snapchat.com/hc/en-us/articles/45845487406740. Discord Clips: https://discord.com/blog/nitros-biggest-year-yet-a-look-back-at-2026. X subscription change (secondary, unverified): https://www.lilachbullock.com/x-premium-worth-it-2026/.

### 2.18 Integrations: bots, webhooks, APIs, apps (INT)

| ID | Feature | Who | Variants and options | Proto | Module | Needs |
| --- | --- | --- | --- | --- | --- | --- |
| INT-01 | Bots as accounts | DC SL TM ZU MX TG MM MA BS RD TW LN WC | DC bot users with intents; TG Bot API, bots that manage bots and bot-to-bot chats (2026); ZU generic, incoming, outgoing, embedded bots; MX app services | P: a bot is a being whose key a program holds, acting with a token over the same API (`src/programs/announcer.ts`, Round 20); no key of its own in the world (CF9, CF10) | `+bots` (P) | RUN (a being whose key a program holds), VIA (*has*) |
| INT-02 | Incoming webhooks | DC SL TM ZU MM MX DI | DC name and avatar per message, into threads; SL incoming webhooks; DI chat webhooks | N | `+webhooks` (P) at the node's edge | A key granted write on one channel, with `until` (*has*) |
| INT-03 | Events out (outgoing webhooks, streams) | SL DC ZU TG MX MA BS NO | SL Events API; DC gateway; BS firehose and Jetstream; MA streaming API | P: the relay protocol subscribes to scopes and pushes ops (`src/protocol.ts`, `src/relay.ts`); no webhook delivery | `+webhooks` (P) | FAN |
| INT-04 | App commands | DC SL TM TG MM | DC slash, user and message commands with options, choices, autocomplete (fuzzy, 2026-09), up to 100 permission overwrites each; SL; TM message extensions | N | `+commands` (P), `+bots` (P) | OVR |
| INT-05 | Interactive message components | DC SL TM TG | DC buttons, select menus, modals (and newer layout components, unverified); TG inline keyboards, in-message buttons (2026-08); SL Block Kit; TM Adaptive Cards | P: embedded things with buttons that call the kind's verbs (`embed.tsx`) | `embeds` | VERB, RULES (*has*) |
| INT-06 | Apps that sign in with the platform | DC SL X BS MA RD NO ZU | OAuth scopes; BS OAuth; RD paid API tiers (2023) | P: the node signs in with outside providers and lists apps that sign in with it; any program uses the same API with a bearer token limited to some beings and node rights (Round 19); no in-world delegated key per app (CF9, CF10) | node settings | KEY (CF9, CF10: a narrower `self` per app) |
| INT-07 | A public API | @all -IM -SG -BR -AP -KE | WA Business API only; IG, TT limited | Y: the HTTP API (`/api/project`, actions in `src/actions.ts`, `src/http.ts`), the account and node-settings API included, with a cookie or a bearer token alike (Round 19) | node | — |
| INT-08 | Embedding on other websites | X BS MA IG TT YT RD PI DC TG FB LI | oEmbed, embed code; DC server widget | N | `+embed-out` (P) | — |
| INT-09 | Mini apps and activities | TG DC WC LN MX CO MM TM | TG Mini Apps; DC Activities; WC Mini Programs; LN LIFF; MX widgets; CO Packs | P: kinds with rules as data are drawn in posts (`embeds`); no third-party UI | `embeds`, `+apps` (P) | AG-11 |
| INT-10 | Plugins and themes for the client | OB LS MM DI RO | OB community plugins and themes; DI plugins and theme components; MM plugins | P: the module set is open in code and the table wires them (`public/space/modules.tsx`); owner and viewer CSS; nothing loads someone else's code | `public/space/modules.tsx` | AG-11 |
| INT-11 | Workflows and automations | SL TM NO CO DC | SL Workflow Builder on every plan, branching [plan: Business+]; NO database automations [plan: Plus], Custom Agents on triggers or schedules (2026-02, credits from 2026-05) [plan]; CO automations; TM Workflows | N | `+automations` (P) | RUN, RULEX |
| INT-12 | App directory | SL DC TM ZU NO OB | DC App Directory; OB plugin directory | N | `+apps` (P) | — |
| INT-13 | Bridges to other networks | MX BS MA TH ZU MM | MX bridges (Discord, Slack, Telegram, WhatsApp, Signal, IRC); Bridgy Fed (BS and MA); TH fediverse sharing (opt-in; fediverse feed of top-level posts, 2025-06); RC Matrix federation | P: the adapter shape and one adapter, a markdown vault, import only (`src/adapters/`) | adapters | — |
| INT-14 | Import from other platforms | NO OB ZU MM MA BS DI | NO from Evernote, Trello, Confluence, Asana, Monday, Google Docs, files (md, docx, csv, html, pdf, zip); OB importer; ZU from Slack, Mattermost, Rocket.Chat; MA follows, blocks, mutes, lists by CSV | P: markdown vault adapter (`src/adapters/markdown-vault.ts`) | adapters | — |
| INT-15 | User-installed apps | DC | Usable anywhere; their replies are ephemeral in a server unless it grants Use External Apps | N | `+apps` (P) | OVR |
| INT-16 | AI assistants | WA IG MS FB X SL TM NO SC LI CO EV ON KE AP TG RD | Meta AI; Grok; SL Slackbot [plan by tier]; TM Copilot; NO Notion Agent, AI Meeting Notes [plan]; SC My AI (stored; delete recent messages or all); TG AI summaries and guest AI bots (2026) | N | `+ai` (P) | VIA (*has*: an agent acting for someone) |
| INT-17 | Third-party clients | MA BS MX ZU LE TG MM X RD | Allowed and documented (MA, BS, MX, ZU); paid or limited API (X, RD); forbidden (DC) | Y: anything that speaks the HTTP API or the relay protocol | node | — |
| INT-18 | Games and interactive things in chat | DC TG IM FB WC | TG bot games; IM apps (GamePigeon) | Y: noughts and crosses as a kind with verbs, played in a chat and moved to a page (`embed.tsx`) | `embeds` | VERB, RULES (*has*) |

**Sources.** Discord app commands, user apps, components: https://docs.discord.com/developers/interactions/application-commands, https://docs.discord.com/developers/change-log. Telegram 2026: https://telegram.org/blog. Slack Workflow Builder and AI: https://slack.com/pricing. Notion agents and imports: https://www.notion.com/releases/2026-02-24, https://www.notion.com/releases/2026-05-05, https://www.notion.com/help/import-data-into-notion. Threads fediverse (secondary): https://techcrunch.com/2025/06/17/threads-expands-open-social-web-integrations-with-fediverse-feed-user-profile-search. Rocket.Chat: https://docs.rocket.chat/docs/federation-architecture-and-capabilities. Snapchat My AI: https://help.snapchat.com/hc/en-us/articles/18937378754324. Mastodon import: https://docs.joinmastodon.org/user/moving/.

### 2.19 Accessibility (ACC)

| ID | Feature | Who | Variants and options | Proto | Module | Needs |
| --- | --- | --- | --- | --- | --- | --- |
| ACC-01 | Alt text on images | X BS MA IG FB LI DC TU TH SL | BS and MA reminders or a require-alt setting (unverified); FB and IG automatic alt text; DC alt text on attachments | N: an image's alt is the item's text (`media.tsx`) | `+attachments` (P), `media` | — |
| ACC-02 | Captions on video and audio | YT TT IG X BS LI TM DC | YT and TT automatic captions; BS caption files; TM live captions | N | `+video` (P) | EDGE |
| ACC-03 | Semantic markup for assistive technology | @all | Landmarks, feeds, dialogs, live regions | Y: `article`, `nav`, `aside`, `dialog`, `time datetime`, state as `aria-*` (Round 6); a region may be a landmark, one `main` per page (`landmark`, `src/composition.ts`, drawn by `public/space/space.tsx`); skip links (`skip-link`); what arrives and what an action came to said through live regions made once (`public/live.ts`, `Said`); axe over every surface in the click-through, inside shadow roots, with none found (Round 21) | every module | — |
| ACC-04 | Keyboard shortcuts, listed and rebindable | DC SL ZU MX TG X MA OB NO LS RO AT | DC keybind settings; OB custom hotkeys; ZU extensive | Y: one command set with a cheatsheet, settings page and rebinding (`public/commands.ts`, `public/keyui.tsx`); every control reached by Tab with its focus shown on each site's skin, composite widgets by the arrow keys with one Tab stop (`public/roving.ts`, interact's `toolbarKeys`), surfaces taking focus and closing on Escape (Round 21) | modules' commands | — |
| ACC-05 | Command palette and quick switcher | OB NO SL DC ZU LS RO AT CO | DC and SL Ctrl+K; OB command palette | Y: `public/palette.ts` | app | — |
| ACC-06 | Reduced motion | DC X MA TG IG SL | DC sync with the OS | Y: system, reduced, full (`public/motion/motion.ts`); every duration a token scaled by one switch both settings set (`--motion-allowed`, `public/chrome.css`; `test/motion-tokens.test.ts`) | app | — |
| ACC-07 | Text size and zoom | DC X SL TG RD BS | DC chat font scaling and zoom; X font size | N: possible in the viewer's CSS, no control | `user-settings` option | — |
| ACC-08 | Contrast, saturation and colour options | DC SL X | DC saturation, link underlines, role colour contrast | P: themes and the viewer's own stylesheet (Round 6); text on the accent and the accent as text meet 4.5:1 whatever the accent (`--accent-text`, `--accent-ink`, Round 21). No saturation, link-underline or role-colour settings | app theme | — |
| ACC-09 | Autoplay and animation of media | X MA DC RD IG | MA autoplay GIFs; DC play animated emoji and stickers | N | `user-settings` option | — |
| ACC-10 | Text to speech and dictation | DC IM SL | DC `/tts` (Send TTS permission); SL voice dictation (2026-06) | N | `composer` option | — |
| ACC-11 | Interface languages | @all | Translated interface, right-to-left layouts | N: English only | app | — |

**Sources.** Discord TTS permission: https://docs.discord.com/developers/topics/permissions. Slack dictation: Slack release notes via https://slack.com/help. Alt-text settings: unverified.

### 2.20 Settings and personalisation (SET)

| ID | Feature | Who | Variants and options | Proto | Module | Needs |
| --- | --- | --- | --- | --- | --- | --- |
| SET-01 | Light, dark, system theme | @all | X Default, Dim, Lights out; DC light, dark, sync | Y: Daylight, Night, Moss (`public/themes.ts`) | app theme | — |
| SET-02 | Colour themes and accents | DC X TG SL ZU TU OB | DC colour themes [plan: Nitro]; TG custom themes and chat wallpapers | Y: the viewer's theme is a whole stylesheet (Round 6) | app theme | — |
| SET-03 | The viewer's own CSS | OB LS MX | OB CSS snippets in `.obsidian/snippets`; LS `custom.css` | Y: client theme CSS editor (Round 6) | app theme | — |
| SET-04 | The owner's CSS for their space or page | TU RD MA DI | TU blog HTML and CSS; old Reddit stylesheets; MA admin CSS; DI themes | Y: sanitised owner CSS, the look editor, turning it off per visit (Rounds 6, 15) | `space-settings` Appearance | PPR |
| SET-05 | Wallpaper or theme per conversation | TG WA IM MS IG | Per chat | N | `space-settings` look per chat | PPR |
| SET-06 | Arranging a site for yourself | — | Rearranging any space for yourself only | Y: "Arrange this page for yourself…" (Round 13 Layout editor) | layout editor | — |
| SET-07 | Icon set choice | — | A person's icon sets in fallback order | Y: Round 13 Icons | app | — |
| SET-08 | Content languages | X BS MA YT TT | BS content languages for feeds; MA language filters | N | `user-settings` option | — |
| SET-09 | Settings kept across devices | DC SL TG OB MA X NO | OB settings through Sync [plan] | Y: the person's `prefs` thing (`src/kinds.ts` `prefs`) | app | — |
| SET-10 | Sidebar order and hiding | SL TM DC TG ZU | SL reorderable sidebar tabs (2026-09); DC hide muted channels, show all channels | N | `channels`, `spaces` options | — |
| SET-11 | Connected accounts | DC X YT | DC connections (Steam, Spotify, GitHub…) | N | `+profile-fields` (P) | EDGE |
| SET-12 | Notification sounds | DC TG SL ZU | Per event and per chat | N | `+notify-settings` (P) | — |

**Sources.** Slack sidebar: https://slack.com/help/articles/29873996048019. The rest: the prototype's code and Rounds 6, 13, 15.

### 2.21 Privacy and security (PRV)

| ID | Feature | Who | Variants and options | Proto | Module | Needs |
| --- | --- | --- | --- | --- | --- | --- |
| PRV-01 | End-to-end encrypted direct messages | SG WA IM MS TG MX X IG SC | SG, WA, IM by default; MS default (since late 2023, unverified date); TG secret chats only (one device, no forwarding); MX by default for DMs; X XChat (keys stored on X's servers behind a 4-digit PIN, per researchers) (2025-2026); IM RCS end-to-end encrypted beta in iOS 26.5 (carrier-dependent) | N: the core seals scopes; the prototype doesn't, and the node holds every key ("This node holds your key", Round 12) | `+sealed` (P) on `channels` | SEAL (*has*), KEY (CF9) |
| PRV-02 | End-to-end encrypted groups | SG WA IM MX MS | SG groups; WA; MX Megolm; RC drops it in federated rooms | N | `+sealed` (P) | TREE (*has*), KEY |
| PRV-03 | An end time on items | SG WA TG SC MS IG X FB BR | Measured from sending (WA 24 h, 7 d, 90 d; TG 24 h, 7 d, 1 month or custom; IG stories 24 h) or from being seen (SC after viewing, 24 h or 7 d after viewing; TG secret-chat timers start when read; IG Instants once seen, else 24 h) | N | `+expiry` (P) | DEL (AG-5), RUN; SEAL with key deletion as the honest form |
| PRV-04 | A limit on views | WA IG SG TG SC MS | Once (WA photos, videos, voice; SG; TG); once with one replay (IG) | N | `+expiry` (P) | HIDE or SEAL per viewer (*has*); the client honours it |
| PRV-05 | Screenshot notices and blocking | SC IG TG WA SG | SC notices; TG best-effort notices in secret chats, "restrict saving content" in groups and channels; WA blocks screenshots of view-once; SG screen security; IG teens can't screenshot Instants (2026) | N | `+expiry` (P) | — (the client and OS) |
| PRV-21 | Keeping an ephemeral item | SC IG TG | SC saving, replying or reacting keeps a chat message (removed if you unfriend); IG archive and highlights for your own stories, Instants kept privately for a year; TG save to Saved Messages (not in secret chats) | N | `+expiry` (P) | — |
| PRV-22 | Who sets the timer, and defaults | WA TG SC SG | WA anyone, or only admins in groups; SC anyone in the chat, new messages only; TG a default for all new chats | N | `+expiry` (P) option | PPR (only admins change it) |
| PRV-06 | Retention policies | SL TM ZU MM MX | SL Free: 90 days visible, data over a year may be deleted (since 2024-08); paid keeps by default, adjustable [plan]; ZU per org and channel [plan] | N | `space-settings` option | DEL |
| PRV-07 | Two-factor sign-in | @all -IM -AP | TOTP, SMS (X: Premium only, unverified), security keys | P: passkeys, magic links, OIDC, recovery codes (`src/accounts/`); no TOTP | account pages | — |
| PRV-08 | Passkeys | X WA FB IG DC LI TG BS MS | Passwordless sign-in | Y: `src/accounts/passkeys.ts` | account pages | CF11 (passkeys can't sign ops) |
| PRV-09 | Sessions and devices | DC TG WA SG MX SL X IG FB | TG active sessions; WA up to 4 linked devices (disconnect after 30 days inactive); SG linked devices; MX sessions to verify | N: no list of sessions to end one by one (Round 11 not done) | account pages | CF10 |
| PRV-10 | Several devices on one account | WA SG MX TG IM DC | WA multi-device; MX cross-signing | P: a device key per device (`src/accounts/device-key.ts`); the node holds the being's key | account pages | KEY (CF9) |
| PRV-11 | Verifying keys | SG WA IM MX TG | SG safety numbers; WA security codes and key transparency; IM Contact Key Verification; MX emoji or QR verification | N | `+sealed` (P) | Beings list their keys (*has*) |
| PRV-12 | Who can see each profile field | WA TG SG FB LI IG DC | TG last seen, photo, phone, forwards, calls, groups, each with exceptions; WA last seen, photo, about, groups; SG who can find me by number; DC who may DM from a server | N | `+privacy` (P) | FIELD (AG-8) |
| PRV-13 | Audience per post | MA FB IG TU LI SC WA | MA Public, Quiet public, Followers, Private mention; FB Public, Friends, Friends except, Specific, Only me, Custom; IG close friends | N: `say` takes readers (`openTo` in `src/inputs.ts`); the composer offers none | `+audience` (P), `composer` | — (`readers` at make, *has*) |
| PRV-14 | Anonymous posting | FB TU DI | FB groups: posts, comments and reactions anonymously, or under a nickname (2025-11); admins still see who; approval optional | N | `+anonymous` (P) | ANON (AG-15) |
| PRV-15 | Hiding metadata | SG | Sealed sender; usernames instead of numbers; private contact discovery | N | — | META (AG-16) |
| PRV-16 | Encrypted backups | WA SG IM MX | WA passkey, password or 64-digit key; SG Secure Backups (text and 45 days of media free, 100 GB for US$1.99 a month, 2025) [plan]; IM Advanced Data Protection [region: withdrawn in the UK, unverified]; MX key backup | N | account pages | KEY |
| PRV-17 | Locking chats or the app | WA TG SG IM AP | WA chat lock with a secret code that can hide the folder; WA Restricted chat keeps a chat off linked devices; TG passcode; AP locked notes | N | `+lock` (P) | — (client) |
| PRV-18 | Account recovery | @all | Codes, email, trusted contacts | Y: recovery codes (`src/accounts/recovery.ts`) | account pages | KEY (a key can't be rebuilt from a code, CF9) |
| PRV-19 | Personas that can't be linked | — | Separate keys and read proofs per persona | Y: personas (Round 11); the device still fetches for all of them | `account` | META |
| PRV-20 | Ad and data-use controls | FB IG X LI DC TT YT | FB and IG ad preferences, EU subscription for no ads [region] | N | — | — |

**Ephemeral items as bundles.** Stories, snaps, disappearing messages, view-once media and BeReal are bundles of PRV-03, 04, 05, 21 and 22 with an audience (PRV-13) and, for BeReal, a gate on reading (MED-17).

| Bundle | End time (03) | View limit (04) | Screenshots (05) | Keeping (21) | Who sets it (22) |
| --- | --- | --- | --- | --- | --- |
| Instagram story | 24 h from posting (48 h with Plus) | none | not notified (unverified) | archive, highlights | the author |
| Instagram Instants (2026) | once seen, else 24 h | once | teens can't | a private archive for a year | the author |
| Snapchat snap | after viewing (unverified detail) | once, replay limited (unverified) | notified | save in chat | the sender |
| Snapchat chat | after viewing, 24 h or 7 d after viewing, or never | none | notified | save, reply or react | anyone in the chat |
| WhatsApp disappearing | 24 h, 7 d or 90 d from sending | none | allowed | keep (unverified) | anyone, or admins only in groups |
| WhatsApp view once | after the one view | once | blocked | no | the sender |
| Telegram auto-delete | 24 h, 7 d, 1 month or custom from sending | none | allowed (except restricted chats) | Saved Messages | per chat, with a default for new chats |
| Telegram secret chat | timer from reading | optional | best-effort notice | no forwarding | either person |
| Signal disappearing | timers from reading (options unverified) | view-once media | screen security on your side | no | either person, a default for new chats |
| BeReal | the day's post until the next (unverified) | none | not notified (unverified) | memories | the app's daily prompt |

**Sources.** WhatsApp: https://faq.whatsapp.com/673193694148537, https://faq.whatsapp.com/378279804439436, https://faq.whatsapp.com/715385484388016, https://faq.whatsapp.com/764072925284841, https://faq.whatsapp.com/490592613091019. Telegram: https://telegram.org/faq, https://telegram.org/blog. Snapchat: https://help.snapchat.com/hc/en-us/articles/7012334940948. Signal backups: https://support.signal.org/hc/en-us/articles/9708267671322, https://signal.org/blog/backup-improvements/. Slack retention: https://slack.com/help/articles/115002422943. iMessage RCS: https://support.apple.com/en-us/104972. XChat (secondary): https://www.kaspersky.com/blog/xchat-privacy-security-risks/55930/. Facebook anonymous posting: https://www.facebook.com/help/372188260706718.

### 2.22 Data: export, deletion, portability (DAT)

| ID | Feature | Who | Variants and options | Proto | Module | Needs |
| --- | --- | --- | --- | --- | --- | --- |
| DAT-01 | Export your data | @all -IM -SG | X archive; FB, IG Download Your Information; DC data package; SL export (admins) [plan]; TG desktop export (HTML, JSON); WA export a chat; MA archive in ActivityStreams JSON once every 7 days plus CSVs of follows, blocks, mutes, lists, domain blocks, bookmarks; BS repository as a CAR file; NO PDF, HTML, Markdown and CSV, workspace export by a link that expires in 7 days; EV ENEX; KE Takeout; OB the files themselves | P: Download your data: a zip of JSON, files and a readme of what the being made, by the reads any program uses (`src/export.ts`, Round 20); no sealed content or history | `+export` (P), adapters | — (ops are the data) |
| DAT-02 | Delete your account | @all | Grace periods (30 days at X, IG, FB, unverified); TG self-destruct after inactivity; MA delete with a redirect | N (Round 11 not done) | account pages | DEL (AG-5) |
| DAT-03 | Deactivate for a while | FB IG DC X LI | Hide everything, come back later | N | account pages | — |
| DAT-04 | Move your account | BS MA | BS move to another PDS, the DID stays; MA add an alias first, followers move, posts and media don't, a 30-day cooldown | P: a being is keys, not a node; any relay serves it; but the node holds the key (Round 12) | account pages | KEY (CF9) |
| DAT-05 | Version history | NO OB GD CO EV ON DI MA AP | NO 7, 30 or 90 days by plan [plan]; OB Sync 1 or 12 months by plan [plan]; ON page versions and recent edits by author | N: the core keeps history; nothing shows it | `+history` (P) | — (history, *has*) |
| DAT-06 | Trash and restore | NO OB EV KE AP ON | AP Recently Deleted; ON recycle bin | N | `+trash` (P) | DEL |
| DAT-07 | Offline use | NO OB LS AT AP KE EV TG | NO offline on desktop and mobile, recent and favourites downloaded on paid plans, first 50 rows of a database (2025) [plan]; AT local-first | P: the PWA caches the app shell, never the API; local-first isn't built (Round 7) | app | KEY; the core in the browser (Round 11) |
| DAT-08 | Legal holds and eDiscovery | SL TM ZU | [plan: Enterprise] | N | — | — |

**Sources.** Mastodon moving and export: https://docs.joinmastodon.org/user/moving/. Notion export, offline, history: https://www.notion.com/help/export-your-content, https://www.notion.com/help/use-pages-offline, https://www.notion.com/pricing. Obsidian Sync: https://obsidian.md/help/sync/plans. OneNote: https://support.microsoft.com/en-us/office/how-to-check-recent-changes-in-a-notebook-in-onenote-for-windows-55dc5183-9112-4c7e-a9cf-44cd66c19c77. Bluesky CAR export: unverified.

### 2.23 Notes features (NOT)

| ID | Feature | Who | Variants and options | Proto | Module | Needs |
| --- | --- | --- | --- | --- | --- | --- |
| NOT-01 | Page tree, folders, notebooks | @notes -KE -RO | NO nested pages; OB folders; AP folders and subfolders; ON notebooks, sections, pages, subpages; EV notebooks and stacks (1 notebook on Free) [plan]; LS namespaces | Y: `tree` with + Sub-page (`tree.tsx`) | `tree` | — |
| NOT-02 | Block editor | NO LS RO AT CO EV | Block types, drag handles, turn into, move | Y: one document over ordered blocks whose type is a prop (headings, lists numbered per run, to-dos, quotes, code, dividers), markdown shortcuts that aren't kept, drag handles, the block menu beside the handle with search, turn into, duplicate, Move to and delete, and an open page following a reorder and a type changed elsewhere (`document.tsx`, `block-handle.tsx`, Round 21); Move to makes the block anew in the other page | `blocks` | — |
| NOT-03 | Outliner | LS RO NO AT | Indent, outdent, collapse, zoom into a block | N | `blocks` option | — |
| NOT-04 | Wiki links | OB LS RO NO AT AP EV CO ON | OB `[[Note]]`, `[[Note#Heading]]`, `[[Note#^block]]`, `[[Note\|text]]`, links updated on rename; NO `@` or `[[`; AP links between notes | P: a `links` relation chosen from a list (`links.tsx`); `[[…]]` resolved by the vault adapter on import | `links` | — |
| NOT-05 | Backlinks and unlinked mentions | OB LS RO NO AT | OB linked and unlinked mentions | P: backlinks (`links.tsx`); no unlinked mentions | `links` | IDX for unlinked |
| NOT-06 | Graph view | OB LS RO AT | OB global and local graph, filters, groups, forces | P: a vault graph (`graph.tsx`); no local graph or filters | `graph` | — |
| NOT-07 | Tags in notes | OB LS RO AP KE EV NO AT | OB nested tags; KE labels (50 at most); EV tags (20 on Free) [plan]; AP tags with smart folders | Y: `tag` things and `tagged` relations, shown in the links panel | `links`, `+tags` (P) | — |
| NOT-08 | Block references and transclusion | LS RO OB NO AT CO | LS `((ref))` and `{{embed}}`; OB `![[Note]]`, `![[Note#^id]]`, sized images, PDF pages; NO synced blocks | N | `+block-refs` (P) | — |
| NOT-09 | Daily notes | OB LS RO AT | LS journals by default; RO daily notes by default | Y: `journal` kind, daily label (`blocks.tsx`) | `blocks`, `tree` | — |
| NOT-10 | Templates | NO OB LS RO ON EV CO AT | NO page and database templates; OB Templates core plugin; AT a template per type | P: Duplicate as new page (`blocks.tsx`, `copy`) | `+templates` (P) | `copy` (*has*) |
| NOT-11 | Typed properties on pages | NO OB LS RO AT CO | NO Text, Number, Select, Status, Multi-select, Date, Formula, Relation, Rollup, Person, File, Checkbox, URL, Email, Phone, Created and edited time and by, Button, ID, Place (500 per database); OB properties in front matter; RO `Attr::`; LS `key:: value` | P: front matter becomes string props on import (`markdown-vault.ts`); no UI | `+properties` (P) | AG-1 |
| NOT-12 | Databases | NO OB CO AT LS | NO databases with relations and rollups; OB Bases (core plugin, 2025-05; data stays in files' properties); CO tables; AT sets and collections | P: a database page as a table of columns (`table.tsx`) | `table`, `+properties` (P) | — |
| NOT-13 | Database views | NO OB CO AT | NO Table, Board, Timeline, Calendar, List, Gallery, Chart, Form (and Map, Dashboard in the API); OB Bases Table, List, Cards, Kanban, Map; CO tabbed views (2026-01); AT grid, gallery, list, kanban, calendar | P: table only | `table`, `+db-views` (P) | — |
| NOT-14 | Filters, sorts and groups in views | NO OB CO AT | NO AND/OR groups nested 3 deep, saved for everyone or personal; one group and one sub-group | N | `+db-views` (P) | IDX |
| NOT-15 | Formulas | NO OB CO | NO formulas; OB Bases formulas; CO formulas everywhere | N | `+properties` (P) | — |
| NOT-16 | Live queries | LS RO OB NO | LS simple `{{query}}` and Datalog; RO `{{query}}`; OB query blocks and Bases; NO linked views | N | `+query` (P) | IDX |
| NOT-17 | Slash menu for blocks | NO LS RO AT CO EV OB | OB Slash commands core plugin | Y: `slash-commands`: Notion's "/" menu, filtered, block types (a prop of the block, Round 21) and inserts as data (`slash-commands.tsx`) | `blocks`, `+commands` (P) | — |
| NOT-18 | Checklists and tasks | AP KE NO OB LS RO EV ON AT | LS TODO, DOING, NOW, LATER with scheduled and deadline; EV tasks with due dates and assignment; OB `task:` search | P: Jotter's to-dos are checkboxes ticked by a click or Ctrl+Enter, their state the block's `checked` (`document.tsx`, Round 21); GFM task lists elsewhere are drawn as disabled checkboxes (`markdown.ts`); no dates or states beyond done | `blocks` | — |
| NOT-19 | Tables in notes | AP ON NO OB EV | Inline tables | Y: GFM tables | `blocks` | — |
| NOT-20 | Canvas and whiteboards | OB LS ON | OB Canvas (JSON Canvas); LS whiteboards | N | `+canvas` (P) | — |
| NOT-21 | Ink and handwriting | ON AP KE | ON ink, ink to text (Copilot reads ink, 2024-09); AP sketches; KE drawing | N | `+ink` (P) | — |
| NOT-22 | Web clipper | EV NO OB ON KE | OB Web Clipper (2024) | N | adapter | EDGE |
| NOT-23 | Search in images and PDFs | EV ON AP NO | OCR | N | `note-search` | EDGE |
| NOT-24 | Audio recording and transcription | AP ON NO EV | AP record and transcribe; NO AI Meeting Notes [plan] | N | `+audio` (P), `+ai` (P) | EDGE |
| NOT-25 | Locked notes | AP AT EV | AP password or Face ID; AT end-to-end encrypted always | N | `+sealed` (P) | SEAL (*has*), KEY |
| NOT-26 | Share a page with others | NO AP KE EV ON OB CO AT GD | NO share with people or the web, guests; AP share notes and folders; KE collaborators edit text, lists, images, drawings, audio (labels, colours, pins stay private to each); AT viewer, editor, admin, owner per space, no per-object permissions | P: readers and writers at make and invites to a space; no per-page sharing | `+share` (P), `invite` | — |
| NOT-27 | Comments and suggestions | NO GD CO ON | NO comments and suggested edits; GD suggestions | N | `thread` on blocks, `+suggest` (P) | — |
| NOT-28 | Mentions and date reminders in notes | NO CO AP EV | `@person`, `@date` reminders; AP mentions in shared notes | N | `+mentions` (P), `+schedule` (P) | RUN |
| NOT-29 | Publish as a website | NO OB LS RO EV CO SU TU | NO Sites (1 domain free, 5 on Plus, custom domains extra) [plan]; OB Publish (per site) [plan] | N: pages outside the notes site aren't shown anywhere (INVENTORY "Homepages") | `+publish` (P) | — |
| NOT-30 | Sync between devices | OB LS AT NO AP EV KE RO | OB Sync (end-to-end encrypted) [plan]; AT local-first, end-to-end encrypted, through its network, a self-hosted node or local only; LS RTC alpha | P: every device syncs through relays; not end-to-end encrypted | node | SEAL, KEY |
| NOT-31 | Plain files on disk | OB LS | A vault is a folder of markdown | P: a folder imports as pages of typed blocks, and pages are written back as a folder in the data export (`markdown-vault.ts` `folderOf`, `export.ts`, Round 21); nothing keeps a folder on disk in sync | adapters | — |
| NOT-32 | Aliases | OB LS | Another name a page is found and linked by | N | `+properties` (P) | — |
| NOT-33 | Outline of a page | OB NO AP | OB outline panel; NO table of contents; AP collapsible sections | N (Round 13 open) | `+outline` (P) | — |
| NOT-34 | Tabs and split panes of notes | OB LS RO | OB tabs, splits, stacked, workspaces; RO right sidebar | P: the browser's tabs; no splits | app | — |
| NOT-35 | Page cover and icon | NO AT CO | Cover image, emoji or icon | N | `blocks` option | BLOB |
| NOT-36 | Flashcards | LS | `#card` | N | `+flashcards` (P) | — |
| NOT-37 | Colours and pins on notes | KE AP EV NO OB LS | KE colours and backgrounds; pins; NO favourites; OB bookmarks | N | `tree` options | — |
| NOT-38 | Smart folders and saved filters | AP EV OB | AP smart folders by tags, dates, checklists, mentions (any or all; can't be locked, nested or shared) | N | `+query` (P) | IDX |
| NOT-39 | Quick capture | AP KE OB NO | AP Quick Note | N | `composer` | — |
| NOT-40 | Buttons in documents | NO CO | NO buttons; CO buttons with `RunActions()` and Pack actions | N | `+automations` (P) | RULEX |
| NOT-41 | Object types | AT NO CO | AT types (page, note, task, bookmark, person…) with relations | N | `+properties` (P) | AG-1 |
| NOT-42 | Maths in notes | AP CO NO | AP Math Notes; CO and NO formulas | N | `+properties` (P) | — |

**Sources.** Notion: https://www.notion.com/help/views-filters-and-sorts, https://www.notion.com/help/database-properties, https://developers.notion.com/reference/view.md, https://www.notion.com/pricing. Obsidian: https://obsidian.md/help/links, https://obsidian.md/help/embeds, https://obsidian.md/help/plugins/search, https://obsidian.md/help/bases, https://obsidian.md/changelog/2025-05-21-desktop-v1.9.0/, https://obsidian.md/pricing. Logseq: https://github.com/logseq/logseq/. Apple Notes: https://support.apple.com/guide/notes/welcome/mac, https://support.apple.com/guide/notes/use-smart-folders-apd58edc7964/mac, https://support.apple.com/guide/notes/format-notes-apd1955d3b21/mac. Google Keep: https://support.google.com/keep/answer/6191044, https://support.google.com/keep/answer/6101196. Evernote: https://evernote.com/compare-plans. Coda: https://coda.io/product/whats-new, https://help.coda.io/hc/en-us/articles/39555746564365-Perform-multiple-actions-with-a-single-button. Anytype: https://doc.anytype.io/anytype/data/sync-and-backup, https://doc.anytype.io/anytype/collaborate/collaboration. OneNote Copilot: https://techcommunity.microsoft.com/blog/microsoft365insiderblog/onenote-copilot-now-supports-inked-notes/4226693. Roam and Logseq query syntax: community sources only, unverified.

### 2.24 Federation, hosting and administration (FED)

| ID | Feature | Who | Variants and options | Proto | Module | Needs |
| --- | --- | --- | --- | --- | --- | --- |
| FED-01 | Federation by an open protocol | MA LE MX BS TH MM | ActivityPub (MA, LE, TH opt-in); AT Protocol (BS); Matrix (MX, RC native) | P: its own protocol over relays (`src/protocol.ts`); no outside protocol | node, adapters | — |
| FED-02 | Choose or run your server | MA LE MX BS ZU MM DI | Self-hosting; BS PDS | Y: `relay` and `demo` commands, NixOS module, OCI image, launcher (Rounds 7, 10) | node | — |
| FED-03 | Sign-up modes | MA DI LE MX ZU MM SL | Open, approval, invite only, closed | Y: node settings for sign-ups and who may invite | node settings | — |
| FED-04 | Single sign-on and provisioning | SL TM ZU MM NO DI | SAML, SCIM [plan: Business or Enterprise] | P: OIDC sign-in with providers; no SAML or SCIM | node settings | — |
| FED-05 | Node email | MA DI LE MX ZU MM | SMTP settings with a test | Y: node settings → email (`src/accounts/smtp.ts`) | node settings | — |
| FED-06 | Rate limits | @all | Per action and per account | P: only account API POSTs are limited (Round 11) | node | — |
| FED-07 | Custom domains | MA DI BS NO SU | BS handle domains; NO Sites custom domains [plan] | P: sites at made-up domains, a Caddyfile in `deploy/` | node | NAME |

**Sources.** Rocket.Chat federation: https://docs.rocket.chat/docs/federation-architecture-and-capabilities. Mattermost v11: https://docs.mattermost.com/product-overview/mattermost-v11-changelog.html. The prototype: README and Rounds 7, 10, 11, 16.

## 3. Architecture gaps

Every feature above maps to a general module, a module option or a core capability. Where the current architecture can't express one without a special case, it's listed here with what would have to change. These are gaps to decide on, not designs: which way each goes is the user's call (and, for the core, the core's). Each says which features it blocks.

| Gap | What can't be expressed today | What would have to change (options, not decisions) | Blocks |
| --- | --- | --- | --- |
| AG-1 Closed kinds | `src/kinds.ts` decodes every kind in one union (`Typed`) and one set of place kinds (`PLACES`). A poll, file, event, listing, typed property or object type is a new case in that file, so adding a feature changes an existing file, against interact's rule "a feature is a new module; no existing module changes" (`design.md` line 7). | (a) each module declares and decodes the kinds it draws, as modules already declare their options; (b) kinds and their decoders as data in the core (the core has rules as data, findings Round 7, and a kinds index, CF g15). **Round 20:** half-answered as (a): `poll` decodes a part of a message, and `events` and `highlights` their own kinds, from a thing's props in their own modules, with no case in `src/kinds.ts`; `notice` and `place.thread` were still added there. Reading raw props in modules is the cost; kinds as data stays open. **Round 21, the user:** modules decode their own kinds (the open set), moving to the core's typed schemas when those land. Done: notices, provenance, emoji, labels, followers and a thread's archive left `src/kinds.ts` for the modules that draw them, and any `place.*` kind is a place. | CMP-19, CMP-27, EVT-01, SHP-01, NOT-11, NOT-41 |
| AG-2 Rights per prop | Anyone who may write a space may set every prop, its `composition` and `style` included (Round 6 finding; Round 13 blocked items 1-4). | PPR in the core: a role that covers some props, or props grouped into child scopes with their own writers. | Discord's Manage Server versus Manage Roles versus Manage Expressions, every "who may change the look", pinning and moderating without full write (30 features name PPR) |
| AG-3 Overwrites and hierarchy | The core has grants to principals (`role@scope`), and a deny that bans from every role. It has no deny of one verb for one role in one child scope, no inheritance of overwrites from a parent with "sync", no implicit verb dependencies, and no order over roles. Discord's model (section 2.13) can't be written without these. | OVR and HIER in the core: overwrites as allow and deny sets per principal per scope, inherited and resolved in a fixed order, verbs implying others, and positions on roles that govern only who may grant, revoke and act on whom. Or the same as rules as data, once rules can refuse (RULEX). | PRM-02, PRM-03, PRM-07 to PRM-10, THR-12, INT-04, INT-15, RXN-16 |
| AG-4 Moving items | Items are born in their container and listings never remove (findings Round 23 point 5). A move could be `contains` from the new container plus `hides` in the old (`src/views.ts` reads both), but whether readers of the new container may then read the item through `read@related:contains` without the author agreeing isn't verified in the core. | Verify in the core; if not, a `move` verb the container's moderators hold, judged by the core. | THR-18 (Zulip topic moves, Discourse split and merge) |
| AG-5 Deletion and erasure | Signed ops are replicated; nothing removes an item from a listing except `hides`, and nothing erases one. Deleting for everyone, disappearing messages, account deletion and retention policies all need it. | (a) tombstones: a removal op that listings honour, keeping the signed history; (b) crypto-shredding: sealed content whose epoch keys are destroyed, so ciphertext stays and can't be read (the core already seals; key deletion isn't built); (c) relays dropping ops on request, which can't bind replicas they don't run. Which one is a privacy decision for the user. **Round 18, relayed by the coordinator:** this goes to the core, GDPR erasure and COPPA deletion alongside signed history; the prototype builds nothing for it beyond what the core exposes. | CMP-08, PRV-03, PRV-06, DAT-02, DAT-06, COM-27 |
| AG-6 Nothing acts on its own | The core runs nothing by itself (findings Round 9). Scheduled sends, reminders, expiry, auto-archive, digests, bots, feed generators, automod actions, crossposting to followers and badges by activity all need something that acts at a time or on an event. | A runner: a being whose key a program holds (on the node, on a device, or both), acting through `via` so history shows it. Where runners live and who may run one for a space are undecided. Expiry that only changes what readers see can instead be a rule over time (rules see `at`). **Round 18, relayed by the coordinator:** there is no runner as a concept. A bot is a being whose key a program holds, wherever it runs, with the same identity, roles, invites, permissions and moderation as anyone; a scheduled send is a being's own key or a delegated key acting later; expiry needs no actor, readers and replicas enforce it, and waits on the core honouring `until` at create (CF12); a feed generator is a being publishing lists by inclusion (AG-22). Narrower delegated grants are a queued core item (CF10). **Round 20:** built as relayed: the announcement program (`src/programs/announcer.ts`) is a being whose key a program holds, acting over the HTTP API with a token; it holds no key of its own in the world (CF9, CF10). | 40 features name RUN |
| AG-7 Real-time media | No media plane in the core or the prototype. Signals carry presence, not audio or video. | A media design (WebRTC with a selective forwarding unit per call, signalling over signals) and keys for it (DAVE uses MLS; the core's membership trees are TreeKEM-like, findings Round 12). | 21 features: every call, voice channel, stage, screen share, live stream |
| AG-8 Per-field visibility | A being's props are one scope with one set of readers; "visibility per field within one scope still isn't possible" (findings Round 9). | Split the being into scopes per audience (the core's own answer: a private state is a scope of its own, related from the being), which changes where identity props live (and so `src/kinds.ts` `being`). | IDN-08, IDN-22, PRV-12 |
| AG-9 Counts and views | A device holding 200 of 100,000 likes shows 200 (CF3). Views aren't ops, so nothing counts them. | CF3's checkpointed tally or verifiable count; for views, an aggregate a reader trusts (a counter attested by the relay, in the trusting mode of findings Round 11). | 27 features name CNT, 21 name VIEW |
| AG-10 Entitlements | Plan- and boost-gated options (Nitro upload sizes, boost-level emoji slots, Premium post length) have nowhere to come from: module options are fixed per composition. | An entitlement a being or space holds (a grant from a principal that sells it), read by the wiring that gives modules their options. Payments stay outside. | COM-24, CRE-08, and every [plan] variant |
| AG-11 Third-party code | Modules are compiled into the app (`public/space/modules.tsx`); kinds with rules as data run anywhere but can only set props and can't draw themselves (findings Round 7). Apps, activities, mini apps and plugins need someone else's UI and logic. | A sandbox and a contract: an iframe or a WebAssembly component per app with a message API over the same `…Needs` shapes modules declare. Round 6 rejected iframes for spaces for cost reasons; an app is a smaller unit. | INT-09, INT-10, RT-09, `+apps` |
| AG-12 Feed sources and cross-module wiring | `feed`'s `source` is a closed choice (`items`, `followed`, `held`), and a module that should change another (a new sort, a tag filter, a list as a source) is a change to that one's wiring line (Round 8 option 1). Lists, custom feeds, multireddits, tag pages and local timelines are all new sources. | A source as an abstraction `feed` owns and is handed (Round 8's own pattern for `order`), so a list, a tag, a generator or a search is a value of it, not a new case. Round 8 option 1 is still open. **Round 21:** built: `feed` is handed a source as a value (a read and what to ask it), and its `source` option is an open name the app resolves: `items`, `followed` (from `following`), `held`, or `list` (from `lists`), so a new source is a part that brings one, not a change to `feed`. | GRA-09, GRA-13, GRA-14, FEE-03, FEE-12, DSC-09 |
| AG-13 Unique names | Nothing checks a handle is unique; addresses carry 43-character keys (CF16). Handles, `r/name`, vanity URLs and `@user:server` need a namespace someone keeps. | (a) a name is unique per relay or node (as MA, MX), with the node as authority; (b) domain names (as BS); (c) short ids at creation (CF16). | IDN-01, IDN-23, COM-23, FED-07 |
| AG-14 Bans across scopes | A ban acts in one scope (findings "Still open"); blocking someone everywhere, or a server ban reaching its channels' items, needs it to reach others. | XBAN in the core: a ban on a group principal that scopes trusting the group honour, including concurrent ops (as cancel does within one scope). | GRA-17, GRA-28, MOD-03, MOD-10, MOD-24 |
| AG-15 Anonymity | `via` shows "carol (via bob)" (findings Round 9), so a group posting for an anonymous member reveals them to every reader. | A delegate whose identity only the group's admins can open (sealed to them), with the op signed by the group. | PRV-14, CMP-28 |
| AG-16 Metadata | A sealed scope shows who acts, which verbs, when, and sizes to whoever serves it (findings Round 6). Signal's sealed sender has no counterpart. | Out of the core's current model; the options in findings ("Personas on one device": separate replicas, onion routing, MLS virtual clients) apply. | PRV-15, PRV-19 |
| AG-17 Rules over content | Rules as data can only set props (findings Round 7); a rule that refuses a message by its words, or a link count, before it's accepted isn't expressible. Automod in a decentralised core is either a relay's choice or a moderator's runner hiding after the fact. | (a) RULEX: rules that refuse an op on its content, run by every replica; (b) a runner that hides (AG-6) with `hides`; (c) relays refusing to serve. Discord's "block" action needs (a). | MOD-15, MOD-20, MOD-21, MOD-27, MSG-20, COM-12 |
| AG-18 Notifications | Notifications are a derived index of what relates to a being (replies, marks, mentions, follows), plus delivery. The core's reverse relations (CF2; `relatedTo` on the `gaps` branch) give the first; nothing gives delivery, and sealed content can't be summarised by a node that can't read it. | An index per being of incoming relations, and a push edge (Web Push, UnifiedPush) that carries only "something happened" for sealed scopes. | NTF-01 to NTF-12. **Round 19:** a stand-in is built (`src/notifications.ts`, read from the search stand-in and the being's own settings); the index per being and the push edge are still the core's and a node's to build |
| AG-19 Taking back a public reader | Following a public container needs no grant, so "remove follower" or "block from seeing my posts" has nothing to revoke. | A deny of `read` for one being on a container readable by `*` (OVR again), knowing it can't stop a copy held elsewhere. | GRA-04, GRA-18 |
| AG-20 Identity per being or per site | Round 13 left open whether identity is per being or per site. Per-server nicknames, per-community flair and per-workspace profiles need the answer. | (a) per being, with a per-space profile scope related from the membership; (b) per site, a profile record per app. **Round 18, relayed by the coordinator as settled:** both, not one or the other. A being carries its profile; any space can carry a per-member overlay of profile fields (built: `space-profile`, kind `overlay`); a person can hold many beings, linking them optional. Per-site identity is an overlay at the site's spaces. **Round 19, the user:** that was wrong: profiles are things of their own, related to beings many-to-many (a being presents several; one profile is presented by several beings: teams, brands, shared personas), and the per-space overlay is one case of that relation. Built: kind `profile`, a being presents one when it relates to it by `presents` and the profile names it by `presenter` (DECISIONS Round 19, CORE-FINDINGS 21). | IDN-03, COM-14 |
| AG-21 Symmetric relations | Friendship and connections are mutual; a relation is one-way, from the scope that holds it. | Two relations, each in its owner's scope, both required; or one scope both write. Which is the user's choice; it decides what "unfriend" revokes. **Round 21:** built provisionally as two relations, each in its maker's follows place, both needed (`following` with `rel: friends`); one alone is a request. Unfriending takes back only one's own half and ignores the other's, which stays theirs to take back. | GRA-05, GRA-06, IDN-15 |
| AG-22 Including someone else's item | Crossposting, announcement publishing, quote detaching and forwarding all put an item from one container into another. `copy` makes a new item (losing the author's identity as author); a `contains` relation from the target may or may not extend read to the target's readers (AG-4's open question). Discord does it by a webhook re-posting under the source's name. | Decide between: (a) a reference the target lists and readers fetch from the source (so the source's readers decide); (b) a copy signed by a runner with a link to the original; (c) the author consenting per target. Quote detaching needs the quoting item to honour a list the quoted author keeps. **Round 18, relayed by the coordinator as settled:** a container includes a reference to any item, its own or anyone else's, the item's own readers still deciding who sees it; born-in membership stays as it is, and inclusion is beside it. Built as floor: an inclusion is an item born in the container whose only content is an `includes` reference, drawn as the included item with who included it (`inclusion` in `public/things.ts`, `included-by`). Reposts are inclusions; crossposts, announcement follows, quotes, playlists, boards and feeds are bundles over it still to build. **Round 19, the user:** inclusion also comes by copy with provenance, and neither is a mode: a reference is an item whose content is a relation to another; a copy is a new item with copied values and a provenance relation; each part has its own visibility, and presets bundle parts. Built as `share-to` (`copy`, `relate`, `provenance` readers, `title`) and `provenance`: Roomful's Forward and Threadhouse's Crosspost; an announcement follow needs a program holding a being to make the copies. **Round 20:** Discord's announcement follow is built from the same parts (copy, provenance) by a program's being; Forward copies attachments by their bytes, since a blob can't be attached by reference (CORE-FINDINGS 25). | GRA-11, MSG-19, CMP-14, CMP-17, CMP-18 |

**Expressible without a gap**, checked against the same rules:

- **Discord channel types** are compositions. A space may carry its own `composition` prop (Round 6), so a forum channel inside a server is drawn by its own tree; no per-type code is needed in the renderer.
- **Items of different kinds in one feed** (a poll post beside an image post) need no per-kind item tree: an item part draws nothing when its item has nothing for it (`media.tsx` returns null without an image).
- **Private channels, broadcast channels, guests, members-only content** are `readers` and `writers` at make (`src/actions.ts` `make`), and sealing for real protection (*has*).
- **Unread positions, saved items, drafts, notification settings, muted words** are private state, a scope per being (findings Round 9: "a mood visible only to carol is a scope of its own").
- **Collectives, organisations, bots acting for a group** are beings with delegates (findings Round 9).

## 4. Platform × area matrix

Each cell is `Y+P/n`: of the n features that platform has in that area, how many the prototype has fully (Y) and partly (P). A blank cell means the platform has none in that area. Per-feature detail is the Who column of section 2; this is the compact view.

| Platform | IDN | GRA | CMP | MED | RXN | THR | MSG | RT | DSC | FEE | NTF | MOD | PRM | COM | EVT | SHP | CRE | INT | ACC | SET | PRV | DAT | NOT | FED |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| DC | 7+6/19 | 3+4/10 | 7+3/18 | 8+0/8 | 4+1/7 | 4+2/10 | 7+7/20 | 1+1/12 | 1+2/5 | 2+1/4 | 4+0/6 | 3+5/20 | 0+8/17 | 5+9/23 | 0+3/5 | 0+0/1 | 0+0/5 | 2+5/13 | 4+1/11 | 3+0/6 | 2+2/7 | 0+1/3 |  | 0+1/1 |
| SL | 6+3/10 | 1+1/3 | 6+2/14 | 6+0/7 | 5+1/6 | 2+2/5 | 7+7/22 | 1+2/9 | 1+2/4 | 2+0/2 | 4+0/9 | 3+4/10 | 0+7/12 | 3+3/11 |  |  | 0+0/1 | 1+4/10 | 4+1/9 | 3+0/5 | 1+1/4 | 0+1/3 |  | 1+2/3 |
| TM | 4+1/6 | 1+1/2 | 5+1/10 | 4+0/4 | 3+1/4 | 0+1/2 | 5+3/11 | 1+2/8 | 1+2/3 | 1+0/1 | 3+0/6 | 3+2/7 | 0+3/6 | 1+0/3 | 0+2/3 |  |  | 1+3/9 | 1+0/3 | 1+0/2 | 1+1/3 | 0+1/3 |  | 0+2/2 |
| ZU | 4+2/7 | 1+1/2 | 6+3/16 | 3+0/3 | 5+0/5 | 0+1/4 | 6+5/16 | 1+1/5 | 1+2/3 | 2+0/2 | 4+0/7 | 2+4/9 | 1+6/12 | 3+2/7 |  |  |  | 2+5/9 | 3+0/4 | 2+0/4 | 1+1/3 | 0+1/3 |  | 3+2/5 |
| MX | 4+3/8 | 1+1/3 | 6+3/12 | 4+0/4 | 3+1/4 | 0+2/2 | 6+3/12 | 1+1/6 | 1+2/4 | 1+0/1 | 4+0/6 | 3+4/12 | 1+5/11 | 3+4/10 |  |  |  | 2+4/7 | 2+0/3 | 2+0/2 | 1+2/9 | 0+1/2 |  | 3+2/5 |
| TG | 4+4/10 | 1+4/9 | 7+3/20 | 7+1/14 | 5+1/9 | 1+1/4 | 6+7/23 | 1+1/9 | 1+2/4 | 1+0/2 | 4+0/5 | 2+5/15 | 0+5/10 | 4+3/13 |  | 0+0/5 | 0+0/5 | 3+4/10 | 3+0/5 | 3+0/6 | 2+2/14 | 0+2/3 |  | 0+1/1 |
| WA | 2+2/5 | 1+3/7 | 5+2/10 | 6+1/11 | 2+1/3 | 0+1/1 | 4+5/15 | 1+1/7 | 1+2/4 | 1+0/1 | 3+0/4 | 2+2/7 | 0+2/4 | 3+1/5 | 0+2/2 | 0+0/4 |  | 1+0/2 | 1+0/2 | 1+0/2 | 2+2/16 | 0+1/2 |  | 0+1/1 |
| SG | 2+1/3 | 1+2/5 | 5+2/9 | 5+1/7 | 1+1/2 | 0+1/1 | 4+3/12 | 1+0/5 | 1+2/3 | 1+0/1 | 2+0/3 | 2+2/5 | 0+1/2 | 0+0/1 |  |  |  |  | 1+0/2 | 1+0/1 | 1+2/15 | 0+0/1 |  | 0+1/1 |
| MS | 3+1/4 | 1+1/2 | 5+2/10 | 5+1/7 | 1+1/2 | 0+1/1 | 4+3/11 | 1+1/4 | 1+2/3 | 1+0/1 | 2+0/3 | 2+2/7 |  | 0+0/1 |  | 0+0/1 |  | 1+0/2 | 1+0/2 | 1+0/2 | 2+1/7 | 0+1/2 |  | 0+1/1 |
| IM | 2+0/2 | 0+1/2 | 5+1/11 | 6+0/9 | 2+0/2 | 0+1/1 | 4+3/11 | 1+0/5 | 1+2/3 | 1+0/1 | 2+0/3 | 2+1/3 |  | 0+0/1 |  | 0+0/1 |  | 1+0/1 | 1+0/3 | 1+0/2 | 1+1/7 | 0+0/1 |  | 0+1/1 |
| MM | 3+1/4 | 1+1/3 | 5+1/8 | 3+0/3 | 1+0/1 | 0+2/2 | 5+3/9 | 1+0/2 | 1+2/3 | 1+0/1 | 2+0/3 | 2+3/7 | 1+2/3 | 1+0/2 |  |  |  | 2+5/9 | 1+0/2 | 1+0/1 | 1+1/3 | 0+1/2 |  | 3+3/6 |
| X | 6+5/16 | 4+6/12 | 7+3/22 | 7+0/9 | 2+1/6 | 2+2/5 | 2+0/3 | 1+0/3 | 2+4/9 | 3+0/10 | 3+1/5 | 0+3/10 |  |  |  | 0+0/2 | 0+0/6 | 2+1/5 | 3+1/9 | 3+0/5 | 2+1/7 | 0+1/3 |  | 0+1/1 |
| BS | 6+4/14 | 3+6/13 | 5+1/15 | 7+0/8 | 3+0/3 | 2+1/4 | 1+0/2 | 1+0/1 | 2+3/7 | 2+0/11 | 3+0/4 | 0+2/9 |  |  |  |  |  | 2+5/8 | 1+0/5 | 1+0/2 | 2+1/3 | 0+2/3 |  | 1+3/4 |
| MA | 6+5/14 | 4+7/16 | 8+3/20 | 5+0/5 | 3+0/3 | 2+1/3 | 1+0/1 | 1+0/1 | 2+3/8 | 3+0/8 | 3+0/5 | 1+6/16 | 1+2/3 | 1+0/1 |  |  | 0+0/1 | 2+5/8 | 3+0/6 | 3+0/4 | 1+1/3 | 0+2/4 |  | 3+3/6 |
| TH | 4+2/8 | 3+5/10 | 6+2/12 | 4+0/4 | 2+0/4 | 2+1/3 | 1+0/1 | 1+0/1 | 1+4/7 | 2+0/5 | 1+0/2 | 0+2/4 |  |  |  |  |  | 1+1/2 | 1+0/3 | 1+0/1 | 1+1/2 | 0+1/2 |  | 0+2/2 |
| RD | 5+2/9 | 2+3/6 | 6+3/14 | 6+0/6 | 2+1/4 | 3+1/6 | 2+1/3 | 1+0/1 | 2+4/10 | 3+3/12 | 3+1/6 | 3+6/23 | 0+3/5 | 3+6/15 |  | 0+0/1 | 0+0/1 | 2+2/6 | 1+0/4 | 2+0/2 | 1+1/2 | 0+1/2 |  | 0+1/1 |
| DI | 3+1/5 | 1+1/2 | 5+2/10 | 3+0/3 | 2+1/3 | 3+1/7 | 0+1/3 | 1+0/1 | 1+2/4 | 2+3/7 | 2+0/5 | 3+5/17 | 1+1/3 | 4+4/11 | 0+2/3 |  |  | 1+2/4 | 1+0/2 | 2+0/2 | 1+1/3 | 0+1/3 |  | 3+3/6 |
| LE | 3+2/5 | 2+2/6 | 4+0/5 | 2+0/2 | 1+1/2 | 3+1/5 | 0+1/1 | 1+0/1 | 1+2/4 | 2+3/8 | 1+0/2 | 3+4/13 | 1+1/2 | 1+2/4 |  |  |  | 2+0/2 | 1+0/2 | 1+0/1 | 1+1/2 | 0+1/2 |  | 3+2/5 |
| HN | 2+1/3 |  | 3+1/5 |  | 2+0/2 | 3+1/4 |  | 1+0/1 | 1+2/3 | 1+1/4 | 1+0/2 | 2+2/8 |  | 0+0/1 |  |  |  | 1+0/1 | 1+0/2 | 1+0/1 | 1+1/2 | 0+1/2 |  | 0+1/1 |
| TU | 5+3/9 | 2+4/7 | 7+3/16 | 4+0/4 | 1+0/1 | 2+0/2 |  | 1+0/1 | 1+2/4 | 2+0/5 | 1+0/2 | 2+2/7 |  | 2+0/3 |  | 0+0/1 |  | 1+0/1 | 1+0/3 | 3+0/3 | 1+1/4 | 0+1/2 | 0+0/1 | 0+1/1 |
| IG | 5+5/14 | 4+7/16 | 4+2/17 | 7+1/16 | 3+1/9 | 2+1/5 | 3+1/6 | 1+1/5 | 2+3/10 | 2+0/7 | 2+1/5 | 0+3/11 |  |  | 0+0/1 | 0+0/3 | 0+0/6 | 1+0/3 | 2+0/6 | 1+0/2 | 2+1/12 | 0+1/3 |  | 0+1/1 |
| TT | 5+2/10 | 4+4/10 | 4+1/10 | 4+0/8 | 2+0/6 | 1+0/1 | 1+0/1 | 1+0/3 | 2+4/11 | 1+0/5 | 1+0/2 | 0+2/6 |  |  | 0+0/1 | 0+0/2 | 0+0/4 | 1+0/2 | 1+0/3 | 1+0/2 | 1+1/3 | 0+1/2 |  | 0+1/1 |
| YT | 6+3/12 | 3+5/8 | 4+3/10 | 3+0/5 | 3+1/8 | 2+1/5 | 0+0/1 | 1+0/3 | 2+4/8 | 2+1/9 | 1+1/4 | 1+2/14 | 0+1/1 | 0+1/3 |  | 0+0/2 | 0+0/9 | 1+0/2 | 1+0/3 | 1+0/3 | 1+1/3 | 0+1/2 |  | 0+1/1 |
| PI | 3+2/5 | 2+1/3 | 2+0/4 | 5+0/5 | 2+0/3 | 1+0/1 | 1+0/1 | 1+0/1 | 1+3/6 | 1+0/3 | 1+0/2 | 0+2/4 |  |  |  | 0+0/2 | 0+0/1 | 1+0/2 | 1+0/2 | 1+0/1 | 1+1/2 | 0+1/2 |  | 0+1/1 |
| SC | 3+1/5 | 5+2/11 | 1+0/3 | 2+1/10 | 1+0/1 | 1+0/1 | 3+0/4 | 1+1/3 | 1+3/5 | 1+0/3 | 1+0/2 | 0+2/5 |  |  |  | 0+0/2 | 0+0/3 | 1+0/2 | 1+0/2 | 1+0/1 | 1+1/9 | 0+1/2 |  | 0+1/1 |
| BR | 3+1/4 | 2+1/3 | 1+0/2 | 0+0/2 |  | 1+0/1 |  | 1+0/1 | 1+2/3 | 1+0/1 | 0+0/1 | 0+2/4 |  |  |  |  |  |  | 1+0/2 | 1+0/1 | 1+1/3 | 0+1/2 |  | 0+1/1 |
| TW | 4+2/8 | 2+1/3 | 3+1/5 | 2+0/2 | 1+0/1 | 1+0/1 | 1+0/2 | 1+1/4 | 1+2/3 | 1+0/1 | 1+1/3 | 2+4/13 | 0+2/2 | 1+1/2 |  |  | 0+0/5 | 1+1/2 | 1+0/2 | 1+0/1 | 1+1/2 | 0+1/2 |  | 0+1/1 |
| FB | 5+5/13 | 5+7/14 | 7+3/17 | 7+1/12 | 4+0/7 | 2+1/6 | 3+1/5 | 1+1/6 | 2+3/6 | 2+0/5 | 2+0/4 | 2+5/15 | 0+3/5 | 3+3/11 | 0+3/6 | 0+0/3 | 0+0/3 | 2+0/4 | 1+0/3 | 1+0/1 | 2+1/9 | 0+1/3 |  | 0+1/1 |
| LI | 6+5/16 | 4+5/14 | 8+4/16 | 6+1/7 | 4+0/6 | 1+0/1 | 2+0/3 | 1+1/6 | 2+4/6 | 2+0/4 | 2+0/4 | 2+2/7 | 0+1/1 | 1+2/5 | 0+2/4 | 0+0/1 | 0+0/3 | 1+0/3 | 1+0/4 | 1+0/1 | 2+1/6 | 0+1/3 |  | 0+1/1 |
| NO | 3+1/4 |  | 3+1/7 | 5+0/5 |  |  |  | 1+1/2 | 0+2/3 | 1+0/1 | 0+0/2 | 1+0/1 | 0+2/3 | 1+1/3 | 0+0/1 |  | 0+0/1 | 1+3/7 | 3+0/4 | 2+0/2 | 1+1/2 | 0+2/5 | 5+9/32 | 0+3/3 |
| OB | 2+1/3 |  | 3+1/7 | 4+0/4 |  |  |  | 1+1/2 | 0+2/3 | 1+0/1 | 0+0/1 |  |  |  |  |  | 0+0/1 | 1+2/4 | 3+0/4 | 4+0/4 | 1+1/2 | 0+2/5 | 5+12/29 | 0+1/1 |
| LS | 2+1/3 |  | 3+1/7 | 4+0/4 |  |  |  | 1+1/2 | 0+2/2 | 1+0/1 | 0+0/1 |  |  |  |  |  |  | 1+1/2 | 3+0/4 | 2+0/2 | 1+1/2 | 0+2/3 | 5+10/23 | 0+1/1 |
| RO | 2+1/3 |  | 3+1/7 | 4+0/4 |  |  |  | 1+0/1 | 0+2/2 | 1+0/1 | 0+0/1 |  |  |  |  |  |  | 1+1/2 | 3+0/4 | 1+0/1 | 1+1/2 | 0+1/2 | 4+8/16 | 0+1/1 |
| AP | 2+0/2 |  | 2+1/4 | 3+0/3 |  |  |  | 1+0/1 | 0+2/2 | 1+0/1 | 0+0/2 |  |  |  |  |  |  | 0+0/1 | 1+0/2 | 1+0/1 | 1+0/2 | 0+2/5 | 3+4/17 | 0+1/1 |
| ON | 2+0/2 |  | 3+1/6 | 3+0/3 |  |  |  | 1+0/1 | 0+2/2 | 1+0/1 | 0+0/1 |  |  |  |  |  |  | 1+0/2 | 1+0/2 | 1+0/1 | 1+1/2 | 0+1/4 | 2+4/12 | 0+1/1 |
| KE | 2+0/2 |  | 2+1/4 | 3+0/3 |  |  |  | 1+0/1 | 0+2/2 | 1+0/1 | 0+0/2 |  |  |  |  |  |  | 0+0/1 | 1+0/2 | 1+0/1 | 1+1/2 | 0+2/4 | 1+3/8 | 0+1/1 |
| EV | 2+1/3 |  | 3+1/6 | 3+0/3 |  |  |  | 1+0/1 | 0+2/3 | 1+0/1 | 0+0/2 |  |  |  |  |  | 0+0/1 | 1+0/2 | 1+0/2 | 1+0/1 | 1+1/2 | 0+2/5 | 5+5/18 | 0+1/1 |
| CO | 2+1/3 |  | 3+1/6 | 4+0/4 |  |  |  | 1+1/2 | 0+2/2 | 1+0/1 | 0+0/1 |  | 0+1/2 | 1+0/1 | 0+0/1 |  |  | 1+1/4 | 2+0/3 | 1+0/1 | 1+1/2 | 0+1/3 | 3+6/19 | 0+1/1 |
| AT | 2+1/3 |  | 3+1/7 | 3+0/3 |  |  |  | 1+1/2 | 0+2/2 | 1+0/1 | 0+0/1 |  | 0+1/1 |  |  |  |  | 1+0/1 | 3+0/4 | 1+0/1 | 1+1/2 | 0+2/3 | 5+10/21 | 0+1/1 |
| WC | 2+1/3 | 1+0/1 | 2+0/4 | 3+0/3 |  | 0+1/1 | 3+0/3 | 1+1/3 | 0+2/2 | 1+0/1 | 0+0/1 |  |  |  |  | 0+0/1 |  | 2+2/4 | 1+0/2 | 1+0/1 | 1+1/2 | 0+1/2 |  | 0+1/1 |
| LN | 2+1/3 | 1+0/1 | 2+0/4 | 3+0/4 | 1+0/1 | 0+1/1 | 3+0/3 | 1+1/3 | 0+2/2 | 1+0/1 | 0+0/1 |  |  |  |  | 0+0/1 |  | 1+2/3 | 1+0/2 | 1+0/1 | 1+1/2 | 0+1/2 |  | 0+1/1 |
| SU | 2+2/5 | 1+1/2 | 3+2/7 | 1+0/1 | 1+0/1 |  |  | 1+0/1 | 0+2/2 | 2+0/3 | 0+0/2 |  |  |  |  |  | 0+0/4 | 1+0/1 | 1+0/2 | 1+0/1 | 1+1/2 | 0+1/2 | 0+0/1 | 0+2/2 |
| PT | 2+1/3 |  | 2+0/3 | 1+0/1 |  |  |  | 1+0/1 | 0+2/2 | 1+0/1 | 0+0/1 |  |  |  |  |  | 0+0/2 | 1+0/1 | 1+0/2 | 1+0/1 | 1+1/2 | 0+1/2 |  | 0+1/1 |
| SE | 2+1/4 |  | 3+0/5 | 1+0/1 | 1+0/1 | 0+0/1 |  | 1+0/1 | 0+2/2 | 1+0/1 | 0+0/1 | 0+0/1 |  | 0+1/1 |  |  |  | 1+0/1 | 1+0/2 | 1+0/1 | 1+1/2 | 0+1/2 |  | 0+1/1 |
| ND | 2+1/3 |  | 2+0/3 | 1+0/1 |  |  |  | 1+0/1 | 0+2/3 | 1+0/1 | 0+0/1 |  |  | 0+0/1 | 0+1/1 | 0+0/1 |  | 1+0/1 | 1+0/2 | 1+0/1 | 1+1/2 | 0+1/2 |  | 0+1/1 |
| GD | 2+1/3 |  | 2+0/3 | 1+0/1 |  |  |  | 1+1/2 | 0+2/2 | 1+0/1 | 0+0/2 |  |  |  |  |  |  | 1+0/1 | 1+0/2 | 1+0/1 | 1+1/2 | 0+1/3 | 0+1/2 | 0+1/1 |

Area codes: IDN Identity and profiles, GRA Social graph and following, CMP Posting and composing, MED Content types and media, RXN Reactions and engagement, THR Threads and replies, MSG Messaging, RT Real-time: presence, voice, video, live, DSC Discovery and search, FEE Feeds and ranking, NTF Notifications, MOD Moderation and safety, PRM Roles and permissions, COM Communities and servers, EVT Events, SHP Commerce, CRE Creator tools and monetisation, INT Integrations: bots, webhooks, APIs, apps, ACC Accessibility, SET Settings and personalisation, PRV Privacy and security, DAT Data: export, deletion, portability, NOT Notes features, FED Federation, hosting and administration.


## 5. Counts

Generated from the tables in section 2 (each row is one feature; rows whose Who is `—` are left out). **446 features**: the prototype has **103 fully (23%)**, **105 partly (24%)** and **238 not at all (53%)**. Counting a partial as half, it covers **35%**. Prototype-only rows (Who `—`): 4.

"90% missing" is about right, depending on how partials count: 77% of features aren't fully there, 53% aren't there at all, and with partials as half, 65% is missing. Every percentage is a share of rows, and rows aren't equal in size: one N row (voice and video calls) is more work than twenty Y rows.

### By area

| Area | Features | Y | P | N | Covered (P as half) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Identity and profiles (IDN) | 23 | 8 | 8 | 7 | 52% |
| Social graph and following (GRA) | 28 | 6 | 9 | 13 | 38% |
| Posting and composing (CMP) | 36 | 11 | 5 | 20 | 38% |
| Content types and media (MED) | 22 | 11 | 1 | 10 | 52% |
| Reactions and engagement (RXN) | 16 | 8 | 1 | 7 | 53% |
| Threads and replies (THR) | 20 | 7 | 5 | 8 | 48% |
| Messaging (MSG) | 27 | 7 | 8 | 12 | 41% |
| Real-time: presence, voice, video, live (RT) | 15 | 1 | 2 | 12 | 13% |
| Discovery and search (DSC) | 14 | 2 | 4 | 8 | 29% |
| Feeds and ranking (FEE) | 17 | 3 | 3 | 11 | 26% |
| Notifications (NTF) | 12 | 6 | 1 | 5 | 54% |
| Moderation and safety (MOD) | 29 | 3 | 6 | 20 | 21% |
| Roles and permissions (PRM) | 18 | 1 | 8 | 9 | 28% |
| Communities and servers (COM) | 29 | 6 | 11 | 12 | 40% |
| Events (EVT) | 6 | 0 | 3 | 3 | 25% |
| Commerce (SHP) | 6 | 0 | 0 | 6 | 0% |
| Creator tools and monetisation (CRE) | 11 | 0 | 0 | 11 | 0% |
| Integrations: bots, webhooks, APIs, apps (INT) | 18 | 3 | 8 | 7 | 39% |
| Accessibility (ACC) | 11 | 4 | 1 | 6 | 41% |
| Settings and personalisation (SET) | 10 | 5 | 0 | 5 | 50% |
| Privacy and security (PRV) | 21 | 2 | 2 | 17 | 14% |
| Data: export, deletion, portability (DAT) | 8 | 0 | 3 | 5 | 19% |
| Notes features (NOT) | 42 | 6 | 12 | 24 | 29% |
| Federation, hosting and administration (FED) | 7 | 3 | 4 | 0 | 71% |
| **All** | **446** | **103** | **105** | **238** | **35%** |

### By platform

For each platform, the features it has (rows naming it), and how many of those the prototype has. The last column is the share a preset for that platform could draw today, partials as half.

| Platform | Its features | Y | P | N | Covered |
| --- | ---: | ---: | ---: | ---: | ---: |
| Discord (DC) | 231 | 67 | 62 | 102 | 42% |
| Slack (SL) | 159 | 57 | 43 | 59 | 49% |
| Teams (TM) | 98 | 36 | 26 | 36 | 50% |
| Zulip (ZU) | 126 | 50 | 36 | 40 | 54% |
| Matrix/Element (MX) | 123 | 48 | 38 | 37 | 54% |
| Telegram (TG) | 196 | 55 | 46 | 95 | 40% |
| WhatsApp (WA) | 115 | 36 | 29 | 50 | 44% |
| Signal (SG) | 79 | 28 | 19 | 32 | 47% |
| Messenger (MS) | 73 | 31 | 18 | 24 | 55% |
| iMessage (IM) | 70 | 30 | 11 | 29 | 51% |
| Mattermost/Rocket.Chat (MM) | 74 | 35 | 25 | 14 | 64% |
| X (X) | 148 | 49 | 30 | 69 | 43% |
| Bluesky (BS) | 116 | 42 | 28 | 46 | 48% |
| Mastodon (MA) | 136 | 53 | 38 | 45 | 53% |
| Threads (TH) | 73 | 31 | 21 | 21 | 57% |
| Reddit (RD) | 139 | 47 | 39 | 53 | 48% |
| Discourse (DI) | 104 | 39 | 31 | 34 | 52% |
| Lemmy (LE) | 74 | 33 | 23 | 18 | 60% |
| Hacker News (HN) | 42 | 20 | 11 | 11 | 61% |
| Tumblr (TU) | 77 | 36 | 17 | 24 | 58% |
| Instagram (IG) | 158 | 41 | 29 | 88 | 35% |
| TikTok (TT) | 93 | 30 | 16 | 47 | 41% |
| YouTube (YT) | 116 | 32 | 26 | 58 | 39% |
| Pinterest (PI) | 51 | 24 | 11 | 16 | 58% |
| Snapchat (SC) | 75 | 24 | 13 | 38 | 41% |
| BeReal (BR) | 31 | 13 | 9 | 9 | 56% |
| Twitch (TW) | 65 | 25 | 19 | 21 | 53% |
| Facebook (FB) | 159 | 51 | 39 | 69 | 44% |
| LinkedIn (LI) | 122 | 46 | 30 | 46 | 50% |
| Notion (NO) | 88 | 27 | 26 | 35 | 45% |
| Obsidian (OB) | 71 | 25 | 23 | 23 | 51% |
| Logseq (LS) | 57 | 23 | 20 | 14 | 58% |
| Roam (RO) | 47 | 21 | 16 | 10 | 62% |
| Apple Notes (AP) | 44 | 15 | 10 | 19 | 45% |
| OneNote (ON) | 40 | 16 | 10 | 14 | 52% |
| Google Keep (KE) | 34 | 13 | 10 | 11 | 53% |
| Evernote (EV) | 51 | 19 | 13 | 19 | 50% |
| Coda (CO) | 56 | 20 | 16 | 20 | 50% |
| Anytype (AT) | 53 | 21 | 20 | 12 | 58% |
| WeChat (WC) | 35 | 18 | 10 | 7 | 66% |
| LINE (LN) | 36 | 18 | 10 | 8 | 64% |
| Substack (SU) | 39 | 15 | 11 | 13 | 53% |
| Patreon (PT) | 23 | 11 | 6 | 6 | 61% |
| Stack Exchange/Quora (SE) | 28 | 13 | 7 | 8 | 59% |
| Nextdoor (ND) | 25 | 11 | 7 | 7 | 58% |
| Google Docs (GD) | 26 | 11 | 8 | 7 | 58% |


**How far to trust these numbers.**

- **The denominator is this file's rows.** It is as complete as the research behind it. Discord, Slack, Telegram, X, Bluesky, Mastodon, Reddit, Instagram, Notion and Obsidian were checked most deeply. WeChat, LINE, Substack, Patreon, Stack Exchange, Nextdoor and Google Docs were coded only where their features were known. Their coverage percentages are higher partly because fewer of their own features are listed.
- **A row counts once, whatever its size.** Rows marked `@all` (search, deletion, export) weigh on every platform.
- **Y means a person can use it in the prototype today.** It doesn't mean it matches each platform's every option.

## 6. Each platform as a preset

What each platform would be as a composition of floor modules and options, and where its skin must differ for it to stay recognisable. Existing modules are in `public/space/modules.tsx`; `+` names are the proposals of section 2. A platform's layout is its composition tree (regions and their order, as `src/composition.ts` `PRESETS` already does for five); only what isn't layout belongs in the skin. Several platforms are one preset per kind of space (Discord's server, DMs and each channel type are separate compositions). Options are written `module(option: value)`.

| Platform | Preset: modules and options | The skin must differ in |
| --- | --- | --- |
| Discord | Server: `spaces` rail (folders), `space-menu`, `channels(categories, kinds: text, voice, announcement, forum, stage)`, `user-panel`, `title` with `toggle(members)`, `message-search`, `feed(order: oldest, group: true)`, `composer(enter: submit, reply bar, emoji, gif, stickers, attachments)`, items: `avatar(grouped: time)`, `byline(time: clock)`, `reply-preview`, `item-tools(react, reply, thread)`, `reactions(any emoji, custom, burst)`, `pins`, `embeds`, `+link-preview`, `day-divider`; overlays `person-card`, `person-modal`, `space-settings`, `user-settings`, `who-reacted`, `invite`; plus `+unreads`, `+typing`, `+presence`, `+mentions`, `+roles`, `+permissions`, `+moderation` (kick, ban, timeout bundles), `+automod`, `+audit-log`, `+onboarding`, `+events`, `+threads(archive, private)`, `+calls`, `+stage`, `+commands`, `+bots`, `+webhooks`, `+republish`, `+emoji`, `+stickers`, `+entitlements(boosts)`. Forum channel: `feed(layout: list or gallery)` of `+threads` posts with `heading`, `+tags(required, moderated)`, `reactions(default)`. DMs: `channels(from: held)`, `title(rename)`, `members` in groups | Squircle server icons with the pill; the dark grey palette and blurple accent; role-coloured names; cozy and compact message rows; the user panel's mute and deafen; mention highlight bar |
| Slack | Workspace: `channels(sections, starred, DMs)`, `title` with channel details, `feed(oldest, group)`, `composer(toolbar, attachments, schedule, mentions incl. @here, @channel, groups)`, items: `avatar`, `byline(clock)`, `reactions(any, custom)`, `thread(show: count)` with `thread-panel(also to channel)`, `+saved`, `+schedule(reminders)`, `+calls(huddles)`, `+tabs(bookmarks, canvases, lists)`, `+automations`, `+bots`, `+webhooks`, `+commands`, `+notify-settings(keywords)` | Aubergine sidebar; a white message pane; inline thread "N replies" with avatars; workspace switcher |
| Teams | Team: `channels` (standard, private, shared), posts with `thread(show: nested, depth: 1)`, `+tabs`, `+calls(meetings)`, `+events(meetings)`; chat: `channels(from: held)` | App bar on the far left; channel posts as cards with replies under; Fluent styling |
| Zulip | Org: `channels` with `+topics` (topic list per channel, resolve, move), `feed` narrowed by channel and topic, recipient bars, `composer(topic field)`, `reactions`, `+receipts`, `+unreads`, `+presence`, `+mentions(silent, wildcard)` | Recipient bar over each topic run; left channels with topic sub-lists; right user list |
| Matrix / Element | Room: `channels` in a tree of `spaces` (nested), `feed(oldest)`, `reply-preview`, `thread-panel`, `reactions`, `+receipts`, `+typing`, `+sealed`, `+roles(power levels)`, `+calls`, `+mentions` | Room list with avatars; encryption shields; read receipt avatars at the right of messages |
| Telegram | Chats: `channels(folders, archive, pin)`, `feed(oldest)` with bubbles, `reply-preview`, `reactions(allowed set, paid)`, `+schedule`, `+expiry(auto-delete)`, `+poll(quiz)`; groups with `+topics`; channels as broadcast `feed` with `+views` and comments through a linked group; `stories`; `+bots`, `+apps(mini apps)`, `+calls`, `+sealed` for secret chats | Message bubbles with tails and ticks; chat wallpapers; blue accent; floating date chips |
| WhatsApp | Chats: `channels(from: held, pin, archive, lists)`, bubbles, `reply-preview`, `reactions(any)`, `+receipts(ticks)`, `+expiry(disappearing, view once)`, `+poll`, `+audio`, `+calls`, `+sealed`; `stories(status)`; channels as broadcast `feed`; communities as `spaces` with an announcement group | Green palette, tick marks, doodle wallpaper |
| Signal | As WhatsApp without channels or communities; `+sealed` everywhere, `+expiry`, `stories` optional | Signal blue, no wallpapers, safety-number screens |
| Messenger | As WhatsApp's chat preset; `+effects` (chat themes) | Gradient bubbles and chat themes |
| iMessage | As WhatsApp's chat preset; `reactions(tapbacks)`, `+effects`, `+edit(15 min)`, `+delete(unsend 2 min)`, `+schedule` | Blue and green bubbles (iMessage and SMS); tapbacks on the bubble's corner |
| Mattermost / Rocket.Chat | As Slack, plus `+automations(playbooks)` | Their own sidebar themes |
| X | Home: as `timeline` today plus `+feed-tabs(For you, Following, lists)`, `+feeds(ranked)`, `composer(limit: 280, poll, schedule, reply controls)`, items `reactions(like)`, `repost(quote)`, `thread(count)`, `+views`, `+saved`, `+share`; `+notifications`, `+trends`, Explore `search-results`, `+lists`, `+mute-block`, `+labels(community notes)`; profile as `profile` with tabs | Black or Dim backgrounds; the left nav with the large Post button; action row of four icons with counts; verified badges |
| Bluesky | As X, with `+feeds(generators, pinned)`, `+lists(curation, moderation)`, starter packs on `+lists`, `+reply-controls(threadgates, postgates)`, `+labels(labellers)`, `+filters(muted words)` | Butterfly blue; the feeds tab bar; labeller badges on posts |
| Mastodon | Home, local and federated `feed` sources; `composer(limit: 500, CW, visibility, language, poll)`, `+audience(visibility)`, `+labels(CW)`, `+filters`, `+lists(exclusive)`, `+tags(follow)`, `+moderation(limit, suspend)`, `+edit(history)` | Purple accent; the advanced multi-column web view as an alternative layout; boost icons |
| Threads | As X, `+tags(one per post)`, communities on tags, fediverse sharing through adapters | Monochrome, centred single column, thread lines between a post and its reply |
| Reddit | As `forum` today plus `sort(best, hot, new, top with range, rising, controversial)`, `feed(layout: card or compact)`, `+tags(post flair)`, `+space-profile(user flair)`, `+saved`, `+lists(custom feeds)`, `+republish(crosspost)`, `+moderation(removal reasons, ban with message, mute)`, `+automod`, `+modmail`, `+rules`, `+poll`; user pages with karma (`profile` tabs, CNT) | Orange upvote and periwinkle downvote; the community banner and icon; flair pills |
| Discourse | Categories as `channels`, topics as `+threads` with `feed(latest, top)`, `thread(flat with reply-to)`, `reactions(like)`, `+solved`, `+trust`, `+saved(reminders)`, `+tags(groups)`, wiki posts on `blocks` | Topic list table with posters' avatars; the timeline scrubber in a topic |
| Lemmy | As Reddit, with `feed` sources Local and All, federation adapters | Its own forum skin (lighter, denser) |
| Hacker News | `feed(order: hot, gravity)`, `heading` with domain, `reactions(up only; down over karma)`, `thread(nested)`, `+moderation(dead, flag, vouch)`, `+trust(karma)` | Beige page, orange bar, Verdana, no avatars |
| Tumblr | Dashboard `feed(followed)`, post types from `composer` and kind modules, `repost(reblog chain)`, `+tags`, `+schedule(queue)`, `+ask`; a blog is a space with owner CSS and layout | Blue dashboard, blog themes per owner (owner CSS is the platform) |
| Instagram | As `photos` today plus `+gallery(carousel, grid 3:4, post modal)`, `+video(reels)`, `stories(highlights, viewers, stickers)`, notes on `stories`, `+saved(collections)`, `+share(DM)`, `+mute-block(restrict)`, `+filters(hidden words)`, `+places(map)` | The story ring gradient; heart, comment, share, save row; square-cornered grid tiles |
| TikTok | `feed(source: ranked, full-screen video)`, `+video(sounds, duet, stitch)`, `reactions(like)`, `thread(one level)`, `+saved`, `+share`, `+live`, `+tips(gifts)`, `+shop` | Full-screen vertical player with the action column on the right |
| YouTube (social) | Channel `profile` tabs, community posts `feed` with `+poll`, `thread(one level, sort, heart, pin)`, `+live` with live chat (`feed`, `composer`, `+moderation` modes), `+subscriptions(memberships)`, `+tips(super chat)` | Red accent; comment layout with avatars and the heart |
| Pinterest | `+gallery(masonry)` over `+saved(boards, sections, group boards)`, `+link-preview(source link)`, `+shop` | Masonry grid of rounded pins |
| Snapchat | Camera-first `+camera`, chats with `+expiry(snap and chat bundles)`, `stories`, `+places(Snap Map)`, `+badges(streaks)` | Yellow, camera as the home screen |
| BeReal | `+camera(dual)`, `stories(daily window, late mark, gate on posting)`, `reactions(RealMoji: photo reactions)` | Black, dual-photo frame with the inset |
| Twitch (chat) | `feed(oldest)` beside `+live`, `composer`, emotes as `+emoji(tiers)`, `+moderation(timeout, ban, modes)`, `+automod(levels, Shield Mode bundle)`, `+points`, `+tips(bits)`, `+subscriptions` | Purple; badges before names; chat at the right of the player |
| Facebook | `feed(ranked)`, `reactions(seven)`, `thread(two levels)`, `+share`, groups as spaces with `+membership(questions)`, `+anonymous`, `+rules`; pages as `+org`; `+events`; `+listing` (Marketplace); `+friends` | Blue bar; the reactions popover; composer card |
| LinkedIn | `feed(ranked)`, `reactions(six)`, `thread`, `repost(quote)`, `+friends(connections)` plus `+follow`, `+profile-fields(experience)`, `+featured(endorsements)`, `+org(pages)`, `+publish(articles, newsletters)`, `+events` | Professional profile with sections; blue and white |
| Notion | `tree`, `blocks(types, drag, slash)`, `+properties`, `table` and `+db-views`, `+templates`, `+block-refs(synced)`, `+share`, comments on `thread`, `+publish(sites)`, `+automations` | Page covers and icons, Notion's typography, hover drag handles |
| Obsidian | As `notes` today plus `+block-refs(embeds)`, `graph(local)`, `links(unlinked)`, `+outline`, `+canvas`, `+properties`, `+db-views(bases)`, `note-search(operators)`, `+templates`, files adapter both ways | Dark, the ribbon and file tree; theme CSS by the viewer is the platform |
| Logseq | `blocks(outliner)`, journals in `tree`, `+block-refs`, `+query`, `+properties`, `+flashcards`, `+canvas(whiteboards)` | Outline bullets and the journal page |
| Roam | As Logseq | Roam's bullet and sidebar style |
| Apple Notes | `tree(folders, smart folders)`, `blocks(one document, checklists, tables, collapsible sections)`, `+tags`, `+share`, `+sealed(locked notes)`, `+audio(transcribe)` | Yellow accent, the three-pane list |
| OneNote | `tree(notebooks, sections, pages)`, `blocks(freeform)`, `+ink`, `+history` | Coloured section tabs, canvas pages |
| Google Keep | `feed(masonry of notes)`, `+tags(labels)`, colours, `+schedule(reminders)`, `+share` | Coloured cards in a masonry grid |
| Evernote | `tree(notebooks, stacks)`, `blocks`, `+tags`, `note-search(OCR)`, clipper adapter, tasks | Green, note list beside the editor |
| Coda | `blocks`, `table`, `+db-views`, `+properties(formulas)`, `+automations(buttons, packs)` | Doc pages as tabs; Coda's table styling |
| Anytype | `tree` of objects, `+properties(types, relations)`, `+db-views(sets, collections)`, `+sealed`, chats as `channels` in a space | Its own object-centric layout |
| WeChat | Chat as WhatsApp; Moments as a friends-only `feed` with `+audience`; `+apps(mini programs)`, `+payments` | Green, chat list and Moments (unverified details) |
| LINE | Chat as WhatsApp; `+stickers(shop)`, VOOM `feed`, `+org(official accounts)` | Sticker-heavy chat (unverified details) |
| Substack | `+publish(posts, email)`, `thread` comments, Notes as an X-like preset, `+subscriptions`, chat as `channels` | Serif reading view |
| Patreon | Posts `feed` with `+subscriptions(tiers)` gating readers, `thread`, chats | Creator page header with tiers |
| Stack Exchange / Quora | Questions `feed`, `reactions(votes)`, answers via `thread(depth 1)`, `+solved(accepted)`, `+trust(reputation)`, `+tags`, `+moderation(close as duplicate)` | Vote column beside question and answers |
| Nextdoor | Neighbourhood `+places` scoping `feed`, `+membership(address)`, `+listing`, `+events` | Green, neighbourhood header |
| Google Docs | `blocks(one document)`, `+presence(cursors)`, comments on `thread`, `+suggest`, `+history` | A page on a grey canvas with the doc toolbar |

**Where the skin can't be enough.** A skin is CSS over the same DOM. These platforms need their composition to differ, not only their CSS: full-screen vertical video (TikTok, Reels, Shorts, Spotlight) needs a pager `feed` layout, not a scrolling list; masonry (Pinterest, Keep) needs a layout option of `feed`, since CSS masonry isn't usable everywhere (CSS grid masonry support unverified); Discord's message grouping and Zulip's recipient bars are item-tree choices; chat bubbles (Telegram, WhatsApp, iMessage) need the item tree to know which items are the viewer's (`data-mine`), which today no module marks.

## 7. Build order for the floor

The two generated tables after this section rank every module by how much of all platforms' features it would unlock (platform-feature pairs: the sum, over the features it carries that the prototype doesn't fully have, of how many platforms have each) and rank every need by how much it blocks. The order below is read from them and from what each module depends on. It is a proposal: which modules exist and what they're called is the user's decision, and several steps begin with a core decision rather than code.

**What blocks most is in the core, not in modules.** By platform-feature pairs, the absent needs that block most are the search index (IDX, CF14), a runner (RUN, AG-6), trusted counts (CNT, CF3), rights per prop (PPR), deletion (DEL, AG-5), the edge that fetches and calls out (EDGE), payments (PAY), unique names (NAME) and overwrites (OVR). BLOB, INBOX, SEAL, SIG and VIA rank high too, but the core already has them: those features are blocked only on the prototype using them. So the order starts with what needs no core change, and puts each core decision before the modules waiting on it.

1. **Modules that need nothing absent** (the core already has what they use). Ranked by pairs: `+attachments` with `media` and `+gallery` (blobs; alt text), `+edit` (the core's text and history), `avatar` and banner images (blobs, once the view says where a being's picture is), `+export`, `+emoji` and `+stickers` (blobs), `+saved`, `+unreads`, `+typing` and `+presence` (signals), `+filters` (private state), `+drafts`, `+history`, `+labels` (content warnings and self-labels), composer options (spoilers, silent send, multi-post threads, language), `+audience` (readers at make), and `+expiry`'s view-side half (an end time readers honour). Together they move most rows of composing, media, messaging and settings from N to Y without touching the core.
2. **The permission model** (AG-2, AG-3: PPR, OVR, HIER, MAY). One core decision unblocks `+roles`, `+permissions`, the `+moderation` primitives (2.12), `+membership` (joining, Round 13 blocked item 3), pinning by moderators, locking threads, `+threads` with private threads, forum and media channels, `+tags` with moderated tags, `+reply-controls`, and Discord's channel types. It's the largest single unlock for chat and forums.
3. **The search index** (CF14). It's the most-named need: `search-results`, `message-search`, `note-search` and `search-box` leave their stand-in; `+mentions` resolves names; `+trends`, `+directory`, tag pages, `+query`, unlinked mentions and database filters become possible; `+notifications` needs it or reverse relations (CF2, on the `gaps` branch).
4. **Deletion** (AG-5, a privacy decision for the user) unblocks `+delete`, the content-range primitive of `+moderation`, disappearing messages' honest form, retention, account deletion and trash.
5. **A runner** (AG-6). Once it's decided where runners live and who may run one for a space: `+schedule` (scheduled sends, reminders), `+bots` and `+webhooks` (with INT-02's scoped keys), `+feeds` (generators, ranked feeds), `+automod`'s actions, `+republish` (announcement follow, crossposts; also needs AG-22's decision), event state changes, digests and `+badges` by activity.
6. **Notifications** (AG-18): `+notifications`, `+notify-settings`, and a push edge (PUSH). Needs 3 or CF2, and 5 for digests.
7. **Feed sources** (AG-12): making `feed`'s source a value it's handed lets `+lists`, `+follow` of any container, custom feeds, multireddits, tag pages, local and global timelines and `+feed-tabs` be values, not cases. It's a prototype change, not a core one, and could come as early as step 1; it's here because its options (Round 8 option 1) are still open.
8. **Counts** (CF3, AG-9): `+views`, `+analytics`, `+trends` ranking, `top` sorts at scale, karma and reputation.
9. **Real-time media** (AG-7): `+calls`, `+stage`, `+live`, live chat beside streams. A design of its own (media plane, keys); it unlocks the 21 real-time features for 18 platforms but nothing else depends on it.
10. **Entitlements and payments** (AG-10, PAY): `+entitlements`, `+subscriptions`, `+tips`, `+shop`, `+listing`, `+ads`. Payments stay outside the core; entitlements are grants.
11. **Third-party code** (AG-11): `+apps`, activities, mini apps, plugins.

**The notes track** runs beside these. It depends mostly on AG-1 (kinds declared by modules) for `+properties` and `+db-views`, and on nothing absent for `+block-refs`, `+outline`, `+templates`, `+canvas`, `blocks` as one document and the outliner.

**The adapters** (the user's "adapters for existing ones") depend on the same order. Import adapters need only the kinds they map to (AG-1), so each platform's import can follow its kinds. Two-way bridges need a runner (step 5), because something must act when the other network changes.

### Modules by platforms unlocked (generated)

For each module, the platforms with at least one feature that maps to it and that the prototype doesn't fully have, the features it carries, the platform-feature pairs those features add up to (how much of all platforms' features the module would unlock; the ranking key), and the absent core or architecture needs among them (codes the core already has are left out). `+` names are proposals.

| Rank | Module | Platform-features | Platforms | Features | Absent needs |
| ---: | --- | ---: | ---: | ---: | --- |
| 1 | `+moderation` | 217 | 29 | 20 | AG-14, AG-4, AG-5, DEL, IDX, OVR, PPR, RULEX, XBAN |
| 2 | `composer` | 150 | 40 | 18 | AG-1, IDX, NAME |
| 3 | `feed` | 131 | 23 | 24 | AG-12, CNT, FAN, IDX, PPR, RUN, VIEW |
| 4 | `profile-editor` | 105 | 46 | 4 | NAME, SID |
| 5 | `+notifications` | 94 | 46 | 5 | AG-18, CF2, CNT, IDX, PUSH, RUN |
| 6 | `search-results` | 92 | 46 | 2 | IDX |
| 7 | `+mute-block` | 90 | 28 | 7 | AG-19, OVR, XBAN |
| 8 | `channels` | 86 | 17 | 15 | IDX, KEY, OVR, PPR |
| 9 | `+attachments` | 79 | 44 | 3 | — |
| 10 | `space-settings` | 65 | 23 | 9 | DEL, HIER, PPR |
| 11 | `user-settings` | 63 | 42 | 5 | NAME, SID |
| 12 | `+calls` | 60 | 18 | 10 | AG-11, AG-7, RTC |
| 13 | `message-search` | 57 | 46 | 2 | IDX |
| 14 | `media` | 54 | 44 | 2 | — |
| 15 | `search-box` | 52 | 46 | 2 | IDX |
| 16 | `+mentions` | 51 | 34 | 5 | IDX, NAME, RUN |
| 17 | `+roles` | 51 | 19 | 8 | AG-3, EDGE, HIER, MAY, PPR, RUN |
| 18 | `note-search` | 50 | 46 | 2 | EDGE, IDX |
| 19 | `+edit` | 49 | 43 | 2 | — |
| 20 | `+video` | 48 | 22 | 6 | CNT, EDGE, RUN, VIEW |
| 21 | `+delete` | 46 | 46 | 1 | AG-5, DEL |
| 22 | `avatar` | 45 | 45 | 1 | — |
| 23 | `+export` | 44 | 44 | 1 | — |
| 24 | `blocks` | 44 | 20 | 8 | PPR |
| 25 | `profile` | 41 | 16 | 4 | CNT |
| 26 | `+audit-log` | 36 | 29 | 2 | — |
| 27 | `+emoji` | 35 | 21 | 3 | — |
| 28 | `+share` | 33 | 23 | 5 | AG-22, CNT, SID |
| 29 | `+ai` | 33 | 20 | 5 | EDGE, IDX, RTC |
| 30 | `+link-preview` | 31 | 31 | 1 | EDGE |
| 31 | `+gallery` | 31 | 16 | 5 | — |
| 32 | `members` | 31 | 15 | 5 | CNT, PPR |
| 33 | `+presence` | 30 | 21 | 3 | CNT |
| 34 | `+follow` | 30 | 16 | 5 | AG-19, AG-22, AG-6, IDX, PPR, RUN |
| 35 | `+tags` | 30 | 16 | 5 | AG-20, IDX, RULEX |
| 36 | `+notify-settings` | 28 | 15 | 6 | IDX |
| 37 | `+schedule` | 27 | 18 | 4 | AG-6, PUSH, RUN |
| 38 | `+commands` | 27 | 15 | 3 | OVR |
| 39 | `+expiry` | 27 | 9 | 5 | AG-5, DEL, PPR, RUN |
| 40 | `+lists` | 26 | 15 | 7 | AG-12, XBAN |
| 41 | `+bots` | 26 | 14 | 3 | OVR, RUN |
| 42 | `+unreads` | 26 | 14 | 2 | — |
| 43 | `+feeds` | 25 | 15 | 5 | AG-12, CNT, EDGE, RUN, VIEW |
| 44 | `+membership` | 25 | 15 | 4 | EDGE, MAY, PPR |
| 45 | `+profile-fields` | 25 | 13 | 4 | EDGE, FIELD |
| 46 | `+events` | 25 | 10 | 5 | AG-1, CNT, PUSH, RUN |
| 47 | `reactions` | 24 | 15 | 7 | CNT, OVR, PAY |
| 48 | `space-menu` | 23 | 18 | 2 | DEL, PPR |
| 49 | `+places` | 23 | 12 | 5 | EDGE |
| 50 | `+sealed` | 22 | 12 | 4 | KEY |
| 51 | `+ads` | 22 | 11 | 2 | PAY |
| 52 | `+properties` | 22 | 7 | 6 | AG-1 |
| 53 | `+saved` | 21 | 17 | 2 | — |
| 54 | `+labels` | 21 | 10 | 4 | — |
| 55 | `thread` | 20 | 19 | 4 | CNT |
| 56 | `spaces` | 20 | 12 | 3 | — |
| 57 | `invite` | 19 | 19 | 2 | SID |
| 58 | `pins` | 19 | 15 | 2 | PPR |
| 59 | `+apps` | 19 | 14 | 4 | AG-11, OVR, RTC |
| 60 | `+poll` | 18 | 18 | 1 | AG-1, CNT |
| 61 | `+badges` | 18 | 13 | 3 | CNT, RULEX, RUN |
| 62 | `sort` | 18 | 9 | 4 | CNT |
| 63 | `stories` | 18 | 9 | 5 | RUN, VIEW |
| 64 | `+subscriptions` | 17 | 10 | 2 | PAY |
| 65 | `+typing` | 16 | 16 | 1 | — |
| 66 | `+publish` | 16 | 11 | 3 | RUN |
| 67 | `+receipts` | 16 | 11 | 2 | VIEW |
| 68 | `+permissions` | 16 | 7 | 4 | AG-3, OVR, PPR |
| 69 | `+threads` | 16 | 6 | 8 | IDX, OVR, RUN |
| 70 | `+audio` | 15 | 15 | 2 | EDGE |
| 71 | `+analytics` | 15 | 11 | 2 | CNT, VIEW |
| 72 | `+webhooks` | 15 | 11 | 2 | FAN |
| 73 | `+automod` | 15 | 10 | 3 | AG-17, CNT, RULEX, RUN |
| 74 | `+entitlements` | 14 | 12 | 2 | AG-10, PAY |
| 75 | `community-header` | 14 | 10 | 2 | CNT, MAY, PPR |
| 76 | `links` | 14 | 9 | 2 | IDX |
| 77 | `+db-views` | 14 | 8 | 3 | IDX |
| 78 | `tree` | 13 | 11 | 3 | PPR |
| 79 | `+requests` | 13 | 9 | 2 | RULEX |
| 80 | `title` | 13 | 9 | 3 | PPR |
| 81 | `+embed-out` | 12 | 12 | 1 | — |
| 82 | `+shop` | 12 | 10 | 3 | PAY |
| 83 | `+onboarding` | 12 | 9 | 4 | RULEX |
| 84 | `embeds` | 12 | 9 | 2 | AG-11 |
| 85 | `+audience` | 12 | 8 | 2 | — |
| 86 | `search-panel` | 11 | 11 | 1 | IDX |
| 87 | `+reply-controls` | 11 | 8 | 2 | AG-22 |
| 88 | `+friends` | 11 | 7 | 2 | AG-21 |
| 89 | `+gif` | 10 | 10 | 1 | EDGE |
| 90 | `reply-preview` | 10 | 10 | 1 | — |
| 91 | `create-space` | 10 | 9 | 2 | — |
| 92 | `+featured` | 10 | 8 | 2 | — |
| 93 | `about` | 10 | 7 | 3 | CNT |
| 94 | `+drafts` | 9 | 9 | 1 | — |
| 95 | `+history` | 9 | 9 | 1 | — |
| 96 | `+stickers` | 9 | 9 | 1 | PAY |
| 97 | `+views` | 9 | 9 | 1 | CNT, VIEW |
| 98 | `+live` | 9 | 8 | 2 | RTC |
| 99 | `+tips` | 9 | 8 | 2 | CNT, PAY |
| 100 | `+rules` | 9 | 7 | 2 | RULEX |
| 101 | `+space-profile` | 9 | 7 | 2 | AG-20, PPR |
| 102 | `table` | 9 | 5 | 2 | — |
| 103 | `+filters` | 8 | 8 | 1 | — |
| 104 | `+org` | 8 | 8 | 1 | — |
| 105 | `+templates` | 8 | 8 | 1 | — |
| 106 | `+translate` | 8 | 8 | 1 | EDGE |
| 107 | `+trends` | 8 | 8 | 1 | CNT, IDX |
| 108 | `+republish` | 8 | 4 | 3 | AG-22, AG-6, RUN |
| 109 | `+camera` | 7 | 7 | 1 | — |
| 110 | `+contacts` | 7 | 7 | 1 | EDGE |
| 111 | `+directory` | 7 | 7 | 1 | IDX |
| 112 | `+privacy` | 7 | 7 | 1 | AG-8, FIELD |
| 113 | `+status` | 7 | 7 | 1 | — |
| 114 | `+query` | 7 | 6 | 2 | IDX |
| 115 | `+automations` | 7 | 5 | 2 | RULEX, RUN |
| 116 | `+block-refs` | 6 | 6 | 1 | — |
| 117 | `+media-editor` | 6 | 6 | 1 | — |
| 118 | `+payments` | 6 | 6 | 1 | PAY |
| 119 | `+supervision` | 6 | 6 | 1 | — |
| 120 | `+trash` | 6 | 6 | 1 | DEL |
| 121 | `moderators` | 6 | 4 | 2 | — |
| 122 | `+lock` | 5 | 5 | 1 | — |
| 123 | `person-modal` | 5 | 5 | 1 | AG-21 |
| 124 | `public/space/modules.tsx` | 5 | 5 | 1 | AG-11 |
| 125 | `+business` | 4 | 4 | 1 | RUN |
| 126 | `+listing` | 4 | 4 | 1 | AG-1, PAY |
| 127 | `+solved` | 4 | 4 | 1 | — |
| 128 | `+stage` | 4 | 4 | 1 | RTC |
| 129 | `+suggest` | 4 | 4 | 1 | — |
| 130 | `+trust` | 4 | 4 | 1 | CNT, RULEX, RUN |
| 131 | `graph` | 4 | 4 | 1 | — |
| 132 | `heading` | 4 | 4 | 1 | — |
| 133 | `quote` | 4 | 4 | 1 | — |
| 134 | `thread-panel` | 4 | 4 | 1 | — |
| 135 | `+anonymous` | 3 | 3 | 1 | AG-15, ANON |
| 136 | `+ask` | 3 | 3 | 1 | ANON |
| 137 | `+canvas` | 3 | 3 | 1 | — |
| 138 | `+feed-tabs` | 3 | 3 | 1 | — |
| 139 | `+ink` | 3 | 3 | 1 | — |
| 140 | `+modmail` | 3 | 3 | 1 | — |
| 141 | `+outline` | 3 | 3 | 1 | — |
| 142 | `+profile-effects` | 3 | 3 | 1 | — |
| 143 | `repost` | 3 | 3 | 1 | AG-22 |
| 144 | `+coauthor` | 2 | 2 | 1 | — |
| 145 | `+effects` | 2 | 2 | 1 | — |
| 146 | `+points` | 2 | 2 | 1 | CNT, RUN |
| 147 | `+tabs` | 2 | 2 | 1 | — |
| 148 | `+topics` | 2 | 2 | 1 | — |
| 149 | `+flashcards` | 1 | 1 | 1 | — |



### Needs by features blocked (generated)

For each need, the features not fully in the prototype that name it (directly or through another row), the platforms those features belong to, and the platform-feature pairs (the ranking key). Needs the core already has are marked; they block only because the prototype doesn't use them yet.

| Need | Platform-features | Features | Platforms | In the core |
| --- | ---: | ---: | ---: | --- |
| IDX | 249 | 21 | 46 | absent |
| BLOB | 243 | 15 | 45 | has |
| RUN | 177 | 31 | 40 | absent |
| CNT | 150 | 22 | 27 | absent |
| PPR | 150 | 17 | 30 | absent |
| DEL | 139 | 7 | 46 | absent |
| EDGE | 119 | 15 | 38 | absent |
| AG-5 | 110 | 4 | 46 | absent |
| PAY | 95 | 15 | 26 | absent |
| NAME | 92 | 5 | 44 | absent |
| INBOX | 90 | 8 | 29 | has |
| OVR | 73 | 11 | 28 | absent |
| SID | 70 | 5 | 42 | absent |
| SEAL | 69 | 10 | 27 | has |
| RTC | 68 | 11 | 21 | absent |
| SIG | 68 | 7 | 25 | has |
| VIEW | 68 | 8 | 21 | absent |
| KEY | 62 | 10 | 24 | absent |
| PUSH | 57 | 3 | 46 | absent |
| VIA | 54 | 7 | 28 | has |
| TEXT | 51 | 2 | 43 | has |
| RULEX | 48 | 12 | 18 | absent |
| AG-1 | 44 | 6 | 27 | absent |
| XBAN | 37 | 3 | 29 | absent |
| AG-14 | 29 | 1 | 29 | absent |
| AG-18 | 28 | 1 | 28 | absent |
| CF2 | 28 | 1 | 28 | absent |
| FIELD | 25 | 3 | 16 | absent |
| HIDE | 24 | 2 | 19 | has |
| VERB | 24 | 5 | 11 | has |
| BAN | 23 | 2 | 14 | has |
| AG-22 | 20 | 5 | 14 | absent |
| MAY | 18 | 2 | 12 | absent |
| AG-11 | 17 | 3 | 14 | absent |
| AG-19 | 16 | 2 | 12 | absent |
| AG-6 | 16 | 3 | 13 | absent |
| TREE | 16 | 3 | 11 | has |
| AG-10 | 14 | 2 | 12 | absent |
| CF1 | 14 | 2 | 12 | has |
| AG-12 | 12 | 4 | 7 | absent |
| AG-21 | 12 | 2 | 9 | absent |
| HIER | 12 | 2 | 8 | absent |
| FAN | 11 | 2 | 11 | absent |
| AG-3 | 10 | 2 | 6 | absent |
| AG-20 | 9 | 2 | 7 | absent |
| AG-17 | 8 | 1 | 8 | absent |
| AG-7 | 7 | 1 | 7 | absent |
| AG-8 | 7 | 1 | 7 | absent |
| ANON | 6 | 2 | 5 | absent |
| RULES | 4 | 1 | 4 | has |
| AG-15 | 3 | 1 | 3 | absent |
| AG-4 | 3 | 1 | 3 | absent |
| AG-16 | 1 | 1 | 1 | absent |
| META | 1 | 1 | 1 | absent |

