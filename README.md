# antisocial-network prototype

A prototype of the idea in `~/git/rhizone/github-io/incubating/antisocial-network.md`. It's built on the spike core in `~/git/exoplace/antisocial` and uses only that core's typed wrapper (`bindings/index.ts`, mapped in `tsconfig.json`). A chat, a personal page, a game and a shared list are all built on the same core at once, and none of them comes first. The notes say the architecture is tested by building on it together, and this is that kind of test.

The core and interact are flake inputs (`flake.nix`), built inside nix: the core with its native and WebAssembly backends. The dev shell links or copies them into `deps/` (untracked), which `package.json` and `tsconfig.json` point at. Neither repository is published, so the inputs are local `git+file` URLs (the core's `storage` branch pinned at 6d151de, interact's `list-gaps`); a build anywhere else, CI included, needs both published and the URLs changed. To try a different revision: `nix develop --override-input core git+file:///home/me/git/exoplace/antisocial?ref=<branch>`.

## Run

```sh
nix develop -c bun install      # once
nix develop -c bun run start    # the demo: http://localhost:8787 (PORT=… to change; -- --data DIR keeps its accounts and ops)
nix develop -c bun run relay    # a relay node alone: ws://localhost:8788, --data DIR to keep what it takes
```

## Look at it in a browser, headless

```sh
nix develop -c bun run browse   # clicks through every app, screenshots in ./screenshots
```

## Check

```sh
nix develop -c bun run check    # tsc strict + typescript-eslint strict-type-checked, zero warnings
nix develop -c bun test         # the scenario, end to end over the relay
```

`.envrc` has `use flake`, so with direnv the toolchain is there as soon as you `cd` in.

## What runs

Everything runs in one process:

- **a relay**, which is a replica like any other, served over WebSocket
- **four devices**, each its own replica connected to the relay over a real socket: alice's phone (holding alice and her OC mira, with separate keys), bob's laptop, carol's tablet and dave's desktop
- **a web UI** that looks through one device at a time

At startup the world is built with the same generic actions the UI offers (`src/world.ts`):

- alice makes a group chat with bob and carol, and they post in it
- alice makes a game and posts it into the chat, and bob joins
- carol makes a playlist and puts it in the chat, and anyone who can write the chat can add to it
- mira makes a public page and puts the same game on it
- alice links herself to mira, visible only to bob
- dave knows only mira's page

## What to look at

The page is a browser on the device you look through. Its sites are the platforms, all over the same world: **quipline.social** (timeline and profiles), **roomful.chat** (servers and DMs), **threadhouse.forum**, **photoloop.pics** (with stories) and **jotter.notes** (Round 13 renamed them; the old domains redirect). The profile button switches persona and device, picks a client theme, and turns on the raw inspector.

Each tab's address is a real URL on the node (`/https/quipline.social/@id`, `/https/roomful.chat/channels/…`, `/about:keys`, the node's own `/account`), so it can be shared, bookmarked and reloaded, and opened offline once installed, and the real browser's Back and Forward work (Rounds 16 and 17 have the rules).

Each site is laid out as the platform it stands for (`INVENTORY.md`), and keeps customization where that platform does: a space's look and layout open from its own settings, for its owner (Roomful's server menu, Threadhouse's Mod tools, Quipline's Edit profile). Your own theme for every site, your icon sets and your motion setting are in the browser's profile menu; who styled a page, and seeing it without their style, are in the browser's site information (the lock). Rummage (`rummage.search`) searches everything you may read, and is the address bar's search. Following is one relation on every site (Round 21): a person is followed as a person, a private account's follows are requests until it approves them, Quipline has Lists and Settings and privacy under More, Photoloop has Settings under More, and Roomful's home lists friends. Wren's profile is styled; frogposting has its own composition (no downvotes).

The walkthrough below is from the first round, written for the old generic UI. The same things are now reachable through the apps.


- **Switch devices** (top bar). Each one shows only what it holds ("held on this device"). Dave holds the page and two beings. He has never received the chat.
- **Dave opens mira's page.** The game shows as closed until he fetches it. Then he can see it, because the game lets in readers of anything that contains it. Fetching the chat is refused.
- **Move in the game** from the chat on bob's laptop and from mira's page on the phone. It's one game: the move shows up in both places and on every device holding it. Out-of-turn moves get the game's own refusal.
- **Switch persona on the phone** (alice / mira). Mira can't move for alice. She's a different being to the game, even on the same phone.
- **Open mira on bob's laptop**: "you can see this is also: alice". On carol's tablet nothing shows.
- **The inspector** under any thing. Post into it, put it into another thing, grant or revoke a role, see its props, roles, relations and history. These actions are the same for every kind. Try posting into mira's page as bob: the core refuses with "needs write".
- **Meet directly.** Two devices sync replica to replica without the relay, through the same core API.

## Platform shapes

Every shape is the same generic actions with different inputs (`src/actions.ts`, shorthand in `src/inputs.ts`) and the same generic views (`src/views.ts`). Nothing in the code is specific to a platform. The scenario tests, each over the real relay:

- `test/social.test.ts`: timeline (follow, feed, reply, repost, quote), reblog chain, channel server (channels, threads, a moderator role, bans), DMs and group DMs, forum (nested comments, votes, score), image posts, stories, profiles, friend graph, reactions, pins and moderation
- `test/notes.test.ts`: personal notes as a vault with one reader, nested pages and ordered blocks, wiki-links and backlinks, link graph, daily notes, tags, databases as tables, templates
- `test/adapters.test.ts`: a markdown-folder vault imported through the one adapter interface as pages of typed blocks, with its losses listed, and pages written back as a folder
- `test/world.test.ts`: the startup world, including that a refused post leaves nothing on the relay

## Layout

- `src/protocol.ts`: the relay wire protocol. Ops travel in the core's wire form; signals (typing, presence) since version 3.
- `src/relay.ts`: the relay
- `src/device.ts`: a device. Keys, fetching as a given being, sending every write to the relay.
- `src/actions.ts`: what anyone can do to anything, written once
- `src/inputs.ts`: shorthand for the inputs to `make`
- `src/adapters/`: the adapter interface and the markdown folder (imported as pages of typed blocks, and written back by `folderOf`)
- `src/blocks.ts`: a notes block as every reader reads it (its `type` and `checked` props, blocks stored before Round 21 with their type as markdown in their text), and markdown at the edges
- `src/views.ts`: read-only projections of one replica
- `src/world.ts`: the test world
- `src/cli.ts`: the command line (`relay`, `demo`, `version`)
- `src/server.ts`: a relay node, or the demo with its UI; `src/http.ts`: the HTTP API; `src/ui.ts`: the UI files and their routes
- `src/paging.ts`: pages of a container's items by cursor; `src/store.ts`: a relay's data on disk, its formats and upgrades; `src/durable.ts`: files replaced whole and journals appended, each fsynced
- `src/link.ts`: a device's connection to its relay, kept across restarts; `src/notify.ts`: readiness for systemd; `src/ui-api.ts`: the UI's API version
- `src/launcher/`: the launcher (versions, channel manifests, trust roots, updates); `deploy/`: compose with Caddy, Fly, a systemd unit, a Quadlet; `nix/`: the core and release builds, the NixOS module and its test
- `src/accounts/`: accounts (`accounts.ts`), what a node keeps (`store.ts`), the node's settings (`settings.ts`), lifetimes with their sources (`lifetimes.ts`), the operator's socket (`admin.ts`), each method (`passkeys.ts`, `device-key.ts`, `recovery.ts`, `magic.ts` with `smtp.ts`, `oidc-client.ts`), the node as a provider (`provider.ts`), rate limits (`limit.ts`), tokens (`tokens.ts`), the HTTP routes (`http.ts`) and the node's own device (`hosted.ts`); `public/account/`: the account page and the node's settings, drawn in a tab (`page.tsx`, `node.tsx`), over the account API (`api.ts`), this browser's key (`device-key.ts`) and passkeys (`passkey.ts`)
- The UI is Solid (`solid-js`), compiled by `babel-preset-solid` through `src/solid-jsx.ts` (for the bundle, and for `bun test` through `test/preload.ts`), and reaches interact's list through its Solid bridge (`@pterror/interact-solid`)
- `public/space/draft.ts`: taking what's written out of its field when it's sent
- `src/composition.ts`: compositions, patches and the platform presets, decoded from the core's JSON; it knows no module. A region may lay out its children as tabs, carry its own item tree (`INNER`: compositions a space shown inside another carries, as a forum channel), and an item region may be drawn only in some states (`when`)
- `src/share.ts`: sharing as parts (copy, relations, provenance), the actions a page or a program makes and the sharing itself, files attached again, which Forward and the announcement program both call; `src/unreads.ts`: read positions and what's unread; `src/export.ts`: download your data, a zip any program can make through the API; `src/programs/announcer.ts`: the announcement program, a being whose key a program holds, acting over HTTP with a token; `src/programs/onboarder.ts`: the onboarding program, a being holding a space's admin that gives the roles members' onboarding answers name; `src/programs/client.ts`: what both programs use to join by an invite, act, read and attach bytes, and hear of changes; `src/onboarding.ts`: a space's onboarding and members' answers, read alike by the page and the program; `src/artwork.ts`: the seed's pictures, drawn in code
- `src/notifications.ts`: what concerns a being (a stand-in, as `src/search.ts` is); `src/preview.ts`: link previews fetched at the node's edge
- `public/emoji/`: every Unicode emoji, generated from emojibase-data by `scripts/emoji.ts`; `public/illustrations.ts`: each site's own illustration for its empty states
- `src/owner-css.ts`: the policy for a stylesheet an owner gives their space
- `public/space/`: the module system's UI: `modules/` (one file per module, each with its options, decoder and the shapes it needs), `modules.tsx` (the app's table: each module's name and how the app wires it), `compose.tsx` (loading a composition through a table and making its modules), `space.tsx` (drawing what modules made into regions), `windowed.tsx` (a windowed list from interact list's modules, its rows Solid components made by the bridge's `componentItems`), `read.ts` (reads whose answers are stores reconciled by id), `frame.tsx` (the shadow root and the frame around it), `picture.tsx` (changing a picture where it's drawn, with its upload and crop), `threads.ts` (what readers make of a thread: activity, archive, members), `story-viewer.tsx` (the viewer stories and highlights share), `block-handle.tsx` (the handle beside a document's blocks: add, drag, the block menu beside it with its search, Turn into and Move to)
- `public/sites.tsx`: the sites: which preset and which space each URL shows, their named pages and marks (`public/logos.tsx`), and the tools beside a space
- `public/style/`: the look editor, entered through `index.ts` (`LookEditor`). It holds the editor itself (`editor.tsx`), its theme and element levels (`theme-panel.tsx`, `element-panel.tsx`) and what it draws over the page (`canvas.tsx`). It also holds the colour picker (`picker.tsx`, with the maths in `colour.ts`), the headless controls (`controls/`: slider, area, scrubber, choice), the kept undo history (`history.ts`), the theme settings and presets (`theme.ts`), the stylesheet model (`model.ts`), the token list, and the parts panel
- `public/chrome.css`, `public/space.css`: all the styling, over the hooks below
- `public/real-history.ts`: the real browser's history as a record of the tabs; `public/menu.ts`: how every menu and popover opens and closes; `public/roving.ts`: the arrow keys and one Tab stop of every composite widget (menus, tab lists, toolbars, radio groups, listboxes); `public/live.ts`: what's said to assistive technology (what arrives, what an action came to)
- `public/`: the rest of the UI (browser shell, keys, palette)

See `DECISIONS-PROVISIONAL.md` for the choices made here that the notes leave open. None of them are decisions for the real project.

## Over the new server

The pages are being moved from the Bun server (`src/`, `public/`) to the one in `server/`, a site at a time; Roomful, Quipline, Threadhouse, Rummage, Jotter and Photoloop are moved. Both run side by side until all are. What isn't tied to a server (styles, icons, motion, the editor, options, surfaces) is still in `public/`, used by both.

```sh
# the server: server/README.md. --dev-sign-in needs a build with debug assertions; for a fast one:
nix develop -c cargo build --release --config 'profile.release.package.world-server.debug-assertions=true' --manifest-path server/Cargo.toml
nix develop -c bun run ui/demo.ts --world http://127.0.0.1:8790 --out demo.json   # the demo world, once, by acts of the people in it
nix develop -c bun run world --world http://127.0.0.1:8790 --demo demo.json       # the pages: http://127.0.0.1:8080 (--port), built again when a file changes; --minify for a fixed small build
nix develop -c bun test test/world                                                # against a server and database of its own: needs DATABASE_URL, and BROWSER_PATH for those in a browser
nix develop -c bun run scripts/bench-chat.ts --new URL --demo demo.json           # times Roomful in a browser; --old URL for the app on the old server. scripts/bench-posts.ts: Quipline, scripts/bench-forum.ts: Threadhouse, and scripts/bench-photos.ts: Photoloop, the same way
nix develop -c bun run scripts/bench-notes.ts --new URL --demo demo.json          # the same for Jotter
```

- `client/`: everything about the server and nothing about pages, for any program. `Client` holds the connection, open views as rows by key, acts (shown at once by `expected.ts`, settled by the answer, queued in `store.ts` over a reload), who's here, typing, and shared text (`text.ts`, Yjs). Files to be sent are kept beside the acts that need them (`held-files.ts`) and shown from there until the server has all of them.
- `ui/live.ts`: a view of the client as Solid state.
- `ui/sites/<name>/index.tsx`: a site: its host, and the composition each of its addresses shows. `demo.ts` beside it is its part of the demo world.
- `ui/modules/<name>.tsx`: a module, with its options and what it needs. It doesn't know the client's views or the app.
- `ui/wiring/<name>.tsx`: what the app hands that module. The default export is the module by that name.
- `ui/blocks/`: a page of typed blocks as one shared text (`blocks.ts`), the editor over it, and how a notebook's pages are kept in the world (`pages.ts`).
- `ui/parts/`: what several wirings share. What one module offers others (asking first, a menu's entry, a page of settings) it lends: the name is added to `Loans` where it's declared, and taken with `of.lent`.

The lists of modules and sites are the directories themselves (`ui/plugin.ts`), so adding one is adding files, and changes no other.

## Writing and keys

Every composer is interact's markdown editor (interact, from the flake input in `deps/interact`), and posts are drawn by its reader with the same grammar and Look. Every shortcut is a command declared by the module that brings it and collected by the app (`public/app-commands.ts`), routed through interact's keybinds: **Ctrl+K** opens the command palette, **?** the cheatsheet, and **about:keys** (profile menu → Keyboard shortcuts) rebinds them.

## Platforms are compositions

A platform is a composition (`src/composition.ts`), nothing more: a tree of regions (rows, columns, layers over the space; sizes; regions a person can show or hide; landmarks, drawn as `main`, `nav`, `aside` and the like) with modules placed in it, and a tree for the inside of each item. Roomful's server is a row of the rail (`spaces`, `create-space`), a side column (`space-menu`, `channels`, `user-panel`), the main column (a header with `title`, a member-list `toggle` and `message-search`; the conversation with `feed` and `composer`; `search-panel`; `thread-panel` and `members` in a column the toggle shows), and a layer of surfaces (`person-card`, `person-modal`, `space-settings`, `user-settings`, `who-reacted`, `create-channel`); its items are `avatar` beside `reply-preview`, `byline`, `pins`, the text, `embeds`, `reactions`, `thread`, with `item-tools` on hover. And so on for the timeline, profile, DMs, forum, photos and notes. None of the six has code of its own: a site (`public/sites.tsx`) only says which preset and which space a URL shows.

- **Modules** are behaviour and data drawn as one semantic part each, wherever the composition places it: in the layout (drawn once) or inside items (drawn in each). A module may also give a `target` (which container the space shows: a chosen channel, a page). Each module declares the shapes it needs (`ShoutNeeds` and the like: functions and small records of functions) and is handed them by the app in `public/space/modules.tsx`; modules never import one another or see the table. A new module is a file of its own and one entry in that table (`test/composition-modules.test.tsx` adds one from outside every existing file).
- **A space's composition** is its `composition` prop, set like any prop (so the core decides who may); without one, the site's preset. **A person's own composition** of a space replaces it for them alone, kept in their own `prefs` thing in the core; both are edited in the layout editor. Flat compositions and patches stored before Round 13 are placed into the tree.
- A variant is data: frogposting is the forum preset with `reactions.values = [1]`.

## Styling

All styling is two stylesheets over semantic markup: `chrome.css` for the page around spaces, and `space.css` inside every space.

Tokens are custom properties. These are the theme's inputs:

- `--base`, a tint
- `--accent`
- `color-scheme`
- `--density`
- `--radius`
- `--font`, `--font-heading` and `--font-size`
- `--backdrop`
- `--motion`

Every other token is derived from them:

- `--bg`, `--surface`, `--surface-2`
- `--text`, `--text-quiet`
- `--accent-text` (black or white, whichever has more contrast), `--accent-ink` (the accent as text, 4.5:1 or more on the surfaces)
- `--line`, `--good`, `--bad`
- `--chrome`, `--chrome-2`
- `--gap`, `--duration`, and the `--motion-*` durations, every one scaled by `--motion-allowed` (0 under reduced motion, the person's setting over the system's)
- `--shadow-ink`

Every spacing scales with `--density`, and every radius is a multiple of `--radius`. A theme sets the inputs, or any derived token directly, or anything else.

**Each site's own look.** Every site has a default look of its own, set as the theme inputs above on the host of each space it draws (`:host([data-site])` in `space.css`, in a layer named `site`, so the viewer's theme and an owner's sheet win over it): Quipline in Manrope with a tangerine accent and round corners; Roomful dark, in Nunito, mint on deep green; Threadhouse on parchment, Fraunces headings over Inter, violet, nearly square corners; Photoloop in DM Sans, teal on cool grey; Jotter on cream paper, Lora headings, ink blue. The fonts are variable fonts under the SIL Open Font License from Fontsource, shipped with the UI and served under content-addressed names (`src/fonts.ts`); nothing is fetched from elsewhere. Only layout and behaviour are imitated from the platforms; the looks are original.

**Hooks.** Every module's part carries the module's name as its class, and its pieces are `module-piece`:

| Where | Hooks |
| --- | --- |
| space | `.space[data-composition][data-kind][data-modules]`, `.space-nav`, `.space-main`, `.space-header`, `.space-lead`, `.space-items`, `.space-trail`, `.space-aside` |
| items | `ol.items`, `li[data-state=selected][data-grouped]`, `article.item[data-kind][data-depth][data-state=focused]`, `.item-head`, `.item-side`, `.item-body`, `.item-foot`, `.text` (the markdown), `.focused`, `.up` |
| byline, heading | `.byline`, `.byline-avatar`, `.byline-name`, `.byline-handle`, `.byline-time` (a `time[datetime]`), `.pin`, `.heading` |
| reactions | `.reactions[data-show=count\|score]`, `.reaction[data-value][data-prop][aria-pressed]`, `.reaction-count`, `.reactions-score`, `.reaction-add`, `.reaction-open[aria-expanded]`, `.reaction-picker` |
| thread, repost | `.thread-link[data-count]`, `.thread-count`, `.replies`, `.replies-toggle[aria-expanded]`, `.reply-open`, `.thread-panel`, `.repost`, `.repost-open`, `.repost-menu`, `.quoted[data-bare]`, `.reposted-by` |
| media, embeds | `.media-image`, `.attachments[data-layout][data-count]`, `.attachment[data-type]` (`--media-shape`), `.video[data-state][data-muted]`, `.video-play`, `.video-sound`, `.video-time`, `.voice[data-state]`, `.voice-play`, `.voice-wave`, `.voice-bar[data-played]` (`--level`), `.voice-time`, `.voice-speed`, `.voice-recorder[data-state]`, `.carousel` (`--carousel-shape`), `.carousel-slide[data-current]`, `.carousel-step[data-step]`, `.carousel-dot[data-current]`, `.carousel-counter`, `.gallery-mark[data-mark]`, `.embeds`, `.embed[data-embed=game\|list]`, `.board`, `.cell[data-mark]` |
| composer | `form.composer[data-enter]`, `.composer-title`, `.editor[data-editor][data-language]`, `.composer-bar`, `.composer-count[data-state=near\|over]`, `.composer-submit` |
| places | `.spaces`, `.spaces-item[aria-current]`, `.channels`, `.channel[data-kind][aria-current]`, `.title`, `.title-name`, `.title-topic`, `.profile`, `.profile-banner`, `.profile-name`, `.profile-handle`, `.profile-bio`, `.following-button[data-state][aria-pressed]`, `.members`, `.members-group[data-role]`, `.member`, `.about`, `.sort`, `.sort-choice[aria-checked]`, `.stories`, `.story`, `dialog.story-viewer`, `.story-progress li[data-state]` |
| notes | `.tree`, `.tree-node[data-expanded][data-kind]`, `.tree-toggle[aria-expanded]`, `.tree-row`, `.tree-link[aria-current]`, `.page`, `.page-title`, `.document-body .cm-line[data-block][data-block-first][data-checked][data-block-placeholder]` (a block's type on each of its lines), `.block-check`, `.block-marker`, `.block-menu[data-view]`, `.block-menu-search`, `.block-menu-section`, `.block-menu-list`, `.blocks`, `.block`, `.links`, `.link`, `.tags`, `.tag`, `.backlink`, `table.table`, `figure.graph`, `.graph-node[data-state=orphan]`, `.graph-edge` |
| state | `.empty`, `.closed`, `.loading`, `.problem`, `.avatar[data-picture=none\|loading\|shown]` (`--avatar-hue`, `--avatar-size`), `.avatar-picture`, `.banner-picture` |
| pictures | `.picture-chooser[data-prop][data-state]`, `.picture-choose`, `.picture-remove`, `.picture-progress`, `.picture-failed`, `.crop-dialog`, `.crop-frame[data-round]`, `.space-picture[data-field]` |
| labels | `.label-pill[data-coloured]` (`--flair-bg`, `--flair-ink`), `.labels-row[data-label]`, `.label-swatch`, `.labels-open`, `.labels-menu`, `.byline-flair`, `.byline-tag` |
| tabs | `[data-dir=tabs]`, `.tabs`, `.tab[aria-selected]`, `[role=tabpanel][data-shown]` |

**Two kinds of custom CSS.** A viewer's **client theme** is how everything looks to them: one of the built-in ones (profile menu) or their own (**My theme**), kept in their prefs and applied to the page and inside every space. A space's **owner stylesheet** (its `style` prop) is how everyone sees that space. Each space is drawn in its own shadow root on a host inside a frame the page owns; the owner's sheet is adopted into that root only, the frame clips and contains it, and `src/owner-css.ts` removes anything that could fetch, add words to the page, or hide either by escaping. Inside a styled space the owner's sheet comes after the viewer's theme.

**The look editor** (Customise look, My theme) works on the live page and has three views.

- **Theme** is the default:
  - presets drawn as small pages
  - accent and base colour
  - light or dark
  - density and corners
  - font pairings shown in their fonts
  - a background: colour, gradient or pattern
  - motion

  Every change shows on the whole page at once.
- **Element** opens when you pick anything on the page:
  - a box diagram whose sides drag, and handles on the page itself for padding, margin and corners
  - fill, type, flex and grid layout, border, shadow, opacity and blend, each with previews

  Changes apply to this one element, to all like it (its hook), or to the tokens it uses. You can edit any state (hover, focus, pressed, selected), which is forced in the preview. **Use page**, or holding Alt, lets clicks reach the page.
- **CSS** is the stylesheet in interact's editor. Every control is an edit to it.

The colour picker has:

- an OKLCH or HSV area, with hue and alpha strips
- hex, RGB and OKLCH entry
- an eyedropper
- token and recent swatches
- the colour's gamut
- WCAG 2 and APCA contrast against what it's seen with

No control is a native colour picker, select or range input; each is a headless module in `public/style/controls/`. Undo and redo cover every view and survive a reload. **Publish** publishes; until then a draft is seen by its author only. What the policy drops is said on the control that set it, and listed with why in the CSS view.

## Programs

The page is one program among others (and the announcement program, `src/programs/announcer.ts`, and the onboarding program, `src/programs/onboarder.ts`, are others: a being whose key it holds, joining by an invite and acting with a token, as any outside bot would): everything it does is the same HTTP API with the same credential, the session cookie or a bearer token (`Authorization: Bearer …`) an account makes on its account page or through `tokens/make`, limited to some of its beings and to node rights or not (DECISIONS-PROVISIONAL Round 19). `test/parity.test.ts` drives a node with plain `fetch`.

## Accounts

The demo node also serves accounts. The account page is a site in the shell at the node's own address, `<origin>/account`, opened in a tab like any other (DECISIONS-PROVISIONAL Round 11 has how a login maps onto the core's principals, what was built and tested, and what's left for you). Every method works alongside the others and an account can have any number of them: passkeys, a key held only on the device, recovery codes, magic links, any OIDC provider (PKCE always), and invites with an expiry, a use limit and optional roles. None needs an email. The node is also an OpenID provider (`/.well-known/openid-configuration`). A new account's being is held by the node's own device, "this node"; the API answers for it only to a session holding that being.

Defaults (Round 12): signup is by invite only (`SIGNUPS=open` lets anyone in, with every method). A node with no owner prints a one-time **setup link** when it starts (`Set up this node: open …`); opening it asks only for a name and makes the owner's account. It has no time limit, and a newer one cancels it; once there's an owner there are none. An **invite link** works the same way: a name, and the account exists, with a key made in the browser without asking; a passkey, an email or a provider is offered afterwards. Invites are made on the account page (by any member, or the owner and admins with `INVITES=admins`, or only the owner with `INVITES=owner`) and from a space: **Invite people** in the bar over a server, chat, forum or vault you're an admin of, which also makes the newcomer a member. **Remove people** beside it opens the space's moderation: on Roomful, **Kick** (write and read revoked through the core, which decides who may) and **Ban** (that and the core's deny), each asking first. The node holds each account's key, and the account page says so. The shell's profile menu opens the account page in a tab, and the lock in the address bar links to it.

The operator talks to a running node through its socket (`ADMIN_SOCKET`, default `$XDG_RUNTIME_DIR/antisocial-network/admin-<port>.sock`):

```sh
nix develop -c bun run src/cli.ts admin setup-link            # a new setup link, while there's no owner
nix develop -c bun run src/cli.ts admin invite --uses 3 --days 2
```

Lifetimes and their sources are in `src/accounts/lifetimes.ts`.

**Node settings** (`<origin>/account/node`, for the owner and the admins the owner makes) cover sign-ups and who may invite, members (listed, made admins by the owner, removed: a removed member is signed out everywhere, can't sign in to that account again, and loses the roles their invites granted), invites (listed, revoked), email (SMTP host, port, TLS, credentials and sender, with a test email), the providers people sign in with (added, edited, removed, tested), the apps that sign in with the node, and the node's address and version. Changes take effect on the next request. They are kept with the accounts: on disk when the node runs with `--data`, otherwise in memory only (Round 17). The beings' keys aren't kept: after a restart an account signs in but its being can't act until the core keeps keys (CORE-FINDINGS 14).

Configured by environment: `ORIGIN`, `ACCOUNTS_PEPPER`, `SIGNUPS` (`invite` or `open`), `INVITES` (`members`, `admins` or `owner`), `ADMIN_SOCKET`, `OIDC_PROVIDERS`, `OIDC_CLIENTS`, `SMTP` (`host:port`), `SMTP_TLS` (`none`, `starttls`, `tls`), `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM`, `TRUST_PROXY` (see `src/accounts/hosted.ts` and `settings.ts`). Each one set there shows in node settings as set by the operator and can't be changed there. SMTP over STARTTLS or TLS checks the server's certificate against the runtime's trusted authorities, a server on this machine included; `NODE_EXTRA_CA_CERTS` adds a private one (Round 17). With mailpit from the dev shell:

```sh
nix develop -c mailpit --smtp 127.0.0.1:1025 --listen 127.0.0.1:8025 &
SMTP=127.0.0.1:1025 nix develop -c bun run start     # links arrive at http://127.0.0.1:8025
```

The tests run their own Dex, mailpit and Chromium (with its WebAuthn virtual authenticator) on free local ports.

## Scale

`SCALE.md` has the real platform sizes (with sources), how the prototype is driven at those sizes (`scripts/load.ts`, `scripts/bench.ts`), the numbers before and after this round, and what wasn't reached.

## Install

Every target runs the same release directory: the bundled server (`server.js`), the minified UI (`ui/`), and the core's backends (`native/`, `pkg/`). nix builds it from tracked files and the flake's inputs; nothing depends on sibling checkouts.

```sh
nix build .#release                  # the release directory
nix build                            # the same, wrapped with Bun: result/bin/antisocial-network relay …
nix build .#oci                      # the image for this machine's architecture (amd64 here)
nix build .#oci-aarch64-linux        # arm64, cross-built: Bun for arm64 and the core's native module cross-compiled
nix build .#launcher                 # the launcher, one executable (bun build --compile)
nix build .#checks.x86_64-linux.module   # the NixOS module in VMs
nix develop -c bun run package       # the release directory into dist/, from deps/
```

A target is **covered** only where it was run here.

| Target | Steps | Covered |
| --- | --- | --- |
| This machine, with nix | `nix develop -c bun run relay -- --data ./data/relay`, or `bun run start` for the demo | yes |
| NixOS server | import `nixosModules.relay`; `services.antisocial-relay = { enable = true; domain = "relay.example.org"; acmeEmail = "…"; memoryMax = "2G"; };` and `security.acme.acceptTerms = true;`. Without `domain`, the relay listens on `port` for your own proxy (`openFirewall` opens it) | yes, in a `nixosTest` (`nix/module-test.nix`): readiness, nginx with TLS at a domain, the memory limit, and the refusal of data from a newer version. ACME issuance itself isn't: no ACME server runs in the test, so nginx served the self-signed certificate the ACME module makes first. Importing the flake from another machine needs the inputs published |
| Any systemd Linux, through the launcher | `deploy/antisocial-relay.service` with `antisocial-launcher` and a `launcher.json` | partly: the compiled launcher ran as a `Type=notify` transient user unit (same properties), installed the real release from a local signed manifest, started the relay and reported ready. The unit file was checked with `systemd-analyze verify`, not installed |
| Docker with TLS (compose and Caddy) | `DOMAIN=relay.example.org docker compose -f deploy/compose.yaml up -d` | yes, on other ports with `DOMAIN=localhost` (Caddy's local CA): `/version` over HTTPS and pushes over `wss://` through Caddy. A public ACME certificate wasn't (no public domain here) |
| OCI image, amd64 | `docker run -d -p 8788:8788 -v relay-data:/data <image>:stable` | yes: loaded, served `/version` |
| OCI image, arm64 | the same on an arm64 host | built only: no arm64 machine or emulation here |
| Podman with auto-update | `deploy/antisocial-relay.container` (Quadlet) and `podman-auto-update.timer` | no: Podman isn't installed here |
| Fly.io | `deploy/fly.toml` | no: no account or `flyctl` here |
| Railway, Render, Kubernetes | the image with a persistent volume at `/data`, one instance, health check `/healthz` | no |
| macOS, Windows | a version archive per platform from CI (`scripts/archive.ts`), run by the launcher | no: not run on either. Windows archives carry only the WebAssembly backend |
| Static UI host | serve `ui/` | no (the UI's API is the demo server's; a UI talking to a remote relay isn't built) |

The relay answers `GET /version` and `GET /healthz`, and with `--data` keeps what it takes in the core's disk store, syncing after every batch before it answers anything after it; blobs are files beside it. A format-1 log from an earlier release is upgraded on open and kept beside it (`relay.log.v1`). At 200,000 messages it sat at 248 MB of RSS and restarted in 426 ms, against 1,256 MB and 4,242 ms before (DECISIONS-PROVISIONAL Round 17). Its memory still grows with what it serves (CORE-FINDINGS 18). Data from a newer version is refused with exit 78, which the units don't restart on.

`scripts/probe-relay.ts` checks a running relay from outside: `push N URL` and `count ID URL`.

Not done: a single executable for the node itself (the core's wrapper loads its backends by computed paths; CORE-FINDINGS 7), a native module outside nix's glibc (CORE-FINDINGS 8), and installers for macOS or Windows.

## Updates

- **Channels.** A release belongs to a channel: provisionally `stable` (tags `vX.Y.Z`) and `next` (`vX.Y.Z-…`). Images get the version tag and the channel's moving tag; the channel's manifest lists its versions and their archives.
- **The launcher** (`src/launcher/`) owns a node's versions side by side, each with its own Bun, and its data outside them. It checks the channel's manifest against every configured trust root (a minisign key; sigstore attestations through `gh attestation verify`; a hook for a release identity in the network, which nothing implements yet), checks the archive's hash and size, unpacks it beside the current version, switches, waits for the health check, and switches back if it fails, remembering the failed version. `run` checks the channel daily and on SIGHUP. Every kind of node is a command line to it. `test/launcher.test.ts` runs install, update, failed update and switch-back against a manifest served from local files and signed with a key made for the test.
- **Wire.** Devices and relays agree a protocol version with `hello` on every connection. A version 1 relay is recognised by the close code it answers `hello` with; any other close is a lost connection. Devices reconnect with backoff, subscribe again, catch up, and send again whatever the relay hadn't confirmed (`src/link.ts`; `test/reconnect.test.ts` kills a relay process and starts it again). `scripts/compat.ts` runs old and new both ways.
- **Data.** A log format changes over two releases: the first reads and appends to the new format, the release after makes it. So any version can be rolled back one release (`test/formats.test.ts`). An older log is upgraded on open after a copy is kept beside it; a format a version can't read is refused, untouched.
- **NixOS.** `system.autoUpgrade` with `--update-input`; the relay is `Type=notify`, ready only after its log is replayed.
- **Podman.** Run the image by its channel tag under Quadlet (`deploy/antisocial-relay.container`, `AutoUpdate=registry`) and enable `podman-auto-update.timer`: a moved tag is pulled and the container restarted, and rolled back if it doesn't start.
- **Docker, Fly and PaaS.** Pull the channel tag and recreate; none of them update by themselves.
- **Clients.** The UI's HTTP API has a version (`src/ui-api.ts`) that every request names; a server that doesn't speak it answers 426, and the page takes the server's build at once. Otherwise a new build is looked for when the app comes into view and hourly, and takes over the next time the app opens. Assets have content-addressed names, so a worker's cache holds exactly one build.
- **Releases.** `.github/workflows/release.yml` (written, never run): tests, version archives per platform with attestations, images per architecture under one tag, and the channel's manifest, signed with minisign and attested.

## Platforms

- **Verified here (Linux x64):** the server from source, the release directory, the nix package, the NixOS module in VMs, the amd64 image in Docker and behind Caddy, the launcher (compiled) under systemd, and the UI in headless Chromium. The click-through checks that the service worker is active, that it cached the app shell, that the manifest says `standalone`, and that a page told its API is too old reloads.
- **Built, not run:** the arm64 image and native module (cross-compiled; nothing here runs arm64).
- **Should work, not verified:** version archives with Bun on macOS and Windows; the UI in Firefox and Safari; installing the PWA on Android (Chrome) and iOS (Safari, Add to Home Screen).
- **Known gaps:**
  - The UI has no phone layout. At 390 px the tab strip and the space's columns overflow (`screenshots/98-phone-width.png`).
  - The manifest has no icons, so some browsers won't offer to install it.
  - Push notifications, background sync, and anything that keeps running while the app is closed would need native apps on iOS, or the web push permission flow elsewhere.
  - The core running in the browser as a full device (WebAssembly) isn't used yet; the browser is a view onto a server-side device.
