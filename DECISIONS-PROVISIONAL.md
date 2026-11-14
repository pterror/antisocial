# Provisional decisions

Choices made for this prototype only. They aren't decisions for the real project. Each line gives the choice, then what in the notes left it open.

- Build on the spike core (`~/git/exoplace/antisocial`) through its typed wrapper, not on a new core. The notes leave open whether the spike's architecture is the one to build on, and say building on it is how to find out.
- Chat, page, game and list are built at once, in one seed, with the same actions. The notes settle "together, none first" but not which things.
- Stack: Bun + TypeScript (strict, typescript-eslint strict-type-checked) because the core's wrapper and relay are TypeScript on Bun. The notes don't name a stack.
- All replicas (relay and four devices) run in one process and talk over real localhost WebSockets. The notes don't say how a prototype is deployed.
- Devices run server-side and the browser is a thin view onto one device at a time. The core isn't run in the browser. The notes don't say where clients run.
- A new relay protocol of my own (kind byte, request id, JSON header for scope, proof and heads, wire-form ops as the body) replaces the spike's `relay.ts` client. That client has no way to push only new ops or to wait for the relay to settle. The notes say nothing about transport.
- "A thing is in a place" is one `contains` relation for every container (chat, message, page, list). Posting creates a message born `in` the container and pins `contains` to it. The notes say every action works on everything but don't say what placement is.
- Placing an existing thing somewhere is a live (unpinned) `contains`. Messages are pinned. The notes don't distinguish the two.
- Everything made through `make` grants `read@related:contains`, so putting a thing somewhere shares it with that place's readers. The notes don't say whether sharing follows placement.
- The game is the spike's registered `game.tictactoe`, rendered by the host UI and not run as a guest through `guest.ts`. The notes list interactables but don't say how they're hosted.
- The list is a Loro list `items` of `{title, where}` in prop `doc`. `where` is a plain link and nothing is played. The notes list shared YouTube/Spotify/Deezer lists, and the surveys record contractual limits on mixed playback.
- A page is a `page` scope with a Loro text `body` and contained things. The UI saves an edit as a single splice. The notes say "GeoCities style" but don't define a page.
- Ids reach people through a directory the server holds out of band, standing in for links or QR codes. The spike notes say the first id has to come from outside.
- A device fetches as the persona selected in the UI, and "meet directly" reads as each device's first being. The notes say personas are separate but don't say how a device picks one for a read.
- Live updates reach the browser over server-sent events, and the UI re-fetches the view on each change. The notes don't cover UI transport.
- UI layout (device and persona pickers, a "held here" list, recursive thing cards, a generic inspector with post/put/grant under every thing). The notes leave UI open, and the user authorized these choices for the prototype.
- Nothing is sealed, there's no 3D space, wiki, whiteboard or AI, and nothing is shown at scale. These were left out because of the time limit. The notes list them but don't order them.

## Round 2

- Posting is one op: an item born `in` its container. The device sends it only if the core's `belongsIn` says it belongs. The notes settle no posting mechanism, and atomicity was the requirement.
- The relay protocol adds `items` (newest born-in items a reader may see), live forwarding of born-in items to a container's subscribers, blob push and fetch, and `peek` (a genesis for anyone with the id). The spike's relay has no way to discover or deliver born-in items. The notes don't cover transport.
- A pushing device names the item and the container it claims. The relay forwards only if the core says the item belongs, and only to subscribers who may read it. A wrong claim only misroutes a readable item. The notes don't cover routing.
- Every platform shape is the generic actions (`make` with `in`, `relate`, `grant`/`revoke`, `set`, `edit`, `change`, `attach`, `copy`, `verb`) plus generic views (`items`, `tally`, `score`, `chain`, `feed`, `backlinks`, `graph`, `table`, `mutual`). The notes say every action is built once and works on everything, but don't name the actions.
- New generic primitives: `copy` (templates), `change` (any Loro edit; ordered blocks), `attach` (images), born-in `in` on `make`, `until` on read access (stories). Relation names (`follows`, `reposts`, `links`, `tagged`, `pins`, `hides`) are plain inputs, not primitives. The notes leave the verb set open.
- Reactions, votes and poll answers are one shape, a `mark` item born in the target, counted once per author by `tally`. The notes don't say what a reaction is.
- Replies, comments and reactions need write on the thing replied to. Replies are opened to a named place's writers (`openTo`), never to the item replied to, because the core resolves a role chain only one hop past what an op pins. The notes don't settle who may reply.
- Moderation is `revoke` with `deny` (ban) plus a `hides` relation, which views leave out. The notes mention moderation but no mechanism.
- Read grants with `until` are made as ops right after the genesis and sent with it, because the core ignores `until` on genesis grants. The notes say only "ephemeral posts".
- A device waits out the current millisecond between items it makes, so its own items keep their order. The core orders born-in items by claimed time in ms, then id. The notes don't cover ordering.
- `copy` sets the copy's `order` to its copied children and doesn't copy history, roles or Loro documents. The notes say "templates" only.
- A container's `order` prop (a plain list, or a Loro movable list `ids`) orders the items it names first. The notes don't cover ordering of blocks or pins.
- Wiki-links are `links` relations between ids. Names are resolved only at the edge (the markdown adapter), never used as identity. The notes say nothing about link resolution.
- Personal notes are a vault no one else reads, not a separate mode. This follows the notes ("groups can be anything").
- Adapters are one interface: `translate(source, into)` gives generic action steps plus typed losses (`dropped` or `import-only`), and `apply` performs them. The notes don't mention adapters.
- Only the markdown-folder import is built. ActivityPub, AT Protocol, Matrix, IRC/XMPP and platform export archives are next steps, not stubs, because of time.

## Round 3

- Each shape gets a UI that imitates the familiar layout and interaction of its kind of app: a timeline (compose box, thread page, repost/quote menu, likes, `n`/`j`/`k`/`l`/`r`), a chat app (server rail, channels, grouped messages, hover reactions, threads in a side panel, member list, Enter to send, Esc, Alt+↑/↓), DMs, a forum (votes, hot/new/top, nested collapsible comments), an image feed with stories, profiles with follow, and a notes app (page tree, block editor, links, backlinks, table, graph). It uses no real product names, logos or brand colours. The user asked for familiar UIs; the notes leave UI open.
- Preact (with JSX) for the UI, bundled by Bun at server start. The notes don't name a UI stack.
- Apps are routes in one shell (`#/home`, `#/chat/...`, `#/forum/...`, `#/photos`, `#/notes/...`, `#/profile/...`), with a device and persona switcher and the raw inspector behind a toggle. The notes don't say how apps are reached.
- Which app shows a thing is chosen by its kind (`place.server`, `place.chat`, `community`, `gallery`, `stories`, `vault`), and a being points at its own places with props (`posts`, `follows`, `stories`, `gallery`, `notes`). The notes don't say how a person's places are found.
- The server offers named generic projections (`/api/project?fn=items|feed|chain|backlinks|held|mutual|graph`) and a blob endpoint, not per-app endpoints. The notes don't cover client APIs.
- Props from the core are decoded once into typed shapes (`src/kinds.ts`), and product views render only from those. The tic-tac-toe board string becomes a nine-cell tuple there. The user asked for this.
- A like is a mark with `like` 1 (unlike is 0), a vote is `vote` ±1 (0 to clear), a reaction is `react` with an emoji (empty to clear). The notes don't define them.
- "Hot" in the forum is score decayed by age. The notes don't define ranking.
- Switching device switches the persona in the same step. The notes don't cover UI state.
- Avatars are initials on a colour picked from the being's id. Handles are a short form of the id, because names aren't unique. The notes don't cover display identity.
- The headless click-through (`bun run browse`, Chromium from the flake) is part of the repo. The user asked for a browser check.

## Round 4

- The cast is a friend group: Priya ("priya ✿", @pri.ya) and her OC Wren ("wren 🕯️", @lighthousegirl) on one phone, Tomek (@tomek_ponds), Dae ("dae ✏️", @daedraws365), and Gloria Mendes (@gloria.mendes58), who only knows Wren's page. Spaces are named the way such a group would name them ("group chat (do not leave)", "pond people 🐸" with #games-n-stuff and #🎶-music, "frogposting"). The user asked for real-sounding names; the notes leave them open. Tests that build their own small networks still use plain fixture names.
- A being's handle is a prop it sets on itself, shown as @handle. It isn't identity, which is still the id; handles aren't unique and nothing resolves them. The notes don't cover handles.
- Seeded and imported posts carry `published`, the time their author claims, and views show it where present. The core can't make an op claim an earlier time than when it's made. Op time is also only a claim, so `published` is no less trustworthy. The notes don't cover dates.
- Directory entries carry a stable `key` for code and tests, separate from the display name.
- The notes graph is one vault's: every page under it at any depth, orphans included. Links between them are drawn; links leaving the vault are counted per page (↗n) and not drawn. Layout is a small deterministic force simulation. The user asked for the fix; the notes don't cover graphs.
- The shell is a browser on the device: tabs (horizontal or vertical, set in the profile menu and remembered per viewer), an address bar with suggestions from open tabs, history and known sites, back/forward/reload per tab, a new-tab page, an "unreachable" page for unknown addresses, and a profile button holding the personas on this device, your other devices, and settings. The user asked for this; the notes leave UI open.
- Each app is a site at a made-up domain: murmur.social (timeline and profiles), porch.chat (chat and DMs), thicket.forum, glimpse.photos, loam.notes. Every view has a URL parsed in one place. A link to another site opens a new tab; middle- or Ctrl-click opens a background tab.
- Each device has its own browser (tabs and history); switching device switches browsers. Browser state is in memory only.
- Keys: Ctrl+T, Ctrl+W, Ctrl+Tab, Ctrl+Shift+Tab, Ctrl+L, Ctrl+Shift+PageUp/PageDown (move tab), Alt+←/→. In headless Chromium all of them reach the page. A real browser keeps Ctrl+T, Ctrl+W, Ctrl+Tab and Ctrl+N for itself and doesn't let pages intercept them. I haven't verified which ones on each browser, so no alternative bindings are added yet.
- Tabs are dragged with pointer events, not HTML drag-and-drop: the dragged tab follows the pointer, the others slide aside by transforms, and on release it settles into its slot (FLIP). Tabs grow in and shrink out. All of it is off under prefers-reduced-motion. The user asked for it.

## Round 5

- Interact's packages are `link:` dependencies on the checkout at `~/git/interact` (`file:` fails: Bun can't resolve their internal `workspace:*` ranges). Their CodeMirror and lezer peers are installed here at the versions interact pins, and the UI bundle resolves every `@codemirror/*`, `@lezer/*` and `@pterror/*` import from this project, so a page has one copy (two copies of `@codemirror/state` break CodeMirror). tsconfig `paths` does the same for types. The user asked to build on interact; how it is installed is mine.
- Every composer (forum post and comment, notes block, timeline post, reply and quote, chat and thread message) is interact's `textEditor` over a draft its component holds, with the markdown grammar (`GFM` + `htmlInMarkdown`) and the composed Look, history, overtype and markdown paste. Stored text is the markdown source; the core is unchanged. Posts, comments and messages are drawn by interact's `reader` with the same grammar, Look and text class (`.md`). The user asked for this.
- The HTML policy for markdown keeps a fixed list of phrasing and block elements, drops classes, styles and handlers, and keeps only `http(s):`, `mailto:` and same-origin URLs. The notes don't cover rich text.
- Commands are one registry (`public/commands.ts`): id, label, category and default keys, declared once; what a command does is provided at runtime by whatever is on screen (`useCommand`), and it applies only while something provides it. Keybinds, the cheatsheet, the settings page and the palette all read it. The user asked for one registry.
- One `keybinds()` instance listens in the capture phase on the window, so registry keys (Enter to send, Ctrl+B) reach it before the focused editor's own keymap; a command that doesn't apply leaves the key alone. Rebindings are interact's `bindingStore` in localStorage (`antisocial:keys`), per viewer. Commands are silenced while the settings page records a key.
- Enter sends in chat and makes a new block in notes; elsewhere Enter is a new line and Ctrl+Enter posts. Formatting keys act on the focused editor.
- Reserved shortcuts: Firefox marks Ctrl+T, Ctrl+W, Ctrl+N and Ctrl+Shift+P `reserved="true"` (browser-sets.inc). Chromium's reserved list wasn't read; Ctrl+Tab is believed reserved. Fallback defaults: new tab Alt+N, close tab Alt+W, next/previous tab Alt+PageDown/PageUp. The palette is Ctrl+K (Ctrl+Shift+P is reserved in Firefox).
- The keyboard settings page is `about:keys`, opened from the profile menu or the palette. The cheatsheet opens on `?` (and interact's hold or double-tap of Ctrl). The user asked for both; where they live is mine.
- The command palette is built here from list's modules as interact's design.md plans it (a combobox over the commands, opened by a bound command), with the `textValue` and `filtered` pieces it says list lacks written in the prototype. It lists commands that apply now, filtered by every word of the query.

## Round 6

The user asked for headless, modular platforms, headless UI with good HTML, custom CSS of two kinds, and a visual CSS editor, and agreed the requirements. The designs below are mine, made for the prototype; each is open for the user to decide otherwise.

- A platform is a composition: an ordered list of module entries, each a module name with typed options (`src/composition.ts`). Six presets (timeline, profile, server, DMs, forum, photos, notes) replace the six apps. The notes don't define platforms at all.
- Module boundaries: `spaces`, `channels`, `title`, `profile`, `feed`, `sort`, `composer`, `byline`, `heading`, `reactions`, `thread`, `repost`, `media`, `embeds`, `pins`, `members`, `about`, `stories`, `tree`, `blocks`, `links`, `table`, `graph`. An item's own text isn't a module (an item without it isn't the item). Roles, moderation, membership-as-management and identity aren't modules yet: they're the next round's, and slot in as entries with space or item parts.
- How modules compose: each gives parts for named regions (space: `nav`, `header`, `lead`, `items`, `trail`, `aside`; item: `head`, `side`, `body`, `foot`) and optionally a `target` (the container the space shows). They share only a context (target, focused item, order, open panel, `Item` to draw nested items). A module's region can be overridden in its options where that varies by platform (`composer.region`, `reactions.region`).
- Where a composition lives: a space's `composition` prop (any JSON prop, so the core judges who may set it); a person's patch over any space in their own `prefs` thing (a `prefs` kind, read only by them, found from their being's `prefs` prop). Presets live in code, as data. The user asked for composition as data in the core where it can be.
- A patch is `remove` (module names) then `add` (entries that replace the same module or come last). Order within the space's own list is kept.
- Sites keep their made-up domains; a site is a mapping from URL to a preset and a space. URLs are unchanged.
- Each space is drawn in its own shadow root, on a host element inside a frame element the page owns. Reasons: selectors in an owner's sheet then can't reach the browser chrome, other spaces, or the page's tools; the frame (`contain: layout paint; overflow: clip; isolation: isolate`) makes `position: fixed` resolve against it, clips painting, and keeps `z-index` inside it. The host is separate from the frame because `:host` rules with `!important` beat the page's own; the click-through found this when `:host { position: fixed !important }` covered the browser with the host as the frame. `@scope` was rejected (it doesn't stop a sheet's other rules reaching outside it); an iframe was rejected (each space would need its own document, bundle and event plumbing; the frame gets the same containment).
- Owner CSS policy (`src/owner-css.ts`, parsed with `@lezer/css`, and the browser's own parse checked again): no `@import`, `@font-face` or any function that takes a URL or image (`url`, `image`, `image-set`, `cross-fade`, `element`, `src`, `paint`), no `attr()`; no backslash escapes; no non-empty strings except in font and grid-area properties and custom properties; text-drawing properties (`content`, `quotes`, list markers, `hyphenate-character`, `text-emphasis`, `text-overflow`) may use no strings and no `var()`. Only `@media`, `@supports`, `@container`, `@layer`, `@keyframes` are kept. No external URLs at all: nothing was decided to allow any, so none are.
- Spoofing: an owner can make their own space look like anything inside its box, including fake buttons; that's what owner styling is. They can't paint outside it, cover the chrome or the bar above the space, or add words. The bar (outside the shadow root) names who styled the space and offers to show it without their style.
- Cascade inside a space: base sheet, then the viewer's client theme, then the owner's sheet; owner wins inside their space. The viewer can turn the owner's sheet off per visit. Which should win by default is the user's call; this is the order MySpace-style pages need.
- The client theme is a whole stylesheet (not only tokens), unsanitised because only its author sees it, kept in their prefs. Three built-ins (Daylight, Night, Moss) only replace tokens.
- Who may customise a space's look: the UI offers it to its owner (the being that made it, or the being itself). The core allows any writer of a space to set `style` or `composition`; see findings.
- Markup: semantic elements throughout (`article`, `header`, `nav`, `aside`, `main`, `menu`, `dialog`, `time datetime`, `ol role=feed`, `figure`, `table` with `caption` and `scope`), state as `aria-*` and `data-state`, glyphs drawn by CSS rather than markup where they are decoration. Hooks are the module's name and `module-piece` classes; no utility classes remain.
- The style editor: picking selects a hook (an element's first class), not one element, so a change reaches every element of that kind, and every one is outlined. The source text is the one truth: visual edits are CodeMirror transactions on the source view (via interact's `textEditor`, which hands them on as edits), so undo covers both and nothing can disagree. Only top-level rules are edited visually; nested and at-rules stay in source. Autosave 700 ms after the last change. The preview runs the sanitised sheet, so the owner sees what others will.
- Prior art drawn on, from what I know of them, not from a fresh survey this round: browser devtools' rules panels (computed values beside declared, a picker that highlights, editing that writes source); VisBug (hover labels naming what you'd pick, direct manipulation on the live page); Figma and Webflow property panels (labels you drag to scrub numbers, class-scoped styling that reaches every element of a class); Utopia and Onlook (visual edits as edits to real code, kept in sync both ways). No product's UI was copied.
- `interact`'s editor hosts CSS: `textEditor` and `grammarLanguage` take any lezer grammar, and a Look with class-only rules highlights it. `@lezer/css` 1.3.0 is a new dependency.
- Not done this round: `list` for the tab strip, member and channel lists, pickers and address-bar suggestions. The tab strip keeps its own drag (pointer-following, FLIP settle, reduced motion); list's `drag` shows drop marks rather than following the pointer, so adopting it would lose that animation unless list grows a pointer-following presentation.

## Round 7: ops

The user asked for performance at the real scale of these platforms, zero-friction installs, auto-updates and cross-platform clients, each at full strength, with self-hosted, local-first and hosted all supported, not chosen between. The choices below are mine, made for the prototype. Each is open for the user to decide otherwise. Measurements and sources are in `SCALE.md`.

- Scale is tested with load generators that make worlds the way the generic actions do and push them to a real relay (`scripts/load.ts`), and a bench that times the HTTP API's answers (`scripts/bench.ts`). Sizes come from cited platform figures. Nothing is extrapolated in the tables; what wasn't run is listed as not reached.
- A container's items are paged by cursor, newest first. The cursor is the last item id of the page before, and is opaque to the client. Paging goes through a new projection (`page`), a `things` endpoint for the drawn ids, and `after` on the relay's `items`. A jump to a cursor the device doesn't hold fetches that item first.
- The UI windows a feed of one container's own items in time order (newest or oldest first) with interact list's modules: `cursorPages` over `page`, `measuredRows`, `viewport` (and a from-the-bottom adapter of the same shape for chat), `visibleRanks`, `windowing`, `sizer`. Rows are positioned and measured with a ResizeObserver in Preact rather than interact's `render`, because items are Preact components inside a shadow root. Ranked orders (hot, top) and merged feeds (the home timeline) are drawn whole, as before. Grouping consecutive messages and j/k selection aren't carried into the windowed list yet. The scroll box (`.items-scroll`, 70vh) is one new rule in `space.css`. This touches Round 6's `Feed` module only at its entry: it chooses windowed or whole.
- A view's `contains` lists at most the newest 200 things, with `more: true` when there are more. Notes pages with more than 200 blocks would show the last 200; nothing in the seed is that large.
- A device keeps a catalogue of what it holds: things by kind, and how many held things relate to each thing, by relation, with their sources. It's built in one pass and dropped on any change. It replaces scans of every held scope per viewed thing (`refsTo`, `backlinks`, `held`). This is a stopgap for indexes the core already has but doesn't offer; see CORE-FINDINGS.
- `Here.held` (in `/api/devices`) is now a count per kind, not every held thing named; the UI never read the list.
- Subscriptions no longer list every held scope. That made fetching n items cost n × held. The relay may now resend a pinned scope the device holds, which changes nothing.
- Two ways to run a node: `relay` (a relay alone, keeping what it takes in a log file) and `demo` (the in-memory demo with its UI). Self-hosted, hosted and local all run the same `relay`. A local-first device storing its own replica isn't built; devices are in memory.
- The relay's store is an append-only log of what it took (framed wire ops and blobs) with a format version, replayed at start, with no fsync. Chosen because it's the core's own form and needs no database. A crash can lose the newest records. A torn last record is cut off on open.
- Protocol versions: `hello` agrees the lower of both versions. Version 1 peers are detected by the connection closing on `hello`. From version 2 on, unknown kinds get `unsupported` and unknown header fields are ignored. A field whose meaning a peer must not miss (`after`) is used only once both agree a version that has it.
- Data versions: an older log is upgraded on open after a copy is kept beside it. A newer one is refused and untouched. Downgrading means running the old version on the copy.
- Release form: a directory (bundled server, UI, the core's backends beside it), run by Bun. The nix package and the OCI image wrap that directory; the image is built by nix `dockerTools`, so building it needs no registry. The image's default command is a relay with its data at `/data`. The image carries `io.containers.autoupdate=registry` for Podman.
- Server updates are left to each platform's own mechanism (NixOS flake inputs and `system.autoUpgrade`, Podman auto-update, pull and recreate). No self-updater is built: one needs a release channel and a signing key, and who signs and where releases live is the user's decision.
- Client updates: a service worker whose bytes change with each build (version plus a hash of the UI files). A new build takes over on the next launch and the page announces it. The app shell is cached and the API never is. The manifest is `standalone` with no icons; making icons is a design task left open.
- Cross-platform clients: the PWA is the client on every OS for now. Native shells (for iOS background work, push, or share targets) aren't built. What was verified is listed in the README under Platforms.

## Round 8 — modules per interact's rules

The user asked that every module follow the rules in `~/git/interact/docs/design.md` (lines 5-19): the module set open, each module declaring the narrow shapes it uses and being handed them by the app, answers that may come late or out of order, opaque keys. Shadow roots stay (consistent with interact). Everything below marked *provisional* is mine, for the user to confirm.

What changed:

- `src/composition.ts` knows no module. An entry is a module name and its options as undecoded JSON; compositions, patches, `patched` and the presets are unchanged as data (stored compositions and prefs patches read as before).
- Each module is its own file in `public/space/modules/`, owning its options type, its decoder (with `public/space/options.ts`, a decoding helper library, not a shape), and a `…Needs` interface of what it uses: functions (`shown: () => Thing | null`, `linkTo: (item) => string`, `drawItem`) and small records of functions (`order: { get, set }`, `panel: { get, set }`). It returns parts for regions; its region comes from its own options where they have one (composer, reactions), so the renderer special-cases nothing.
- `public/space/space.tsx` draws parts into regions and items with their item parts; it knows no module. `public/space/compose.tsx` loads a composition through a table (unknown names and bad options are problems, left out), lets the first module with a `target` choose what the space shows, holds the view's own state (chosen order, open panel), and makes each module.
- `public/space/modules.tsx` is the name→module table the app assembles at its edge, and the only place modules are wired: for each name, its decoder and which app values (and which other entries' decoded options) it is handed. Modules never see it or import each other.
- Couplings that went through the shared context are now wiring in the table: `feed`'s order (its own, or the chosen one when the composition has `sort`); `thread`'s reply order (top when `sort` is present) and Enter (from `composer`); `composer`'s target and its compose key (from `feed`'s `source` and `keys`); `feed`'s like key and `media`'s double-click (from `reactions`, through `oneValue`, which `reactions` exports). `pins` draws its own mark in the item's head instead of `byline` asking whether `pins` is present; the mark moved from inside the byline to beside it.
- The windowed list (`public/space/windowed.tsx`) is drawn by interact's `render` with `flowMount` and facets `content` (each row a Preact root), `place`, `measure`, `posInSet` (set size −1 until the list's end is read), `mark` for selection (`data-state=selected`) and grouping (`data-grouped`), and `reveal`; `move` over `cursorPages.step` gives j/k, and the selected key is kept drawn through `windowing`'s `keep`. Item fetches apply only the answer to the latest question.
- Test: `test/composition-modules.test.tsx` defines a module outside every existing file, extends the table, loads it from stored JSON and makes it. The click-through checks that chat rows are placed by `render` and that a message right after one by the same author is grouped.

Options left open (the rules don't settle them):

1. **Where cross-module wiring lives.** *Provisional: in the app's table, which reads other entries' decoded options by their definition (`of(Sort)`).* (a) As now: adding a module never touches another, but a module that should affect an existing one (a new kind of sort) is a change to that one's wiring line. (b) Wiring as data in the stored composition (`feed.order: { from: "sort" }`): compositions say how modules connect, at the cost of a vocabulary of connections the app must still interpret. (c) Only app-owned values (cells), never another entry's options: no lookups at all, but every connection becomes a cell the app owns, and defaults (sort's first choice) need another rule.
2. **Data access.** Modules still read and write through `public/api.ts` (`useThing`, `useProjection`, `act`) with a `Session` handed to them, rather than being handed narrow read and act functions. (a) Keep: least code, but every module depends on the API client's shape. (b) Hand each module the reads it uses (`thing(id, depth) → later Thing`, `act(action) → later Outcome`): matches the rules fully; costs a hook-shaped parameter per read and a rewrite of every module's data access.
3. **Commands.** Command ids and default keys are one registry (`public/commands.ts`). A module with a new command edits it. (a) Keep: one list for the cheatsheet, palette and settings. (b) Each module declares its commands and the app collects them at the edge, as it does modules.
4. **The whole (unwindowed) feed** (ranked orders, merged timelines) still draws and selects in Preact with its own j/k. (a) Keep. (b) Draw it with the same interact modules over `arrayList`/`arrayStep`, so both lists behave alike.
5. **j/k in windowed lists** is wired, but no preset has a windowed feed with `keys: true` (timeline's feed is merged, so whole). Whether chat or profile lists get keys is a UX choice.
6. **Problems** from loading a composition (unknown module, bad options) are computed and not shown, as before. Where to show them is a UI decision.
7. **Selection when its item is removed**: interact's held keys (`design.md` "Held keys", line 55) move a key inside the edit that removes it, but `cursorPages` has no `hold` (`packages/list/src/cursor-pages.js`, typedef `CursorPages`, lines 28-39), so the selection can name a removed item until moved. (a) Accept. (b) Ask for `hold` on `cursorPages` in interact (not changed here).

What in interact didn't fit as is:

- **Grouping.** interact's grouping is `withHeaders` and `groupMount` (`docs/design.md` lines 142-156; `packages/list/src/with-headers.js` line 12: `groupOf: (key) => G`, `headerOf: (group) => K`): a group is a property of each key, with a header row and a `role=group` element, and a group's keys must come together. Chat grouping is a relation between neighbours (same author as the message above, within 5 minutes), with no header; its "group" isn't a function of one key. So it is a `mark` facet over a Test that compares a key with the key at the next rank, re-applied when ranks or items change.
- **Bottom-up placement.** `place` sets only `style.top` (`packages/list/src/place.js` line 36). A chat counts ranks from the bottom, so `windowed.tsx` hands `place` a layout that converts (`fromTop`) rather than placing from the bottom itself. It fits through that adapter; nothing in interact changed.

## Round 9 — commands and data through the app

The user directed that Round 8's two remaining breaks of interact's rules be closed: the central command registry, and modules calling `public/api.ts` with a `Session`. Behaviour and UI are unchanged. Everything marked *provisional* is mine, for the user to confirm.

What changed:

- **Commands.** Each module declares the commands it brings as data (`feedCommands`, `composerCommands`, `channelsCommands`, `threadCommands`, `storiesCommands`; `browserCommands` in `browser.tsx`, `keyCommands` in `keyui.tsx`, `editorCommands` in `text/editor.tsx`). The app collects them by hand (`MODULE_COMMANDS` in `public/space/modules.tsx`, `APP_COMMANDS` in `public/app-commands.ts`) and makes one command set from them (`commandSet` in `public/commands.ts`, made in `main.tsx`). Keybinds, the cheatsheet, the settings page and the palette take that set as a parameter. Modules provide what a command does through a `provide` function the app hands them (`public/use-command.ts` has the hooks). Round 5's "one registry" is now this collected set: still one list for every key UI, but no module's commands live in another's file.
- **Data.** Each module declares the reads and acts it uses as functions in its `…Needs`: `thing(id, depth) → later Thing`, `held(kind, depth) → later Thing[]`, `items`, `followed`, `backlinks`, `graph`, `page(container, after, n)`, `things(ids, depth)`, `blob(item, prop) → url`, `act(action) → later Outcome`, `me() → being id`, and `changes(listener) → stop` for when answers may be out of date. The app implements them once per session (`world(s)` in `api.ts`) and hands each module the ones it declares (`modules.tsx`). `public/space/read.ts` is a hook library over any such read (`useRead`): it asks again on each change and drops an answer to a question that has since been replaced. Navigation (`go`) is handed in too. The editor and `Writer` take their command shape (`EditorCommands`: `provide`, `keysOf`) as a prop.
- The pure functions over a thing's view (`textOf`, `titleOf`, `marked`, `when`, …) moved from `api.ts` to `public/things.ts`, a helper library like `options.ts`.
- Tests: `test/module-shapes.test.tsx` adds a command from a module defined in the test and finds it in the real palette; checks that two declarations of one command must agree; and draws `links` against fakes of its declared shapes (no Session, no `api.ts`), answering an older question after a newer one, and checks only the newer answer is shown and that its act goes through the handed `act`. These run on `happy-dom`, a new dev dependency.

Options left open (the rules don't settle them):

1. **Act shape.** *Provisional: `act(action: Action) → later Outcome`, the core's generic action vocabulary (`src/actions.ts`).* (a) As now: one shape for every module; modules still build core actions (with `src/inputs.ts`). (b) Narrow verbs per module (`mark(item, prop, value)`, `say(into, text, access)`): modules stop depending on the core's action types; costs an adapter per verb in the app and a wider wiring table.
2. **Read granularity.** *Provisional: one function per projection a module uses (`held`, `backlinks`, …).* (a) As now. (b) A generic `project(fn, args)` shape: fewer declarations, but modules name server projections as strings again.
3. **Change notices.** *Provisional: one `changes` per module, firing on any change the device hears, so every read re-asks.* (a) As now: same as before this round. (b) A watch per question (`watch(id, depth)`): fewer re-asks at scale; needs per-thing notices from the server.
4. **A command two modules bring** (`panel.close`, from `thread` and `stories`). *Provisional: each declares it; the set keeps one, and declarations that differ throw when the app starts.* (a) As now. (b) The first declaration wins silently. (c) Different ids per module: changes key settings people may have saved.
5. **Where a module's commands are collected.** *Provisional: a hand-written list beside the table (`MODULE_COMMANDS`).* (a) As now: wiring a module is two lines in one file. (b) A `commands` field on each table entry: one line, but the table's type grows and commands of modules not in any composition still need listing for the settings page.
6. **Order in the cheatsheet and settings** now follows collection order (browser, palette and cheatsheet, modules, editor); before, it was the registry's order. Which order people see is a UI choice.
7. **The view's data types.** Modules import the `Thing` type and `things.ts` helpers rather than each declaring the item fields it reads. Declaring per module matches "two modules each declare it" more strictly; it costs a type per module over the view's large shape.

What still doesn't follow the rules:

- **Keys read.** `beingsIn` (`things.ts`) tells beings from other principals by reading the id (`@`, `key:`); `handle` (`common.tsx`) shows a short form of an id; `hueOf` (`common.tsx`) colours an avatar from an id's characters. Fixing them needs the view to say what a principal is and a colour that isn't derived from the key, which are server and UI decisions.

## Round 10 — installing and updating

The user directed the installation and auto-update fixes that don't wait on the core's storage engine, with the user's SillyTavern install-and-update design as prior art: GitHub releases, a signed manifest per channel, archives per platform, versions side by side with a health check and switch-back, data outside versions, service units, TLS by ACME and behind a proxy, a launcher that owns versions and ships Bun in each. Everything below marked *provisional* is mine, for the user to confirm.

What changed:

- **Hermetic build.** The core and interact are flake inputs built inside nix (the core's native module and WebAssembly), and the release directory is a derivation. Neither repository has a remote with the revisions used (the core has no remote; interact's `list-gaps` isn't pushed), so the inputs are `git+file` URLs to the local checkouts, pinned in `flake.lock`: the core at `master` (005f877, the revision CORE-FINDINGS measured; the `storage` branch is another agent's), interact at `list-gaps` (81546cb). Builds elsewhere (CI, a VPS importing the flake) need both published. The dev shell puts them in `deps/`; interact is copied rather than linked, since its packages import CodeMirror by bare name, which resolves from where a file really is. `bunfig.toml` limits `bun test` to `test/`. The node_modules derivation is fixed-output, so its hash changes with `bun.lock`.
- **Reconnecting devices** (`src/link.ts`, a module of its own: it declares `LinkNeeds`, what it tells the device). Backoff from 100 ms doubling to 10 s with jitter (*provisional*). Every connection says `hello` again. Sends are kept until a later `sync` is answered and sent again on the next connection; questions are re-asked, or rejected if the new connection agreed an older version than the question was built for. After a reconnect the device subscribes again and catches up each subscribed scope (a pull since its heads) and each listed container (its newest items): one round trip each, which at many subscriptions is a reconnect storm a batched pull would avoid (CORE-FINDINGS 6).
- **Version 1 detection** is the close code a version 1 relay answers `hello` with (1008, policy violation, which is what it sends for any unknown kind); any other close is a lost connection and is retried, never a downgrade. Residual: a proxy that closes with 1008 on `hello` is taken as version 1 until the next connection. Without TLS an on-path attacker can still forge that close.
- **The flaky click-through.** Cause: the composer cleared its draft through its `value` prop when the send's answer arrived. Text typed after Enter was appended to the already-sent text in the editor; when the late clear arrived, the controlled editor (`public/text/editor.tsx`) took echoes of edits made before the clear as values from outside and reset to them, dropping characters. Whether it failed depended on whether the answer landed while the next message was being typed, so it failed sometimes on 7dc6ea3 too. Fix: the text is taken out of the field as an edit of the field when it's sent (`public/space/draft.ts`, `Writer`'s `Drafts`), and put back before anything typed since if the send fails. Every send site uses it (composer and its title, replies, the thread panel, quotes, a list's add field). The click-through now holds the send's answer back while the next message is typed, so the case runs every time. *Provisional:* the clear is in the editor's undo history, so undo brings the sent text back.
- **Data formats over two releases.** The store takes per-format codecs; a release reads and appends to every format it has a codec for, makes logs in `writes`, and upgrades older ones to it. A format change is: release A adds the codec, release B makes it `writes` with the upgrade. No real format 2 exists; the test defines one. `/version` reports `data: { writes, reads }` (was `data: { format }`).
- **Memory.** A relay refuses to start when `150 MB + 13 KB × (log bytes / 570)` exceeds the smaller of its cgroup limit and MemAvailable (total memory off Linux), and exits 78; the units don't restart on 78. 13 KB per op is SCALE.md's serving RSS; replay alone measured 6.4 KB per op here (60k ops), and the log 570 bytes per op. `--skip-memory-check` overrides. *Stopgap* until the core's on-disk store; nothing checks memory while the relay runs.
- **Readiness.** The relay tells systemd it's ready after replay, through `systemd-notify --pid` (Bun has no Unix datagram socket), so units need `NotifyAccess=all`. Under the launcher, the launcher reports ready after the node's health check and hides `NOTIFY_SOCKET` from the node.
- **NixOS module:** `Type=notify`, `network-online.target`, `domain` (nginx with ACME, websockets proxied, 80 and 443 opened), `acmeEmail`, `memoryMax`, `startTimeout` (15 min, *provisional*). Accepting the ACME terms stays the operator's (`security.acme.acceptTerms`).
- **The launcher** (`src/launcher/`), in TypeScript compiled by `bun build --compile` into one executable per platform (*provisional*; the SillyTavern design has Rust. This keeps one language and toolchain, and the launcher doesn't load the core, so CORE-FINDINGS 7 doesn't apply). Layout under its root: `versions/<v>/` (Bun and the release directory), `current`, `previous`, `failed` pointers replaced by rename, `data/`. Default root per platform (XDG data dir, `~/Library/Application Support`, `%LOCALAPPDATA%`) or `--root`/`ANTISOCIAL_HOME`. It keeps two versions and prunes the rest. A version that failed its health check isn't installed again until a newer one appears. `run` checks daily and on SIGHUP (*provisional*: on by default in `launcher.json`'s `checkEvery`; null turns it off). A node that exits by itself ends the launcher, so the service manager restarts both. It runs any node command (`args`), so relay, demo and later kinds are the same to it.
- **Trust roots, all at once.** A launcher has a list of roots and every one must accept (*provisional*; a threshold or any-of are the alternatives); no roots means nothing is trusted. Roots: `minisign` (keys), `sigstore` (`gh attestation verify --repo`, on the manifest and each archive; needs `gh` on the node), `release-identity` (a command run on each file: the hook for a release identity in the network, which isn't built). Minisign verification is implemented here (`src/launcher/minisign.ts`), prehashed and legacy signatures, trusted comment checked. Tests use a key generated per run; no key is committed.
- **Manifest** (`src/launcher/manifest.ts`, *provisional* shape): channel, versions newest first, each with protocol range, data `reads`/`writes`, and an archive per `<platform>-<arch>` with URL (relative to the manifest), SHA-256 and size. Signature beside it at `<url>.minisig`.
- **Channels and tags.** *Provisional names:* `stable` (tags `vX.Y.Z`) and `next` (`vX.Y.Z-…`). Images get `<version>` and the channel's moving tag over both architectures, plus `<version>-amd64`/`-arm64`. A channel's manifest lives as an asset of a release named `channel-<name>`, replaced by each release (*provisional*; GitHub Pages or the network itself are the alternatives).
- **Service worker.** Looks for a new build on focus, when the page becomes visible, and hourly (*provisional* interval). Assets are content-addressed (`/app.<hash>.js` and the stylesheets; the page itself under `/index.<hash>.html` for the worker to cache as `/`). The worker's three placeholders are filled everywhere; before, only the first occurrence of `__BUILD__` was replaced, which was in its comment, so every build's cache had the same name.
- **UI API version** (`src/ui-api.ts`): every request names `api` in its query (an EventSource or `<img>` can't set headers); none means 1; outside the server's range is 426 with the range. The page then takes the waiting or newly found worker and reloads, or reloads if there is none. *Provisional:* it reloads at once, which loses an unsent draft; a safer point would need a UI decision.
- **Multi-arch.** The native module is built per architecture with `buildRustPackage` (cross-compiled for arm64), images per architecture with `dockerTools`; nixpkgs' Bun for arm64 needs its completion step dropped when cross-built. The multi-arch tag is made in CI with `docker manifest`; not made here (no registry).
- **Deploy files** in `deploy/`: compose with Caddy, `fly.toml` (one machine, a volume, `/healthz`, never auto-stopped), a systemd unit running the launcher, a Quadlet with `AutoUpdate=registry`. The Quadlet names `ghcr.io/<owner>/…`: the owner is unknown.
- **CI** (`.github/workflows/release.yml`), written and linted with actionlint, never run: tests (including the click-through and the NixOS test), archives for linux-x64/arm64, darwin-arm64/x64 and win32-x64 (Windows wasm-only: there's no Windows native build), Bun per platform checked against Bun's published sums, images, attestations, the release, and the signed channel manifest (secret `MINISIGN_SECRET_KEY`).

Left for the user:

1. Who signs releases, how keys rotate, and what happens on compromise; which trust roots a node uses by default; whether every root must agree (as now), any one, or a threshold.
2. Channel names, cadence, and where a channel's manifest lives.
3. Whether auto-update is on by default for each kind of node.
4. Where to publish the core and interact, so the flake inputs (and CI) work off this machine.
5. The support window for old relay protocol and UI API versions, and for old log formats.
6. When a page that must update reloads (now: at once), and whether undo should bring back a sent message.
7. Code signing for macOS and Windows binaries (costs money); without it, the launcher and archives warn or are blocked on those systems.
8. The registry namespace for images.
9. A UI for a page told to update, for a relay that refused to start, and for "an update is ready" beyond the existing notice.

## Round 11 — accounts

The user asked for OAuth, OIDC, PKCE, magic links, invites, expiry, and signups that don't need an email, every method at full strength alongside the others. Everything below marked *provisional* is mine, for the user to confirm.

### How a login maps onto the core (written before building)

What the core settles (spike core 005f877):

- A principal is an Ed25519 key, nothing more (`keys.rs`). A being is a scope; a key acts as it only if the being grants it `self`. A second device is a second key granted `self`. `delegate` lets one being act for another (`via`, history shows "priya (via app)"), and read on its behalf. Grants take `until`, judged by each op's own time; `revoke` affects ops made after it; `cancel` stops ops made concurrently; a ban is `revoke *` with `deny`.
- Nothing in the core knows about logins. The relay authorizes nothing by account: every read carries a proof signed by a key (`proveSession`) and every write is a signed op. So **a relay needs no accounts at all**; a person with keys reads and writes through any relay that will carry their ops.
- A key's secret lives inside a `World`. The wrapper can make a key (`newKey`) and sign with it, but can't import a secret, export one, or sign with a signer outside the World (CORE-FINDINGS 9).
- Sealed content is opened by a being's box key. Whoever holds it reads.

So a login is never a principal. It's how a node decides to use keys it holds for someone, or to give them node services. Where the being's key lives is what decides who can act and read, and there are three places it can be. They aren't alternatives; one account can have beings in each, and the person moves between them.

1. **Hosted custody.** The node's own device holds the being's key, and a sign-in lets the person use it through the node. This is what the prototype's browser-as-a-view needs today, since the browser runs no core. The operator can act as the being and read everything sealed to it, whatever method was used to sign in. A session is node state; ending it is node-local and immediate.
2. **A delegated key per session.** At sign-in the node makes a fresh key and the being grants it `self` with `until` set to the session's end; signing out is a `revoke`. Gains: history says which session acted, every replica enforces the end and the revocation, and expiry is the core's (an `act` grant, so the known "expiry ignored at create" finding doesn't apply). Costs: one or two ops on the being's scope per sign-in, readable by everyone who can read the being (friends and every relay learn how often and when someone signs in); being histories grow with logins, which at billions of sign-ins a day is billions of ops on being scopes, so it needs checkpoints; and while the node holds the being's own key too, it protects nothing against the node. `self` is the whole identity, so the session key could also grant itself more (there's no "self except admin": CORE-FINDINGS 10). *Not built.*
3. **Local-first.** The key is made on the person's device and never leaves it; the node knows only public keys. Signing in to a node is then only for what the node itself offers (storage quota, rate limits, notification mail, being findable there), and the relay checks proofs regardless. Only the person's devices read sealed data. A recovery code here is naturally another key granted `self` and kept on paper, which the core already supports, except that a key can't be rebuilt from a code (CORE-FINDINGS 9). Needs the core running in the browser (the wasm backend exists; the prototype doesn't use it). *Not built.*

Third-party apps signing in with the node (the node as provider) map the same way: the token an app gets is node-local, good for what the node does for it. If an app should act in the world for the person, its in-world counterpart is the app's own key granted `delegate` by the being, with `until`, so history shows "priya (via app)" and any replica stops it after a revoke. Only the token side is built.

Who can read sealed data, by method, under custody (1): the operator always. Beyond that, whoever can pass the method: a passkey or a device key, only who holds the device; recovery codes, whoever holds the paper; a magic link, whoever controls the mailbox, which includes the mail provider; an external OIDC provider, the provider itself, which can sign in as the person by issuing a token for them; an invite, nobody new for existing accounts (an invite only makes a new account). Under local-first (3), sign-in methods read nothing; only key holders do.

What signing up without an email still shows the admin, with any method: IP addresses and when every request comes, the user agent, which beings an account acts as and everything posted through custody. With a passkey: the credential's public key, its signature counter, the transports the browser reports, and whether it's backed up (synced). The prototype asks for no attestation and stores no AAGUID, so it doesn't learn the authenticator's make. With a device key: a public key. What the person loses: recovery. The admin can't tell them from a stranger, so a lost passkey, cleared site data or lost codes with no other method linked is a lost account. Mitigations are more than one method: a second passkey, recovery codes, a device key on another device.

Questions the model doesn't settle, with what each option costs:

- **Which of 1-3 a node offers by default.** All three can run together; the prototype builds 1 because the browser runs no core. Making 3 work needs the core in the browser and key import/export.
- **Whether a session should be a core key (2).** Cost above. The alternative, node sessions only, makes revocation node-local: fine under custody, meaningless under local-first, where there's nothing for the node to revoke.
- **What an account is.** *Provisional:* a node-local record, opaque id, holding methods and the beings it may act as. The core has no account; making one a being (an account being whose delegates are its personas) would put account structure in shared history, visible to readers, which contradicts personas being unlinkable by default.

### Building on it

What's built (`src/accounts/`, each module declaring the narrow shapes it uses, handed them in `http.ts`):

- **Accounts and sessions** (`accounts.ts`, `store.ts`). An account is a node-local record with an opaque id, its methods, the beings it may act as, and an epoch. Methods are found by claims (a credential id, a key's thumbprint, an issuer and subject, an address, a code's keyed digest); a claim belongs to at most one account. Sessions are opaque 256-bit tokens kept as digests, with an absolute end (30 days), an idle end (14 days) and the account's epoch. "Sign out everywhere" raises the epoch, which ends every session and every provider token in one write. Linking and unlinking need a sign-in within 15 minutes; the last method can't be unlinked; unlinking a method ends the sessions it made. *Lifetimes provisional.*
- **Invites**: a link with an expiry, a use limit (1 for single-use), optional role grants (`role@scope`, each with its own `until`), revocable by whoever made it. Using one is one atomic step (live, then counted); a signup that fails after counting gives the use back. The grants are made as the inviter's being when the invite is used, through the node's device, so they need the inviter to hold admin then; a grant the core refuses is reported, and the account is still made. `SIGNUPS=invite` closes signup to anyone without one. *Provisional:* open by default.
- **Signup without email**: a passkey, a key held only on the device, or both, with recovery codes added from the account page. Nothing asks for a name beyond the being's name, which is the being's own prop as before.
- **Device key** (`device-key.ts`): ECDSA P-256 made by WebCrypto with the private half not extractable, kept in IndexedDB; signs `antisocial device key v1\n<origin>\n<challenge>`. *Provisional* text and curve (P-256 because every browser's WebCrypto has it; Ed25519 isn't in all of them).
- **Recovery codes** (`recovery.ts`): ten 80-bit Crockford base32 codes, HMAC'd under the node's pepper, each taken atomically on use. New codes replace the old set.
- **Passkeys** (`passkeys.ts`, @simplewebauthn/server 13): discoverable credentials, user verification required, no attestation, AAGUID not kept.
- **OIDC/OAuth client** (`oidc-client.ts`, oauth4webapi 3): any provider by discovery, configured in `OIDC_PROVIDERS`. PKCE S256 always, `state` taken once and bound to the browser by a cookie, `nonce` checked, RFC 9207 `iss` checked. Accounts are found only by issuer and subject. *Provisional:* an email a provider reports is never used to find or link an account, since that's how account takeover through a provider that doesn't verify addresses happens.
- **Magic links** (`magic.ts`, `smtp.ts`): 256-bit tokens in the URL's fragment (never sent to the server by the browser, so not in logs or `Referer`), spent by a POST from the page, 15 minutes, once. The same answer for any address; 3 per address per 15 minutes and the client's general limit, silently. *Provisional:* not bound to the browser that asked, so a link asked for on a laptop works on a phone.
- **The node as a provider** (`provider.ts`): discovery, JWKS, authorize with a consent page, token, userinfo, revocation. ES256 ID tokens, pairwise subjects, no other claims. Clients are configured in `OIDC_CLIENTS`.
- **Using the node's beings** (`hosted.ts`, `src/http.ts`): the node has a device of its own, "this node", connected to the relay like the others; signup makes the account's being on it. The existing API answers for that device only to a session whose account holds the named being. The demo's four devices stay as they were, without accounts.
- **The page** (`public/account/`, served at `/account`): sign in with a passkey, a provider, an email link, this device's key, or a recovery code; create an account by any of them; list, add and remove methods; make an invite; sign out here or everywhere. *Provisional UI*, in the plain sign-in-card shape real platforms use. It isn't one of the shell's sites, and the shell doesn't look through "this node": both are UI decisions left open.

Security properties tested (`test/accounts.test.ts`, `oidc.test.ts`, `magic.test.ts`, `provider.test.ts`, `passkeys.test.ts`):

- expired: device-key challenges, sessions (absolute and idle), invites, OIDC flows, magic links, provider codes and access tokens
- replayed: device-key challenges, recovery codes, magic links, OIDC callbacks (and a flow cookie copied to another browser), passkey assertions, provider codes (a second use revokes the token the first gave)
- revoked: invites, sessions by sign-out and sign-out-everywhere (a copied cookie too), provider tokens by RFC 7009 and by sign-out-everywhere, a passkey and a device key after unlinking (and the device key's sessions with it)
- wrong state: an OIDC callback with a made-up state, in another browser, or after the flow expired
- tampered: device-key signatures, signatures made for another origin, OIDC codes, magic-link tokens, passkey client data
- CSRF: account requests without the node's `Origin`, from another origin, or not JSON; the consent POST from another origin
- enumeration: magic-link requests answer the same for known and unknown addresses; sign-in failures are all "not recognised"
- rate limits: recovery codes (429 after five), magic links per address (three sent of ten)
- the provider: PKCE required and `plain` refused, unregistered redirect URIs and unknown clients never redirected to, a wrong verifier, a code exchanged by another client, a wrong client secret, pairwise subjects differing between apps
- linking: a key or provider account already linked elsewhere is refused; unlinking needs a recent sign-in; the last method stays
- the hosted device: only a session holding the being may use it

External services, all local: Dex 2.46 (nix `dex-oidc`) as the OIDC provider; mailpit 1.33 as the SMTP sink; Chromium's WebAuthn virtual authenticator (CTAP2, internal, resident keys, UV) for passkeys. Both are in the dev shell.

Specs followed: OAuth 2.1 (draft-ietf-oauth-v2-1: PKCE for every client, exact redirect matching, one-time codes, no implicit grant); RFC 7636 (PKCE); RFC 9207 (`iss`); RFC 7009 (revocation); RFC 7638 (thumbprints); OpenID Connect Core 1.0 (§2 ID token checks, §3.1.2.1 nonce, §5.7 iss+sub as the only stable identifier, §8.1 pairwise subjects) and Discovery 1.0; WebAuthn Level 3 (§6.1.1 signature counters, §7 ceremonies); OWASP cheat sheets for sessions (opaque high-entropy ids, regenerated at sign-in, absolute and idle ends, server-side invalidation), authentication (generic failures), forgot password (same answer for any address, single-use expiring tokens), CSRF (origin verification plus SameSite), and the OWASP guidance on OAuth (state, PKCE, exact redirects).

Scale. Every account operation is a lookup or conditional write by key (`store.ts`), never a scan, so it maps onto a sharded key-value store; a request with a session costs two reads (session, account). Sign-out everywhere is one write whatever the number of sessions. What isn't scaled, and wasn't measured: the store is one process's memory, so a restart loses every account (as the demo loses its world); rate limits are per process; the provider's signing key is made at start. A real node needs a shared store and limiter and a kept, rotated key. No load numbers were taken this round.

Decisions for the user:

1. Which key placements (custody, a key per session, local-first) a node offers, and the default. Only custody is built.
2. Whether signups are open or by invite by default, and how the first invite on an invite-only node is made (only through the store now; there's no operator command).
3. Lifetimes: sessions (30 days, idle 14), recent sign-in for changing methods (15 minutes), magic links (15), invites (7 days by default on the page), provider codes (1 minute) and access tokens (10).
4. Whether an email reported by a provider may ever link accounts (now: never).
5. Whether magic links should only work in the browser that asked (now: any).
6. What the provider releases beyond a pairwise `sub` (now: nothing), whether consent is remembered (now: asked every time), refresh tokens, and dynamic client registration (none built).
7. Where sign-in lives in the UI: a page at `/account` now, outside the shell. Whether the shell gets a site for it, whether the profile menu shows accounts, and whether the shell looks through "this node".
8. The session cookie's name. On HTTPS it should be `__Host-`-prefixed; the demo runs on plain `http://localhost`, where that prefix can't be set, so it isn't.
9. Whether signing in with a recovery code should require adding a new method before anything else.

Not done:

- A key per session (placement 2) and local-first keys (placement 3); see the analysis.
- An app signing in with the node getting a delegated key in the world (`delegate`), as the analysis describes.
- Account deletion, renaming, a list of sessions to end one by one, RP-initiated or back-channel logout, refresh tokens.
- Rate limits on the OIDC start and callback and on the provider's token endpoint (only `/account/api/*` POSTs are limited).
- Persistence of accounts, a shared limiter, signing-key rotation.
- A passkey with a wrong origin or RP ID and a counter that goes back weren't tested: Chromium won't make the first, and the virtual authenticator's counter can't be wound back. The checks are the library's (`expectedOrigin`, `expectedRPID`, counter).
- The browse click-through doesn't visit `/account`; the passkey test drives that page in Chromium instead.


Measured against the spike core at `~/git/exoplace/antisocial` (005f877), native backend. Nothing in the core was changed; each item says what it would take.

1. **No cursor in item listings.** `newestIn(container, n)` lists only from the newest, so page k costs a listing of k×page items: 9 ms for 100k items and 108 ms for 1M on the relay, on every deep page. The fix is `newestIn(container, n, after?: item)`, from the per-container index the core keeps; with an order-statistic index, also `rank(item)` and a count, which interact's `KeysAt`/`Locate`/`count` need for scrollbars and jumps.
2. **No reverse relations or kind index offered.** The core keeps a reverse index of relations (findings round 10) but the API has no "what relates to X". The prototype scanned every held scope per thing shown: 90.7 s for a 3,000-page tree, and no finish in 600 s at 10,000. It now builds a catalogue in one pass per change, which costs O(held) after every change (1.6 s for the tree at 10k, 7.6 s at 50k). The fix is `relatedTo(scope, rel?)`, `countRelatedTo(scope, rel)` and `heldOfKind(kind)` from indexes kept as ops arrive.
3. **Counts aren't possible past one fetch.** Likes, votes and reactions are marks born in the target, tallied by whoever holds them. A device holding the newest 200 of 100,000 likes shows 200. A count either needs every mark (100k ops at about 450 bytes is 45 MB for one post) or an aggregate the reader trusts. The core has checkpoints (trusted state) and Loro counters, but neither is a deduplicated per-author tally. Which trust model counts use is a decision for the user. The core would then need either a checkpointed tally or a verifiable count.
4. **Memory per op.** The relay holds everything in memory at about 13 KB of RSS per op: 1.3 GB for 100k messages, 12.9 GB for 1M. One big server's history (millions to billions of messages) can't be held. The core needs an on-disk store, with a bounded in-memory working set, behind the same API.
5. **Fan-out cost per subscriber.** Forwarding one item costs about 59 µs per subscriber (5,000 and 10,000 sockets), mostly `serveSinceWire` checking that subscriber's proof and serialising again. For a public container, every subscriber gets the same bytes. Serialising once and checking access once per class of reader (anyone, `read@X`) would make the per-subscriber cost a socket write.
6. **No batched pull over the relay.** The core has `pullMany` (findings round 14), but this relay protocol pulls one scope per round trip. A 50k-page vault takes 83 s to fetch: one pull per linked page. That's this prototype's protocol, not the core, so it's next for the prototype rather than a core change, but it needs the core's `pullMany` exposed in the wrapper (it isn't in `bindings/index.ts`).
7. **The wrapper can't be compiled into one executable.** `bindings/index.ts` loads its backends by computed paths (`createRequire(import.meta.url)("./native/antisocial.node")`, `import(new URL(\`./\${dir}/antisocial_wasm.js\`, import.meta.url).href)`), which `bun build --compile` can't embed. The compiled binary fails with "the wasm backend isn't built". Static import specifiers, or a way to pass the backend in, would allow a single-file executable. The prototype ships a directory instead.
8. **The native module links to nix store paths** (glibc 2.44, libgcc_s). It loads in the nix package and the OCI image, which carry those paths, but not on a non-nix Linux host, where the wrapper falls back to WebAssembly. Portable builds (manylinux-style, or static) would be needed for native speed outside nix.
9. **No way to bring a key in or take one out.** A key's secret lives inside a `World`: `newKey` makes one, and nothing imports a secret, exports one, or signs with a signer outside the World. So a key held on a person's own device (a browser's non-extractable WebCrypto key, a hardware key) can be granted `self`, but nothing can sign ops with it; a recovery code can't be rebuilt into the key it stands for; and a being's keys can't move between devices (findings round 6 already notes the box key has to be shared out of band). Local-first accounts (Round 11, placement 3) need one of: `importKey(secret)`/`exportKey(key)` on the wrapper, or a signer interface (`sign(bytes) → later signature`) the World calls for a key it doesn't hold, which would also let an external authenticator sign.
10. **`self` is all or nothing.** A key granted `self` acts as the being in every way, including granting more keys `self` and revoking the others. A key per session (Round 11, placement 2) or per app would want `self` limited to some verbs or scopes, so a stolen session key can't take over the being. The core would need either roles narrower than `self` that still make a key act as the being (`self` with a verb or scope list), or delegation (`via`) used for sessions, which today shows a second being in history rather than the same one.
11. **Passkeys can't sign ops.** A WebAuthn assertion signs `authenticatorData ‖ SHA-256(clientDataJSON)` with P-256 (usually), not an op's canonical bytes with Ed25519. Letting a passkey act directly in the world would need ops that carry a WebAuthn assertion as their signature (the challenge being the op's hash), checked by the core alongside Ed25519. Without that, a passkey only ever unlocks a key someone holds (the node, under custody).
12. **Expiry at create** (already known on the `storage` branch: `until` on genesis grants is ignored). Round 11 doesn't depend on it: invite grants and their `until` are `act` grants made after the scope exists.
13. **No way to ask whether a being may do something.** The core judges an op when it's made or received, but offers no "may `being` do `verb` on `scope`". Round 12's space invites need it when the invite is made (only an admin of the space may invite), so the prototype reads `state(scope).roles[being]` for `admin` directly (`holdsAdmin` in `src/http.ts`). That sees only a direct grant: admin held through another principal (`mod@server`, `read@related:contains`) is missed, and it reimplements a sliver of the core's rule outside it. The grants are judged by the core again when the invite is used, so nothing is granted that the core refuses. The fix is `may(being, scope, verb) → boolean` on the wrapper, from the access state the core already keeps per op.
14. **No search index.** Search (Round 13) runs on a stand-in in the prototype (`src/search.ts`): an inverted index per device, refreshed on change by comparing every held scope's heads and re-deriving containment from `newestIn` per container, so each change costs O(held), and a query intersects posting sets in memory and checks `canRead` per hit. None of that holds at 10B+ items. What the core index needs to offer so the stand-in can be dropped, as the shape the prototype already calls (`search(reader, query) → later answer`):
    - **Query:** `text` (words, every one required, the last a prefix while typing), filters `from` (authors), `in` (containers at any depth: a hit in a post in a community is `in` the community), `has` (`link`, `image`, `embed`), `mentions` (beings, resolved from `@handle` in text), `kinds`, `before`/`after` (the item's claimed time), `sort` (`relevance`, `newest`, `oldest`, `top`), `n`, and an opaque `cursor`.
    - **Answer:** hits in order, each with its id, kind, the containers it's in (nearest first, as far as the reader may know them), a snippet around the first match, and its sort key; `next`, a cursor, or none at the end. A cursor stays valid across concurrent inserts (keyset on the sort key and id, never an offset).
    - **Per-reader visibility inside the index**, not after it: a reader's query must not cost what they can't read. That means postings partitioned or tagged by read principal (`*`, `read@scope`, a being, `read@tree:…`), with a reader's principal set expanded once per query, and the same per-class sharing CORE-FINDINGS 5 asks for in fan-out. A revoke or a ban (`deny`) takes effect at the next query, as `canRead` does now; sealed content is indexed only on a replica that can open it, for its own readers.
    - **Incremental from ops:** indexed as ops apply (a genesis adds a document; a text edit or a `set` of a searched prop replaces it; containment comes from the item's birth container and `contains` relations, which the core already knows at apply time), so no change ever costs O(held). Deletions and hides (`hides` relations) remove a hit from containers that hide it.
    - **Ranking inputs:** term frequency and document length, recency, and for `top` the item's tally (which needs CORE-FINDINGS 3's trusted counts at scale).
    - **Sharding at 10B+:** by container tree (most queries are `in` a server, community or vault, so a query touches one shard), with global queries (the Rummage engine, a timeline's Explore) fanned out to shards and merged by sort key, each shard's cursor carried inside the opaque one. Postings compressed per shard; a relay holding only some shards answers only for them.

15. **Items made in the same millisecond have no defined order.** A container lists items by (op time in ms, id) (`replica.rs` `listed_as`), so two messages made within one millisecond list by their ids, in an order nobody chose; the seed did this and Roomful drew a reply above what it answered. A per-device sequence after the time (as a snowflake carries) would order them as their author made them. The seed now spaces its ops by a millisecond.
16. **Spaces have no short stable id.** Addresses carry 43-character keys (`roomful.chat/channels/<key>/<key>`). A short id derived from the key (a prefix) would mean reading keys, which interact's rules forbid; a per-device alias table would differ between devices, so a shared link would break. Real platforms give each thing a short id at creation (Discord's 18-digit snowflakes). The core could do the same (a short id in the genesis op, unique per relay or per creator), or the user may choose an alias scheme.

On the `storage` branch (6d151de, Round 17), findings 1 and 2 are answered: `newestIn` takes a cursor, `positionIn`, `itemAt` and `countIn` give rank and count, and `relatedTo` and `heldOfKind` come from the core's indexes. The prototype uses them. `pullMany` and `serveManyWire` (finding 6) are in the wrapper now; the relay protocol doesn't use them yet. Findings 14 to 18 were found making a node durable on that revision, and 19 removing members.

14. **Keys aren't kept by a world on disk.** `World.openDisk` keeps ops, heads and indexes, but a key made by `newKey` lives only in the replica's memory (`principals` in `held.rs`). After a restart the node's own device ("this node") can't act as any being it made, so an account kept on disk can sign in but not post. Acting with a key the world doesn't hold also panics in the core (`held.rs:247`, "holds no key for …") and aborts the process instead of returning an error. The prototype's API checks that the device holds the being first (`readerFrom`), so no request reaches the panic. The exact change: `openDisk` keeps the keys `newKey` makes in its directory, durable on `sync` (or `exportKey`/`importKey`, finding 9, so the host keeps them); and acting with an unheld key returns an error.
15. **No listing of the kinds held.** `heldOfKind(kind)` needs the kind. `/api/devices` counts what a device holds by kind, so it passes over every held scope (`heldByKind` in `src/views.ts`). The change: `heldKinds() → { kind, count }[]`, from the kinds index the core keeps as lists keyed by (kind, time, id), with counts from its weights.
16. **Blobs are in memory on a world on disk.** The native `openDisk` hands the replica `MemoryBlobs` (round 26's "not done"). The relay keeps blobs as files (`store.ts`) and gives a kept one back to the core with `takeBlob` before `serveBlob` judges a request, so the core's access rule still decides. But every blob received or served since start stays in memory. The change: `openDisk` keeps blobs under its directory, or takes a blob store from the host; failing that, a `dropBlob(hash)`.
17. **A world can't be closed.** There's no `close`: a directory stays locked ("is open elsewhere") until its process ends, so a relay can't be stopped and opened again within one process. The tests restart relays as processes. The change: `World.close()`, which syncs, releases the lock, closes its files, and refuses every later call.
18. **Memory still grows with what's served.** Measured on one relay over the disk store: 220 MB RSS after taking 50,000 messages, and 1,083 MB after one reader paged through all of them, about 18 KB per item served. The states and ops the replica works out stay in memory with no bound. The change: a bounded cache of states and ops in a replica on disk, dropping and working out again from the store.
19. **A role revoked to nothing stays listed.** After a principal's last role on a scope is revoked, `state(scope).roles` still has it, with an empty list, so the spaces' member lists filter it (`beingsIn`). The change: drop the entry, or document that an empty list means none.

## Round 12 — account defaults

The user set the defaults by the use case (a friend group's private world: intensely personal, small groups, multiaccounting, "nothing is forced one way or another, account linking included") and by zero friction, with lifetimes from NIST and OWASP. The coordinator then added: the setup link has no time limit, and invites are made from the thing being joined. Everything below marked *provisional* is mine or the coordinator's, for the user to confirm.

### What each default is, and where it came from

| Default | Value | From |
| --- | --- | --- |
| Signup | invite only; `SIGNUPS=open` lets anyone in, every method at full strength | the user: a private world is joined by invitation |
| Joining by an invite | a name, then a working account; the key is made in the browser without asking (a device key) | the user: zero friction |
| The first account | a setup link printed at start while there's no owner; one at a time, a new one cancels the last; single-use; makes the owner | the user; *provisional, the coordinator:* no time limit, since only someone who can read the node's output sees it |
| Operator commands | `antisocial-network admin setup-link`, `admin invite [--uses] [--days]`, through a Unix socket (0600) | the user asked for the command; the socket is *provisional* (accounts are in the node's memory, so a separate command can only reach them through the running node) |
| Who may invite to the node | any member; `INVITES=owner` for only the owner | *provisional, the coordinator:* it's a friend group |
| Who may invite to a space | whoever holds `admin` on it, as the core requires to grant | the coordinator; see finding 13 |
| What a space invite grants | `read` and `write` on the space, as the inviter, when it's used | *provisional:* what the demo's servers, chats, forums and vaults give their members |
| Invite expiry | 7 days unless the maker says; single-use unless the maker says | *provisional:* 7 days is Discord's default invite expiry; single-use is mine (Discord's default is unlimited uses) |
| Key placement | the node holds the key (custody, Round 11 placement 1); the page says so | the user: local-first is intended, not built (below) |
| Email from a provider | never finds or links an account; linking is by hand, signed in | the user; OpenID Connect Core 1.0 §5.7 (only `iss` + `sub` identify an end-user; `email` isn't unique or stable) and the OIDC spec's note that `email_verified` depends on the provider's own process; account takeover through a provider that asserts unverified or reassigned addresses is the known attack (the 2023 "nOAuth" Microsoft Entra case) |
| Session, absolute | 30 days | NIST SP 800-63B-4 §2.1.3: at AAL1 reauthentication SHOULD be no more than 30 days |
| Session, idle | none shorter than the session | NIST SP 800-63B-4 §2.1.3: at AAL1 an inactivity timeout MAY be applied but isn't required. *Decision for the user:* OWASP Session Management ("Idle Timeout") says every session should have one, 15-30 minutes for low-risk applications. That would sign a friend out after half an hour away, which no social platform does |
| Recent sign-in to add or remove a method | 10 minutes (was 15) | NIST SP 800-63B-4 §4.1.2.1 requires authentication before binding another authenticator and OWASP asks for reauthentication after high-risk events, neither with a time; 10 minutes is NIST's binding-code validity (§4.1.2.2) |
| Magic link | 10 minutes (was 15), once | NIST SP 800-63B-4 §3.1.3.2: an out-of-band authentication is invalid unless completed within 10 minutes, and its secret is accepted once. NIST doesn't allow email as out-of-band (§3.1.3.1), so this is the nearest limit, not a sanction; OWASP Forgot Password gives no number ("single use and expire after an appropriate period") |
| Provider codes, access tokens | 1 minute, 10 minutes (unchanged) | RFC 6749 §4.1.2 (code at most 10 minutes RECOMMENDED) |
| Device-key and passkey challenges, OIDC flows | 5 and 10 minutes (unchanged) | no source sets these; they bound one ceremony |

The risk level taken is NIST's AAL1 (*provisional*). Under custody the operator reads everything sealed anyway, which caps what a stronger session policy buys; AAL2 would be 24 hours and 1 hour idle (§2.2.3).

### Key placement: intended and blocking

Intended default: local-first (Round 11, placement 3). The key is made on the person's device, never leaves it, and the operator can't read what's sealed to them; in a friend group the operator is one of the friends. With zero friction the browser makes the key without asking, as the device key already is.

What blocks it, all in the core, all queued: importing and exporting a key, or a signer the World calls for a key it doesn't hold (CORE-FINDINGS 9); the core running in the browser (the WebAssembly backend exists, the prototype doesn't use it); and passkeys signing ops (finding 11). Until then the node holds the key, and the account page and the join form say: "This node holds your key. Whoever runs it can act as you and read anything sealed to you."

### What was built

- `src/accounts/lifetimes.ts`: every lifetime, with its source. The method modules take theirs from it.
- Owner and setup link in the store (`owner`, `putSetup`, `claimSetup`, `releaseSetup`, each one step for a store's conditional write). A signup by the setup link claims ownership before making the account and gives it back if the account can't be made.
- `src/accounts/admin.ts`: the operator's socket and the `admin` command. The demo prints the setup link to stdout at start, which is where the launcher's stdout, the systemd journal, `docker logs` and a NixOS unit's journal take it from.
- Invites carry what they're to (`to`, a space's name, shown when the link is opened) and may be made by the operator (`by: null`, granting nothing). `invite/about` says whether one is live and what it's to; `invite/accept` uses one for an account that already exists. An invite opened in a browser whose key already has an account here is accepted by that account.
- `/api/invite` (the demo's API): an invite to a space, by its admin, through the account invites, so one link makes the account if needed and grants membership. The grants are made through whichever device on the node holds the inviter.
- The account page: a join form (a name) for invite and setup links, an accept button when signed in, "invite-only" in place of the signup form, the custody line, the invite form only for those who may. Its sections were never really hidden (`display: grid` beat `[hidden]`); they are now.
- The shell: "Account and sign-in" in the profile menu links to `/account`; "Invite people" in the bar over a space you're an admin of, with a link to copy and how long it lasts, as Discord's server invite.

### Tested

- `test/defaults.test.ts`: invite-only refusal by default, open signup; the setup link makes the owner with a name only, works once, is cancelled by a newer one, still works after a year, and is gone once there's an owner; node invite policy both ways; the operator's socket (mode 0600, setup link, 409 after an owner, invites granting nothing); space invites (a member who isn't admin refused, the admin's link makes an account that holds read and write and can fetch the server, an existing account accepts another space's invite, expiry at the default); lifetimes at their ends (recent sign-in, the session's absolute end).
- `test/linking.test.ts`: all 25 pairs of signed-in method × linked method (passkey, device key, email, provider, recovery codes), each followed by signing in with the linked method alone into the same account; and an email reported verified by Dex neither finds nor links the account with that address, while linking that provider account by hand does. Passkeys there are a software authenticator (`test/soft-passkey.ts`); the Chromium passkey tests remain.
- The click-through: "Invite people" on the server, the profile menu's link to `/account` (invite-only shown), the printed setup link making the owner and refused once used, and the server invite opened in a fresh browser making a working account with a name.

### Not done, or left for the user

1. **The install paths don't run a node with accounts.** The launcher, the systemd unit, the image and the NixOS module all run `relay`, which has no accounts (Round 11: "a relay needs no accounts at all"); only `demo` serves `/account`. So the setup link is printed by the node kind that serves accounts, to stdout, which each of those paths captures, but none of them runs that kind today. Whether an installed node serves accounts (and the UI), which command it is, and where its accounts are kept are the user's: accounts are in memory, so every restart is a node with no owner and a new setup link, and every account is lost.
2. Idle timeout: NIST AAL1 (none) or OWASP (15-30 minutes). And whether AAL1 is the right level.
3. Linking two accounts that both exist (each with its own methods) isn't linking a method: a method already in another account is refused. Whether two accounts can be joined, switched between, or linked without merging (multiaccounting) is a model decision.
4. Multiaccounting in one browser: a browser has one device key, so a second invite opened there goes to the account that key has. A second account in the same browser needs a passkey, an email or a provider, or a key per account, which is a UI decision.
5. A newcomer by a space invite gets membership, but the shell doesn't look through "this node" (Round 11, decision 7), so they can't see the space in the shell yet.
6. Space invites can't be listed or revoked from the shell; they can be through `/account/api/invite/revoke` only by an account holding the inviter, which demo personas aren't.
7. Admin through another role (finding 13) doesn't let someone invite.

## Round 13 — fidelity

The user asked that the sites be faithful imitations of the platforms they stand for (Twitter/X, Discord, Reddit, Instagram, Obsidian/Notion), with real layouts, profiles on every site, customization where each platform keeps it, real icons, motion, search, honest names and marks, and depth (renaming group DMs, creating servers and communities, a reaction picker and who-reacted, owners and permissions). The user authorized agents to make UI choices for these prototypes; every one below is *provisional*. `INVENTORY.md` has each real platform's screens, what each site had before Round 6 and lost, and what's still missing. The subsections after this one were written by the agents that built those parts.

### The module system: compositions are trees

Why: the user said not to bandaid layouts. Round 6's regions were six fixed names drawn in one fixed arrangement (`nav`, then a `main` column of `header`, `lead`, `items`, `trail`, then `aside`), and each platform's layout was CSS keyed on `data-composition` moving those boxes around. Discord's user panel under the channel list, X's two sidebars, a search results column beside a conversation, a popout or a modal had nowhere to go.

- **A composition is a layout tree and an item tree** (`src/composition.ts`). A region is `{ region, dir: row | column | stack, size, toggle, children }`; its children are regions or module entries. `stack` is layers over the space (popouts, modals). `size` is px along the parent's direction (0 allowed). `toggle` names a person's setting that shows or hides the region. The item tree is the inside of every item the space draws, with the item's own text at the top of a region named `body`. Each module makes one part (`Made = { draw?, item? }`) and the composition says where it goes; a module placed in the layout draws once, one placed in the item tree draws in each item. Modules that made two parts were split: `thread` and `thread-panel`, `repost` and `quote`.
- **Migration.** A stored flat composition (`{ preset, modules }`) is placed into the standard tree by `FLAT_PLACES` in the module table (which knows where each module drew before); `decodeComposition` without a place reports it as a problem instead of guessing. A person's flat patch (`remove`, `add`) still applies over the tree (`withFlatPatch`). A person's own composition is now a whole tree in their prefs (*provisional*: an owner's later change doesn't reach a person who keeps their own).
- **The renderer** (`public/space/space.tsx`) draws any tree: each region a `div.space-<name>[data-region][data-dir][data-sized][data-shown]` with `--region-size`, generic CSS for rows, columns, layers and sizes, and empty regions not drawn. Site looks are CSS under `:where(.space[data-composition=…])`, so they add no specificity and an owner's stylesheet still wins inside their space (a test caught the earlier rules beating it).
- **App cells modules are handed** (`public/space/compose.tsx`): `open` (the surface over the space: what, about which thing, from which box), `replying`, `query`, `tab`, `setting(key)` (the viewer's settings, kept in their prefs `settings` prop; string values also appear on the space as `data-set-<key>` for stylesheets), `here` (the device's personas and switching), `tools` (the look and layout editors, for owners), `icon`, `logo`, `page`, `reveal`. Modules declare the narrow shapes they use and the table wires them; whether a name opens a card or a page is wiring (`person` in `modules.tsx`: a card where the composition has `person-card`, else the site's profile URL).
- **Surfaces** (`public/space/surface.tsx`): `Popout` beside the box it opened from, `Modal` over the space, both dismissed by Escape or a press outside and giving focus back. Both are fixed within the space's frame, so they stay inside it as Round 6 requires.

### Where customization lives

- **The developer bar is gone.** The viewer's theme for every site opens from the browser's profile menu ("Edit your theme on this page…"), like a browser's own settings. Who styled a page, and drawing it without their style, is in the browser's site information (the lock). An owner's look opens from the space's settings: Roomful's server menu → Server settings → Appearance; Threadhouse's Mod tools → Appearance; on Quipline, Edit profile → "Your page's look". What a space is made of opens from its settings → Developer → "Edit the layout" (the layout editor, below).
- Per-site appearance that real platforms keep in their settings and that isn't the cross-site theme: Roomful's User settings → Appearance → message display (cozy or compact), kept as `roomful.density`.

### Each site

- **Names and marks.** The old names said nothing about what the sites are. New, *provisional*: **Quipline** (`quipline.social`, short posts in a line), **Roomful** (`roomful.chat`, rooms of friends), **Threadhouse** (`threadhouse.forum`, a house of threads), **Photoloop** (`photoloop.pics`), **Jotter** (`jotter.notes`), and **Rummage** (`rummage.search`, the search engine). The old domains redirect, path kept (`redirected` in `public/urls.ts`, applied by the browser's `navigate`), and the old names still resolve in the address bar. Each has an original SVG mark (`public/logos.tsx`), used as favicon, on the new-tab page and as the site's logo; none copies a real mark.
- **Quipline:** left navigation (logo, Home, Explore, Notifications, Messages, Bookmarks, Profile, More, a Post button, the account switcher at the foot), the timeline column with its header and composer, and a right column (search, who to follow). The profile page has a header bar with the post count, a banner (a colour the person picks), a large avatar, Edit profile or Follow, names, bio, pronouns, join date, following and follower counts, and Posts and Media tabs. Edit profile is a modal.
- **Roomful:** the server rail (home with the site's mark, servers, Add a server), the side column (the server's menu or the DM list with its +, the user panel at the foot), the conversation, search results beside it, and the member list, toggled from the header and remembered per person (`roomful.members`) across servers and group DMs. Group DMs show their members again (a regression: Round 6's `dms` preset left out `members`, and the module read the space, which in DMs is the viewer). Clicking a name or avatar opens a profile popout (banner, avatar, names, pronouns, about, member since, roles here, a message box when a one-to-one conversation exists, View full profile); the full profile modal has About me, Mutual servers and Mutual friends (*provisional*: friends are people who share a conversation with both, since there's no friend list). Replies are Discord's: Reply from the hover tools puts a "Replying to …" bar over the composer with a mention toggle and ×; the sent message is a new message in the channel carrying `replyTo`, drawn with a one-line preview that brings the original into view and marks it, or says "Original message was deleted" when the reader can't see it. Threads stay a separate feature (Create thread in the hover tools, the panel beside the list). Group DMs are renamed by clicking the name in the header; servers are created from the rail with a #general; channels from the server menu. Server settings has Overview (name, description), Roles, Appearance and Developer. User settings has My account (display name, username, pronouns, about, banner colour) and Appearance.
- **Reactions:** a picker with search by name, quick reactions in the hover tools, chips that toggle, and who reacted (a right-click on a chip or the … button): a modal with a tab per reaction listing the people, from a new `markers` projection (`src/views.ts`) giving each author's latest value.
- **Threadhouse:** a banner and icon over the community's name with Join (shown, not usable: joining needs an invite, so it says so) and Mod tools for its owner; the community list with Create a community; a sort bar with Create post (the post form opens from it again, a regression fixed); posts as cards with votes beside and "N comments"; About and Moderators cards.
- **Photoloop:** the left navigation rail, stories over a narrow feed, and a right column with the viewer and Switch, search and suggestions.
- **Jotter:** the file tree with note search (the tree's own filter over whatever the client held is gone, since search is the index's), the page, and a side column of links that can be toggled (`jotter.side`).

### Identity

Display name, handle, pronouns, bio and a banner colour are the being's own props, edited by the person from each site's own surface (Quipline's Edit profile, Roomful's My account), and shown by every site. *Not decided, for the user:* whether identity is per being (as now; a person who wants a different identity on a site uses a persona) or per site (a profile record per app). Uploaded avatar and banner images aren't built: the core takes blobs (`attach`), but every avatar is drawn from an id and a name by a component that has no session to fetch a blob with, so it needs the view to say where a being's picture is. Handles aren't unique: nothing checks.

### Owners and permissions: what's blocked on the core

Built as far as scope-level rights allow: settings open only for a space's owner or admins (`owns` in the module table); Server settings → Roles grants and revokes the core's roles on the space (`mod` here), and the member list, cards and Moderators card read them. Blocked on per-prop rights (queued for the core):

1. A role that may change some settings and not others (names but not the look, the layout but not roles): today anyone who can write a space can set every prop, including `composition` and `style` (Round 6's finding).
2. Channel permission overwrites (who may read or write one channel apart from the server) beyond the readers and writers set when it's made.
3. Joining a community from its page: a reader can't make themselves a member; it needs an invite or a grant by someone holding admin.
4. Moderation actions by a role on others' items (deleting, pinning) without write on the whole space.

### Not done

Per site, `INVENTORY.md` lists what's still missing. The largest: Quipline's Explore, Notifications, Messages and Bookmarks pages (the nav shows them, not linked); Threadhouse user pages with karma and Photoloop profile grids, highlights and the post modal; uploaded images for avatars and banners; Jotter's outline, outgoing links panel and single-document editor; loading history when a reply's original isn't loaded.

### Icons

The user asked for real icon sets in place of the unicode and emoji glyphs the UI drew as icons, a person's own choice of set with a fallback order, and icons named by meaning. Content emoji (reactions, message text) stay emoji. Everything marked *provisional* is mine, for the user to confirm.

- **Sets, pinned, with their licences** (each package's `LICENSE` was read at that version): Lucide (`lucide-static@0.460.0`, ISC), Tabler (`@tabler/icons@3.24.0`, MIT), Phosphor (`@phosphor-icons/core@2.1.1`, MIT; the regular weight, and the fill weight for filled meanings), Material Symbols (`@material-symbols/svg-400@0.26.0`, Apache-2.0; outlined, weight 400), Remix Icon (`remixicon@4.5.0`, Apache-2.0; line variants). All are permissive and compatible with each other and with shipping the glyphs inside the UI. Remix Icon's later releases changed licence; 4.5.0's is Apache-2.0. They are dev dependencies only: nothing from them is loaded at run time.
- **Meanings** are the UI's names (`reply`, `repost`, `members`, …); `scripts/icon-map.ts` maps each to each set's glyph. A set may leave a meaning out (Lucide has no GIF glyph; Remix has no "add reaction"; Material has no crown), and the next set in the person's order supplies it.
- **Delivery.** `scripts/icons.ts` (`bun run icons`) finds every meaning named at a call site (`icon("reply")`, with an optional label) in `public/`, extracts those glyphs' shapes from the packages and writes `public/icons/glyphs.gen.ts`, which is committed. Only those meanings, in every set, are shipped (21 meanings, about 30 KB unminified, now). A meaning must be written literally at its call site to be found. `test/icons.test.ts` fails when the committed file differs from what the script would write, or a mapped glyph is missing from its package.
- **Drawing.** `makeIcon(order)` returns an `IconFn`: inline `<svg class="icon" data-icon data-set>` painted with `currentColor` (stroke or fill as the set draws it), `1.25em` by default so it follows the text, restyled by `.icon` in any stylesheet. Without a label it's `aria-hidden`; with one it's `role="img"` with that label. A meaning no set in the order has is drawn as its label in visually hidden text, never as a stand-in glyph. `makeIconElement` is the same as DOM elements for the editor's toolbar, which isn't drawn by Preact.
- **Wiring.** The shell makes the resolver from the person's prefs and hands it down as a prop (`Page`, `AddressBar`, `ProfileButton`, `SitePage`, the style editor and the parts panel); each of those declares the shape it uses. The editor's tools take theirs through `EditorCommands.icon` (optional; without it a tool shows its label), and `editorKeys(commands, icon)` passes it. Nothing imports a registry.
- **The person's choice** is the `icons` prop of their `prefs` thing (a list of set names), beside their theme. *Provisional:* the default order is Lucide, Tabler, Phosphor, Material Symbols, Remix; the chooser is in the profile menu under "Icons, in fallback order", with up, down and remove per set and "Use … last" for removed ones. At least one set stays.
- **Not done here.** The tab strip's close and new-tab glyphs (another agent is reworking the strip) and its blank favicon (it draws an empty square until the strip passes the resolver to `Favicon`); the glyphs in `public/space.css` and the modules (the module system was being rebuilt at the same time); the site marks, which are logos, not icons.
### Frame glitches

The user saw two one-frame glitches on Roomful when changing anything (switching a channel, posting): a "Loading…" flash, and the left rail drawn about twice as wide. Found by recording every frame (`scripts/frames.ts`: a requestAnimationFrame log of each frame's "Loading" text and navigation widths, and the browser's screencast saved per frame), before any change. Line numbers are at `a635f44`.

- **"Loading…" for a frame.** The page was thrown away and made again on every navigation: the browser keyed the viewport on the URL (`public/browser.tsx:590`, `key={…:${url}}`), so the site page, the space's frame and every module mounted afresh. Every read then started from nothing (`public/api.ts:95` and `public/space/read.ts:28` both begin in `{ state: "loading" }` even for a question already answered), and `Show` drew the text `Loading…` (`public/common.tsx:22`). Recorded: the first frame after the click had no space host at all and the text "Loading…" (`frames/channel-switch/001.png` before the fix).
- **The rail twice as wide.** The next frame had the space back but the rail module (`public/space/modules/spaces.tsx:45`) still loading its list; its `Loading…` paragraph, wider than the 60px rail's content, made the rail 126px (recorded widths `126|230` then `60|230`).
- Found on the way, same cause class: the message list drew its rows as `…` before their items arrived (`public/space/windowed.tsx:194`); every message's text appeared a frame after its row, because the markdown reader drew in `useEffect`, after paint (`public/text/reader.tsx:9,19`); and the address bar showed the old URL for a frame after a navigation, because it copied the URL into its field in an effect (`public/browser.tsx:169`). Not glitches, but found while making the frame test pass: `update` in the browser applied each change to the state its render saw (`public/browser.tsx:457`), so two changes in one tick undid each other.

What changed, each at the root:

- **Answers the client holds are drawn at once.** `useLoad` and `useRead` keep the latest answer to each question (by path, and by read function and arguments) and return it in the same render that asks, while asking again. `world(s)` gives the same functions for the same session every time, so a read's kept answers survive a view drawn again. The world's reads answer from what's kept when nothing has changed since it was asked (an answer remembers the world's version when asked; any change the device tells of makes every kept answer old, so those are asked again, never served stale).
- **The page isn't made again on navigation.** The viewport is keyed on device and persona only; a new address scrolls it to the top.
- **The old view stays until the whole new one can be drawn.** `SitePage` holds the last complete view (the space, its composition, what it shows, the route's plan) while the next one loads, and swaps in one render (`useSettled` in `read.ts`). What a space shows is loaded by `useShown` in `compose.tsx`, called by the site page, so the hold covers the target too; `Composed` takes what it shows as a prop. *Provisional:* the address bar shows the new address at once, while the page still shows the old view, as browsers do.
- **Loading shows a skeleton, never words, and only after 250ms** (a CSS animation delay, so quick answers never flash it). It has no text, so it can't widen a column; the message list's rows use it at the list's row estimate.
- **Content is drawn before paint.** The markdown reader draws in a layout effect.
- **The address bar** shows the URL while not being edited, and copies it into its field only when editing starts.
- **The browser's state changes** apply to the latest state, not the render's.

Test: `scripts/frames.ts` (run by `bun run browse` at its end) records every frame across a server switch, a channel switch and a post on Roomful and fails on any frame with "Loading" text, any frame without the navigation, and any change in the navigation's width. Before the fix it failed (server switch: 3 frames "Loading", widths `126|230 ; 60|230`, 2 frames with no navigation; channel switch: 2, the same widths, 1); after, every frame is the old view or the new one. `browse` and `frames` now pick a port nothing listens on.

Left: the first visit to a channel or server not seen before still draws the new view with its message list empty until its first page arrives (a few frames locally; a skeleton after 250ms). Holding the old view until the list's first window has loaded would need the list's readiness to be part of the view's, which modules don't report today.

### Search

- **The shape.** Every search module declares its own narrow `Search` in its Needs: `(q: { text, filters: { from?, in?, has?, mentions?, kinds?, before?, after? }, sort, n, cursor? }) → later { hits, next }`, each hit carrying the item's id, kind, the containers it's in, a snippet and the item's view (`public/space/modules/search-results.tsx` and its siblings). The app implements it once (`world(s).search` in `public/api.ts`) over a new projection, `GET /api/project?fn=search&q=…&sort=…&n=…&filters=<json>&cursor=…`. A page's later answers and "More results" go through `usePages` (`public/space/pages.ts`), which drops any answer to a question that has since changed.
- **The index is a stand-in** (`src/search.ts`) until the core has one (CORE-FINDINGS 14): an inverted index per device, refreshed when anything changes by re-reading only scopes whose heads moved, with secondary indexes by author, kind and `has`, and the container chain re-derived when the set of held scopes changes. Every hit is checked against the reader's rights with the core's `canRead` when asked, so another persona on the same device, or a reader banned since, finds nothing they can't read. Marks (likes, votes, reactions) aren't indexed. *Provisional:* words are lower-cased letters and digits with accents folded, a handle keeps its dots, every word must match and the last one matches as a prefix (while typing). Relevance is term frequency over log document length plus a recency term; `top` is the vote sum plus likes.
- **Modules** (written to the one-part shape the module system is moving to; wiring and placement are the module system's): `searchBox` (a field going to a results URL, optionally suggesting people), `searchResults` (results for the route's query under tabs, each tab its own options: kinds, `has`, sort, how hits are drawn, scoped to the space or not; optional sort choices), `messageSearch` (a chat's box with `from:`, `mentions:`, `in:`, `has:`, `before:`, `after:`, `during:` filters, offering them as you type; `$mod+F` focuses it), `searchPanel` (a chat's results beside the conversation, newest, oldest or most relevant, each with where it was said and a jump link), `noteSearch` (full-text in a vault, grouped by page with the matching lines).
- **Rummage** (`https://rummage.search/`), the search engine for the whole world. *Provisional name:* a real word for searching thoroughly, which says what it does. Its mark is original: a lens over three offset cards. Home is one box; results are under All, People, Posts, Places and Images, drawn as web results that each lead to the item on the site that shows it (`public/search-links.ts`, from the hit's kind and the kinds it's in), paged by "More results". Results are only what the persona browsing may read.
- **The address bar's default search.** Typed text that isn't an address (a URL, a site's name, a host with a dot or a port, `localhost`) goes to Rummage's results, and the first suggestion says "Search with Rummage". *Provisional:* the address-or-search test is the one browsers use roughly, not a public-suffix list.
- Not done: highlighting matched words in snippets; Explore's trends; recent searches; phrase and negative operators; search in a person's DMs scoped across all conversations at once on Roomful (the panel searches the server, or what the query's `in:` names).

### Layout editor

Replaces the Parts checklist (removed with the developer bar). Everything here is *provisional*, for the user to confirm.

- **Where it opens.** Owners and admins: the space's settings → Developer → "Edit the layout", with "For everyone" (publishes the space's `composition`) and "Just for you". Everyone else: the browser's site information (the lock) → "Arrange this page for yourself…", which only saves their own composition (prefs `patches[space]`, a whole tree) and offers "Use the space's own" to drop it. Chosen because no real platform has a per-person page arrangement, and the site information is where a browser keeps per-site choices; owners see that entry too, starting in "Just for you".
- **On the live page.** The space is drawn with every region and placed entry marked by path (`data-path`, and a `display: contents` wrapper `.layout-entry[data-entry]` per entry, only while editing); an entry that didn't load is drawn as its name (`.layout-missing`) so it can be found. The editor measures those each frame it's open and draws outlines and labels (people's names for modules, region names for regions) over the page in the light DOM, outside the space's frame. While it's open, presses in the space select and drag instead of reaching the space's controls; scrolling still works.
- **Selecting, moving, adding, removing.** A press selects the smallest part under the pointer, else the region. Dragging a part shows an insertion bar in the smallest region under the pointer that the part may go in (layout parts in the page tree, item parts inside items, `composer` in either) and drops it before the nearest child along the region's direction. The outline in the panel lists both trees; its rows select and can be dragged onto a region (last) or onto a part (before it). "Add a part" (on a region) and "Add a part after" (on a part) open a searchable list of the modules that may go there; pointing at one draws it in place before it's chosen. Remove is a button, or Delete/Backspace.
- **Options as typed controls.** Each module's options are now one declarative record (`options({...})` with `opt.text`, `opt.bool`, `opt.int`, `opt.choice`, `opt.choices`, `opt.texts`, `opt.values`, `opt.json` in `public/space/options.ts`) that both decodes (same rules and messages as `get`) and describes, exported by the module beside its decoder (`decodeX` is now `xOptions.decode`). Controls: text fields, checkboxes, number fields, choice buttons, checkbox sets, editable reorderable lists, and JSON text for anything else (Space settings' role names). An option set back to its default is taken out of the stored entry.
- **Names and descriptions for people** live in `public/space/catalog.ts`, by the table's names, with where each module may go; a test holds the catalog and the table to the same set. The table stays the only wiring; the catalog is handed to the editor by the site page, as the table is.
- **Regions.** A selected region edits its name, arrangement (row, column, layers), size in px along its parent, and the setting that toggles it; parts and nested regions can be added, and any but the root removed with what's in it.
- **Undo and redo** cover every change (buttons, Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y outside text fields). Every change is drawn at once (the site page draws the editor's composition instead of the stored one); nothing is kept until saved.
- **Problems** from loading the composition (unknown modules, bad options) are shown on the part's outline and outline row in red, and in the inspector for the selected part; problems not about one entry (a stored composition that doesn't decode) are listed at the top.
- **Format.** No change to the tree format was needed. Paths (`layout/2/0/1`, `item/1/0`) are the editor's and the marked DOM's only, not stored.
- **Not done.** Dragging a region on the page (regions move from the outline); keyboard moving of parts; snapping sizes by dragging region edges; the drop bar for an empty region whose children all draw nothing is drawn at its corner. Option controls are generated from the description, so an option's meaning is its name in words, not a sentence; descriptions per option would need a line each in the module's record.
### Motion

The user asked for motion that is best in class, measured against the best real apps. Everything below is *provisional*, mine, for the user to confirm.

- **Tokens** (`public/chrome.css`, "Motion"): plain custom properties on `:root`, inherited into every space through its host, so owner, viewer and style-editor CSS restyle them. Durations `--motion-instant` 90 ms, `--motion-quick` 150, `--motion-base` 220, `--motion-slow` 320, `--motion-page` 260; easings `--motion-ease`, `--motion-ease-enter`, `--motion-ease-exit`; three springs as `linear()` curves sampled from a damped spring's step response (stiffness/damping, mass 1): `--motion-spring-gentle` 170/26 (700 ms), `--motion-spring` 380/30 (420 ms), `--motion-spring-bouncy` 300/14 (880 ms), each with a `-duration` token; distances `--motion-scale-from`, `--motion-rise`, `--motion-slide`, `--motion-press`. Only `transform` and `opacity` are animated.
- **The person's setting**: `motion` in their prefs (`system`, `reduced`, `full`), chosen under the profile menu's "Motion", applied as `data-motion` on the root. Reduced (or the system's `prefers-reduced-motion` under `system`) sets every duration token to 0, so CSS needs no second set of rules; script asks `reduced()` (`public/motion/motion.ts`).
- **Modules get motion handed in** (`public/motion/index.ts` makes the value; `App.motion`; `feed` declares `motion: WindowedMotion & { settle }`, `Windowed` declares `WindowedMotion` as facet and mount factories). Nothing in a module imports `public/motion`.
- **Page transitions** (`public/motion/navigate.ts`): every navigation in a tab (`navigate`, back, forward) is a same-document view transition, **scoped to `.browser-page`**, not the document, so the tab strip and address bar stay live and current. Fade through rather than cross-fade (the old page is gone in 90 ms; the new one slides in on the spring and fades in after it), so two pages never show at once; back slides the other way; another site grows in. Switching tabs isn't animated (browsers don't).
- **Shadow roots and view transitions, tested in this Chromium (157):** a `view-transition-name` set inside a shadow root, by a sheet or inline, takes no part in a document transition, nor in one scoped to the shadow host; it does in a transition scoped to an element inside that root. A navigation replaces the space's root, so shared elements morph through light-DOM **proxies** inside the scope: a copy of the pressed element over it in the old page, a copy of its counterpart over that in the new one, both named `morph`. A proxy is the element cloned into a shadow root of its own that adopts the same sheets, inside shallow copies of its ancestors made `display: contents` (selectors and inheritance still reach it; no ancestor draws a box): cost per ancestor, not per property (copying computed style per element cost 31-46 ms on a post). Elements opt in with `data-morph="<what>:<id>"` (avatars: `avatar:<being>`; items: `item:<id>`); the counterpart is the largest element with the same value on the new page. In-space morphs (a photo into a modal opened over it) use `motion.within(scopeInsideTheRoot, update)`, where names inside the root do work.
- **Presses during a transition.** While a scoped transition with named descendants runs (and while it waits for the new page), presses inside the scope land on an element around it. A press there ends the transition at once and is given again (pointerdown, mousedown, focus, pointerup, mouseup, click) to what's under it when the page is live. Synthetic events are untrusted; nothing here checks `isTrusted`.
- **Holding the old page**: the transition shows the old page until the new one has no `.loading`/`aria-busy` twice running 16 ms apart, at most 350 ms, or until a press.
- **Known issue:** Chromium sometimes abandons a transition that carries a morph proxy ("InvalidStateError: … Prepaint layout check failed"); in a loop of avatar-to-profile and back it happened about 1 in 6-12. The page still changes, without motion. Without proxies it didn't happen in 12 runs. The cause wasn't found.
- **Interruptibility.** Surfaces, selection, hover and press are CSS transitions, which reverse from where they are. List slides (FLIP, WAAPI) read the drawn transform before starting a new one. A view transition can't be reversed part way; a navigation started during one skips it to its end first.
- **Lists** (`public/motion/list.ts`): arriving rows rise in (from below in a chat, from above in a newest-first feed); rows whose position changes slide from where they were (FLIP); a removed row that was in view collapses out as a static copy. Arrivals count only when at most three come at once and near the list's start, so a page of history loading or rows windowed in by scrolling appear without motion. Preact-drawn lists call `motion.settle(list)` after each render (rows carry `data-key`); windowed lists get `enter` and `move` facets and an `exit` mount.
- **What interact's list facets could and couldn't carry.** Could: enter (a facet's `apply` sees each new element once; batching per microtask tells an arrival from a load) and move (a facet watching `watchRanks`). Couldn't, worked around: (1) facets have no order contract, so `move` reads the `top` that `place` set in a microtask after the pass; a post-pass hook, or `place` handing on where it put a row, would remove that; (2) `render` calls the mount's `remove` and then `drop` synchronously, so a row can't stay for an exit animation; the exit mount draws a copy instead; (3) `Mount.remove` doesn't say why a key went (removed from the source, or windowed out by scrolling), so only rows in view collapse; a removal notice from the source would make this exact; (4) `place` sets `top`, a layout property, so every placement is a layout; placing by `transform` would make moves compositor-only.
- **Counts and likes**: counts roll up or down to a new value (`data-changed`); a like squishes and bursts a ring, a vote nudges its arrow (`data-celebrate`, only for the viewer's own press, not on load).
- **Surfaces contract** (`public/space.css`, "Motion"): `data-surface` = `popout` | `menu` | `modal` | `panel` | `tooltip`, kept mounted, with `data-state` `open` | `closed` (closed is invisible, inert to the pointer, and transitions out); a surface mounted open grows in by itself (`@starting-style`); `--surface-origin` (set by `motion.origin(trigger, surface)`) is where it grows from; `data-side` (`start`, `end`, `top`, `bottom`) is where a panel slides from; `dialog[data-surface]` and `[popover][data-surface]` animate their own opening and closing. The reaction picker now uses it (kept mounted, `inert` when closed). The shell's menu, address suggestions, palette, toast and tool panels animate in with keyframes.
- **Micro-interactions**: presses scale to `--motion-press`; reaction chips lift on hover; picker emoji grow; the server rail has a pill (short on hover, full when current); selection is an accent bar that grows from the middle.
- **Typing and presence** draw nothing yet; `.typing-dots` and `[data-presence=online]` with their keyframes are ready for the modules that will.
- **Checked** with `scripts/motion.ts` (frames by CDP screencast and a performance trace per transition; fails on a main-thread task over 16.7 ms) and the click-through (a profile visit is a view transition with page and morph groups; with Reduced there is none; a like celebrates). The frames were looked at. Results at the last run: no main-thread task over a frame during like, avatar-to-profile, back, post-to-detail, channel switch, a message arriving, the picker opening and closing, and a sort reorder; server switch had one 17.0 ms task (12.5 ms of it the new server view's first layout, during the hold, while the old page was frozen, not while anything animated). Headless Chromium draws only on change, so gaps between frames are reported, not judged.
- `scripts/browse.ts` takes `BROWSE_PORT`; its address-bar step types `threadh` (the forum's renamed name) instead of `thick`.

Not done: replies inside a thread (`thread.tsx`) don't enter or collapse; the story viewer doesn't animate closing; tooltips are still the browser's `title`; skeletons are another fork's; the tab strip keeps its own drag animation (another agent's), to take the tokens when it rebases.

## Round 14 — tab drag

The user: "the tab animation kinda wack"; "shouldn't tabs go on the nth slot once they're in the bounds, rather than having to pass the middle of the bounds".

- **Threshold** (`public/tab-drag.ts`). The dragged tab takes slot n as soon as its leading edge, in the direction it travels, crosses into the tab holding slot n: travelling forward, its end passes that tab's start as drawn with the dragged tab before it; travelling back, its start passes that tab's end as drawn with the dragged tab after it. The gap between tabs belongs to neither. Measured once, untransformed, when the press becomes a drag, along the strip's axis, so it is the same in both orientations and for any mix of sizes. A neighbour is entered after moving by the gap (2px), so with the 4px drag threshold the first neighbour gives way as the drag starts. There are no pinned tabs, no dragging out to detach, and no dragging between orientations (orientation is a setting), so none of those cases exist yet.
- **Oscillation.** The direction of travel turns only when the pointer comes back more than `TURN_PX` *(P: 6px)* from the furthest point it reached; until then the slot is the one that furthest point gave. Jitter at a boundary changes nothing; coming back further turns the leading edge round, and the slot follows it. No middle is involved.
- **Animation.** The pointer writes the dragged tab's transform directly on each move (no render, no transition on it). The tabs it passes get transforms with a CSS transition *(P: 160ms ease-out, the strip's `--tab-anim`)*, which continues from where a slide is when it reverses. Any change of where tabs are laid out (a drop, the keys moving a tab, a tab opened between others) is animated by one FLIP pass after the commit: each tab is drawn where it was, transform included, and slides to where it is now. The dropped tab stays above the others until it lands. A tab grabbed while settling is grabbed where it is drawn. Reduced motion: transitions are 0ms and the FLIP pass is skipped; the dragged tab still follows the pointer.
- **A drag ends** on release (drop at the slot), on pointer cancel or lost capture (back to where it was), or, without a move, if the tabs change under it (every tab is put straight into its new place).
- **interact's `drag`** (`packages/list/src/drag.js`) wasn't used. What's missing for this, against interact at `81546cb`:
  1. `showing` gets `Dragging = { key, target, after }` (`drag.js:13`, called at `:67` and `:105`): no pointer position or offset from the press, so a feedback facet can't draw the dragged item following the pointer.
  2. `gap` is asked with the pointer's point only (`drag.js:64`, typed at `:21`): not the dragged key, the point of the press, or the travel since. An entry-threshold Gap needs the dragged item's extent (where it was grabbed) and the direction of travel. `gaps` (`gaps.js:34`) is the half-of-the-item-under-the-pointer rule this round replaces.
  3. `showing(undefined)` means both "over itself" and "ended" (already open in `docs/design.md`, case 7), and on release it is called before `reorder` (`drag.js:105–107`) with nothing saying whether the drag was dropped or cancelled. A settle animation needs to know the drop and to measure before the reorder lands.
  Composing it anyway would mean the app listening to the same pointer events beside it to recover what it doesn't pass on.
- **Tests.** `test/tab-drag.test.ts`: the rule and the turn on a layout of mixed sizes. `test/tab-drag-browser.test.ts`: real pointer drags in Chromium, both orientations, mixed sizes set per tab: slot changes at entry, jitter at the boundary, drawn exactly at the pointer, the drop's order, settling from where it was released, a reversed slide continuing without a jump, Ctrl+Shift+PageDown, and reduced motion. Frames go to `screenshots/tab-drag/`.

### Reload, and the site-information popover

- **Reload** draws the current tab's page afresh: the page's key carries a per-tab reload count (kept for the session, not stored), so it mounts again and makes every load again; the tab, its history and the address stay. The viewport's scroll is put back each frame as the content grows enough to allow it, until it's reached, the viewer scrolls (wheel, pointer, key, touch) or *(P: 10s)* pass. The viewport is the scroller on every site now; a scroller inside a space wouldn't be kept, as browsers don't keep inner scrollers.
- **Bypassing caches** (Shift+click, Shift+F5, Ctrl+F5, Ctrl+Shift+R): the only HTTP cache a page goes through is its images (`/api/blob` answers `max-age=3600`; the API isn't cached and the service worker holds only the shell), so a hard reload fetches every image drawn in the page with `cache: "reload"` before drawing it again, and the new images come from the refreshed entries.
- **Keys**: `page.reload` (F5, Ctrl+R) and `page.reloadHard` (Shift+F5, Ctrl+F5, Ctrl+Shift+R), through keybinds, so a page in a real browser keeps them. Neither browser keeps any of them from the page. Firefox: `browser/base/content/browser-sets.inc` (gecko-dev master, read 2026-11-14; that mirror may lag mozilla-central) marks only Ctrl+T, Ctrl+W, Ctrl+N, Ctrl+Shift+P and a few others `reserved`. Chromium: `kReservedCommandIds` in `chrome/browser/ui/accelerator_table.cc` (main at 0b21771a, read 2026-11-14), checked by `BrowserCommandController::IsReservedCommandOrKey`, holds new/close tab and window, restore tab, and next/previous tab: Ctrl+T, Ctrl+W, Ctrl+Shift+W, Ctrl+N, Ctrl+Shift+N, Ctrl+Shift+T, Ctrl+Tab, Ctrl+Shift+Tab, Ctrl+PageUp/PageDown. Reload, move tab (Ctrl+Shift+PageUp/PageDown) and Ctrl+L aren't in it. In an installed app's window, or full screen, Chromium keeps none of them. The shell's tab keys on kept keys (Ctrl+T, Ctrl+W, Ctrl+Tab, Ctrl+Shift+Tab) already have Alt defaults.

The coordinator relayed that the user lets agents make the UI and architecture calls for these prototypes ("Agents decide, throwaway"); the calls below were made on that, and are all provisional.

- **Loading and stop.** A tab is loading from a navigation (or reload) until its page's first reads have all answered. The page side declares the shape, `FirstReads` in `public/api.ts`: every read a page makes, through `useLoad` or the space's `world`, goes through `read(start)`, which hands it an `AbortSignal` while the first reads are still coming in, and counts it. The shell's side (`public/first-reads.ts`) gives each navigation one, through `FirstReadsContext` around the page. The first reads are over when none is out and two frames later (*(P)* or 200ms, past Preact's 100ms fallback for effects) none has started, since an answer's own reads start in effects after it's drawn. Reads after that (a world change asking again, the next page of a feed) aren't counted and get no signal. Stop aborts the first reads still out; a stopped read never answers, so the page keeps what it drew and nothing shows an error. The button is ✕ (stop) while loading and ↻ (reload) otherwise. Leaving a page (another tab, address, reload) stops its first reads too.
- **Site information** (`public/site-info.tsx`, a module with commands `site.info`, Ctrl+I as Firefox's page info, and `site.ownerStyle`, no key). The lock in the address bar is a button on a site's pages and opens a popover (interact's `popover`, `dismiss` and `focusWhen`: Escape or a press outside closes it). Rows, each only where something is behind it: the site's name, glyph and domain; "Connection: this node" with the node's version (`/version`); the account signed in on this node, as the names of its beings, with a link to `/account` (only when `/account/api/me` says signed in); the owners' styles on this site, a checkbox; the declared slot `SiteStyleSlot` (`data-slot="site-style"`, drawn only when the shell passes a `style` renderer) for the viewer's own per-site style from the `fidelity` branch; and the site's settings page, from an optional `Site.settings`, which no site has yet, so the row never shows. Pages that aren't sites (new tab, keyboard settings, an unknown address) show ⌕ and no popover.
- **Owners' styles per site.** Stored in the viewer's prefs thing as `plain`: the hosts whose owners' styles are off (`src/kinds.ts`, `setOwnerStyle` in `public/sites.tsx`). It applies to every space drawn on that site. The space bar's "Without their style" button writes the same pref, so the two never disagree; it was a per-space toggle that lasted until the page changed.
- **Tests.** `test/shell-browser.test.ts`: loading lasts until the held first reads are let go; reads a world change asks again, held, leave the button at reload; stop aborts the held reads, keeps the page's markup as it was, shows no problem, and returns the button to reload; the lock by click and Ctrl+I, its rows against `/version`, no account or settings row for the signed-out demo viewer, Escape and an outside press close it, and no lock button on a new tab. `scripts/browse.ts`: on Wren's styled profile as Tomek, owners' styles off from the lock give the base look, are kept across navigations (and the space bar agrees), and on again bring her style back. The account row with someone signed in isn't tested: the demo's viewer has no account, and signing up is invite-only now.

## Round 15 — look editor

The user's verdict on the Round 6 editor was that it was a developer view: fields for CSS properties and native colour pickers. They asked for a state-of-the-art WYSIWYG editor that people use without seeing a property name. The CSS source stays as an advanced view. The prior art behind it is in `LOOK-EDITOR-SURVEY.md`, written before building. Everything below marked *provisional* is mine, for the user to confirm.

### What was built

**Entry point.** `public/style/index.ts` exports `LookEditor`, which takes:

- `sheet`: `"owner"` or `"theme"`
- `published`
- `draftKey`
- `root`: the space's shadow root, or null when there is no space to pick in
- `preview`
- `publish`
- `commands`
- `title`
- `onClose`

`public/sites.tsx` opens it for **Customise look** and **My theme**. Whatever opens it from space settings or the shell's theme calls it the same way.

**Tokens, fixed at the root.** These are the theme inputs:

- `--base`
- `--accent`
- `color-scheme`
- `--density`
- `--radius`
- `--font`
- `--font-heading`
- `--backdrop`
- `--motion`

Every other token is derived from them in CSS: `--bg`, the surfaces, `--line`, the text tokens, `--accent-text`, `--chrome`, `--gap` and `--duration`. The derivations use `oklch(from …)`, `light-dark()` and `calc`.

*Provisional*: the derived block is written twice, on `:root` in `chrome.css` and on `:host` in `space.css`. A custom property's `var()` is resolved where it is declared, so an owner's `--base` on `:host` wouldn't otherwise reach `--bg` in their space.

In `space.css`:

- Every padding, margin and gap scales with `--density`.
- Every radius is a multiple of `--radius`. Pills are `--radius × 99`, so they square off at 0. Avatars stay round.
- Headings use `--font-heading`.
- Interactive elements transition over `--duration`.
- The page's background is `--backdrop`.
- `prefers-reduced-motion` sets motion to none, whatever the theme says.

The default look moved slightly: the old hex tokens are now derived from `oklch(0.62 0.02 85)`.

**Theme level (the default view).** These are *provisional* choices of mine:

- Presets as a gallery of rendered previews. Each preview is a small page drawn by the real token derivation (`[data-theme-scope]`). There are eight presets: Daylight, Night, Moss, Ember, Ocean, Paper, Terminal and Bubblegum.
- Accent and base colour.
- Light, Dark or Follow device.
- Density: Compact 0.7, Cosy 1, Roomy 1.35.
- Corners, a slider from 0 to 28 px.
- Nine font pairings, all system stacks, after modernfontstacks.com. The policy allows no `@font-face`.
- Background: a colour, a two-stop gradient with an angle, or a pattern (dots, grid, stripes, checks) with ink and size. All of these are gradients, so the policy allows them.
- Motion: None, Subtle, Normal or Lively.

Each control writes one or two declarations in the token rule (`:host`, or `:root, :host` for a theme) and is read back from the text. A background the editor didn't write reads as "written in the CSS". **Every token** lets any derived colour token be set directly.

**Element level.** Picking works as before: hover names the hook, and a press picks it. Three things are new:

- **Use page** turns picking off.
- Holding **Alt** lets one click through.
- The handles are hidden while clicks go through.

Scope (*provisional*):

- **This one**: the hook under the nearest item's `data-id`, narrowed by `:nth-of-type` if needed. It follows the thing, and breaks if the markup around it changes.
- **All like it**: the hook, which is the element's first class, as in Round 6.
- **Its tokens**: a colour that comes from a token changes the token. The token is found as the last matching rule that sets the property to one `var()`, without weighing specificity.

States are **Hover** (`:hover`), **Focus** (`:focus-visible`), **Pressed** (`:active`) and **Selected**. *Provisional*: Selected is `:is([aria-selected="true"], [aria-current]:not([aria-current="false"]), [aria-pressed="true"], [aria-checked="true"], [data-state="selected"])`. A page can't force a pseudo-class, so the editor does two things:

- It marks the reached elements `data-look-force`.
- It previews copies of every rule for that state, from the root's sheets and the edited text, with the pseudo-class replaced by the attribute.

The controls:

- **Box diagram.** Margin, border, padding and content. Every side is a number that drags, with Each, Opposite or All sides. On the page, the margin and padding are tinted bands with a handle per side: Shift moves every side, Alt the opposite side too, as in Webflow. A side is written as its longhand. A shorthand in the same rule is first written out as longhands, so it can't override the new one.
- **Corners.** A handle in each corner on the page (Alt moves one corner), and a radius scrubber.
- **Fill.** Background and text colour.
- **Type.**
  - font, as previews
  - size, line height and letter spacing, as scrubbers
  - weight, as six rendered weights
  - case and alignment, as icons
- **Layout.**
  - display, as icons
  - for flex: direction, wrap, a 3×3 alignment box (mapped through the direction, as in Figma), distribution and gap
  - for grid: column count (`repeat(n, minmax(0, 1fr))`), the alignment box and gap
- **Border.** Width, a style choice drawn as lines, and colour.
- **Shadow.** Six presets as preview tiles, and the first layer's x, y, blur, spread, colour and side. Further layers are kept as written.
- **Effects.** An opacity slider, and blend modes as rendered previews.

**Colour picker** (`picker.tsx`):

- an OKLCH area (chroma × lightness, for the current hue) or an HSV area
- a hue strip and an alpha strip, all canvas
- hex, RGB or OKLCH entry; hsl is read but not written
- an eyedropper: the EyeDropper API where the browser has it. Otherwise a click on the page gives that element's background as seen (composited up its ancestors), or its text colour if it has no background.
- token swatches, and the 12 most recent colours, kept in localStorage
- a gamut line: sRGB, Display P3, or beyond both. A colour outside sRGB is always written as `oklch()`.
- WCAG 2 ratio and APCA Lc against what the colour is seen with: the element's seen background for a text colour, the element's text colour for a background
- the WCAG AA edge drawn on the area, as in Chrome's devtools

It opens in interact's `popover`, kept on screen through a fitted anchor, with `dismiss` and `focusWhen`. Everything in it works from the keyboard.

**Headless controls** (`public/style/controls/`), each per interact's rules: one job, its own shapes, light DOM, state only as `aria-*`, and inline style only for the thumb's place.

- `slider`: the WAI-ARIA slider
- `area`: a 2D slider
- `scrubber`: a label you drag, plus a spinbutton field
- `choice`: a radio group, used for every segmented control and gallery

No native `<input type=color>`, `<select>` or range input is left in the editor. The only `<input>`s are text fields. *Provisional*: they live here, not in interact, because interact wasn't to be changed this round. They are candidates to move there.

**Editing.**

- Every change previews at once.
- Undo and redo (`history.ts`, ⌘/Ctrl+Z, ⇧⌘Z/Ctrl+Y, and buttons) cover every view. They are kept in localStorage per `draftKey`, so they survive a reload and reach back past a publish.
- A drag is one step, and so is typing up to a pause of 800 ms.
- CodeMirror's own history is bypassed, so there's one undo, not two.
- **Publish** (or ⌘/Ctrl+S) publishes. *Provisional*: this replaces Round 6's autosave, since the requirement is that saving publishes. The draft is seen only by its author until it's published.
- If the sheet was published from elsewhere since, the editor opens on what's published, as a new step: undo reaches the old draft.
- What the policy drops is said on the control that set it ("Not applied: would load something from elsewhere"), summarised outside the CSS view, and listed with reasons in it.

**Tests.**

- `test/look.test.ts`:
  - colour round trips through every format
  - gamut
  - WCAG and APCA against published values (black on white Lc 106.04, white on black −107.88)
  - the history, including reopening and a publish from elsewhere
  - every preset and pattern read back from what it writes
- `test/look-editor.test.ts`, in Chromium, on a page of its own (`test/look-page.tsx`) with the real frame and stylesheets:
  - the theme level, live
  - the colour picker:
    - area, hue and alpha by keyboard
    - typed hex and OKLCH
    - P3 gamut
    - the eyedropper from the page
    - contrast
  - picking:
    - clicks blocked
    - Alt and Use page let them through
  - widening a pick
  - a box drag on the page
  - a Shift drag over every side, undone as one step
  - a drag on the diagram
  - a corner drag
  - a forced hover
  - this-one scope
  - a policy drop shown in place
  - undo and redo after a reload, past a publish
- `scripts/browse.ts` drives the editor in the real app as before, now through the picker and Publish.

Screenshots go to `screenshots/look/`.

### Left for the user

1. **Autosave or Publish.** *Provisional*: Publish, with local drafts. Autosave would publish every step, which undo can't take back from viewers.
2. **Where drafts live.** *Provisional*: in this browser only. They could be kept in the person's prefs thing so they follow them across devices. Then the history would need a size limit there too, and two devices editing at once would need merging.
3. **"This one" selectors.** They tie an owner's sheet to item ids (`[data-id="…"]`) and to position. Whether owners should style single items at all is a product decision.
4. **The default look's small colour shift**, and whether pills should square off at radius 0.
5. **Where the editor sits.** It is still a side panel; the fidelity work is moving where it opens. Its layout (sections, order, the three views) is mine.
6. **Moving the headless controls into interact.**

### Not done

- Width, height, position, transforms, filters, grid rows and areas, gradients of more than two stops, and editing shadow layers after the first.
- Forcing a state for rules inside `@media` or nested rules. States other than the four (`:focus-within`, `:disabled`).
- Keeping two tabs' histories in step: the last one written wins.
- The element level when there is no space root (a theme opened from settings shows the theme level only).
- Corner and side handles on very small elements cover the element. The diagram still works there.
- The CSS view's cursor picks the first element its rule matches, not the one that was picked.
- **Found wiring interact's drag, for interact:** `drag` (`packages/list/src/drag.js`, `moved` at lines 175–191 on `list-gaps` e937d38) keeps a press whose `pointerup` it never hears, and a later `pointermove` with no button down, 4px or more away, starts a drag from it, capturing the pointer. Checking `event.buttons` (the primary button still down) in `moved`, or capturing the pointer at the press, would end that. In the shell it happened when a tab press's `pointerup` landed on the site-information panel, which was drawn in the page for a frame before it became a popover (its key changes with the site); the panel is a popover from its first render now, so the click-through passes. The strip doesn't work around the rest.

## Round 16 — pages, accounts, admin

The user asked why the menu disappears on mouseout, why nothing can be reached from `/account`, why the account isn't in a tab, whether the tabs are real pages, and why a sign-in link that couldn't be sent ("no SMTP configured") was only in the console, with no way for admins to configure it in the web UI. The coordinator relayed the requirements; the UI and architecture calls below are mine, made on the standing "agents decide, throwaway" for these prototypes, and all *provisional*.

### What was wrong

- **Tabs weren't pages.** Tabs are Preact components in one document; nothing touched the real URL or history, so there were no deep links, bookmarks, reloads or real Back and Forward, and `browsers` lived only in memory.
- **`/account` was another document.** It was a separate HTML page outside the shell, reached by a plain link from the profile menu, so it never showed in a tab and nothing led back.
- **The menu that vanished** was the profile menu: `<div class="browser-menu" onMouseLeave={() => setOpen(false)}>` (`public/browser.tsx`). The reaction picker, the repost menu and Invite people were plain toggles that nothing closed (no Escape, no press outside), drawn absolutely inside the space's frame, which clips them. Site information and the colour picker already used interact's `popover`, `dismiss` and `focusWhen`; neither closed when focus moved away.
- **Console-only and swallowed errors** in the account code: a sign-in link that couldn't be sent was logged (`failed` in `magic.ts`) while the person was told it was on its way; an OIDC sign-in that couldn't start (unknown provider, discovery failing) threw out of `/account/oidc/start` as a 500; grants an invite couldn't make (`refused`) were answered and never shown; the site-information popover dropped a failed fetch of `/version` and `/account/api/me`; Invite people dropped a refused clipboard write.

### Real pages and URLs

- **Address scheme.** Superseded by Round 17: a site's address is reached at `/https/host/path?q#f`, and every address, a host without a dot included, has a reloadable URL.
- **The history rule** (`public/real-history.ts`, `test/real-history.test.ts`):
  - every real entry the shell makes stands for one tab's position in its own history, `{ tab, index }`, at that position's real URL;
  - the real entry the browser is on always stands for the active tab's current position, so the two address bars agree;
  - navigating in the active tab pushes a real entry; opening a link in a new foreground tab pushes too, so the real Back returns to the tab it came from;
  - switching tabs, closing one, and a page replacing its own address replace the current entry, since a browser adds no history for those;
  - the shell's Back and Forward use the real `history.back()`/`forward()` when the entry there stands for the tab's previous or next position, and otherwise move the tab and replace the entry;
  - the real Back and Forward bring back the tab and position the entry stands for, switching tabs if needed; an entry for a tab that's gone opens its address in the active tab in its current position's place; an entry the shell didn't make (a URL typed into the real address bar) opens in a new tab.
  So while you stay in one tab the real history is that tab's; after a switch it is where you've been, in order. Neighbouring entries are read from the Navigation API (`navigation.entries()`, each entry's state set with `updateCurrentEntry`) where the browser has it, and from a copy kept in `sessionStorage` elsewhere; traversals are heard by `popstate` in both.
- **Reload** keeps the device, persona and every device's browser (tabs, histories, the active tab) in `sessionStorage`, per real tab, as browsers keep a tab's session. Arriving at a URL: with a kept browser, the entry's tab at its position; an address the entry doesn't stand for goes to a tab already on that page (an OIDC return lands on the account tab) or opens a tab; with nothing kept, the address alone in one tab, or the two start tabs at `/`.
- The document's title is the active tab's.
- Not done (deep links offline: done in Round 17): a device switch isn't in the URL (a URL names a page, not who's looking, as a real browser's does not name its profile).

### Accounts in the shell

- The account page is the node's site, `⌂ this node`, at the node's own origin, drawn by `public/account/page.tsx`. The standalone `public/account/index.html` and `page.ts` are gone; their functions are modules: the account API (`api.ts`, every failure an answer with a reason), this browser's key (`device-key.ts`), passkeys (`passkey.ts`), and invites (`MakeInvite`, used on the account page and in node settings).
- Callback URLs stay real server routes and hand off to the shell: an invite or setup link (`/account#invite=…`), a sign-in link (`/account/magic#…`) and an OIDC return (`/account#signed-in`, `#linked`, `#error=…`) are answered with the shell, which opens the account page at that address. Once a token is used, or a message read, the tab's address is replaced with `/account`, so the token leaves both histories.
- Per-site account surfaces link to it, as Discord's and X's settings live in the app: the profile menu's "Account and sign-in" opens it in a new tab (as Chrome's "Manage your account" does), and the lock's popover has "Your account here · Manage", or "Not signed in on this node · Sign in".
- The OAuth consent page (`/oauth/authorize`) stays a page of its own, as real providers' consent pages are; its stylesheet is inline, since `page.css` is gone.
- Outcomes are said beside the control that caused them, and a change of state (signed in, out, up) is said at the top of the page drawn after it.

### Menus

`public/menu.ts` (`useMenu`) is how every menu and popover behaves: opened by a press on its button; closed by choosing in it (the caller), Escape or a press outside (interact's `dismiss`), or focus moving to something outside it (a `focusout` whose new focus is outside; a press on nothing focusable is left to `dismiss`); never by the pointer leaving. It's drawn by interact's `popover` in the top layer, so a space's frame no longer clips it, kept on screen below or above its button, and focus moves into it as it opens (`focusWhen`). The profile menu, site information, Invite people, the reaction picker and the repost menu use it; the colour picker and palette already used the same interact pieces. Choosing a theme or a toggle in the profile menu closes it, as choosing a checkable item closes a menu on macOS and in Chrome.

### Node administration

- `src/accounts/settings.ts`: sign-ups (open or invite), who may invite (members, the owner and admins, or the owner), SMTP (host, port, TLS mode none/STARTTLS/TLS, username, password, sender), the providers people sign in with, and the apps that sign in with the node. Each comes from the environment when the operator set it there, and is then read-only with the variable shown; otherwise from what the settings page saved. New variables: `SMTP_TLS`, `SMTP_USER`, `SMTP_PASSWORD`; `INVITES` takes `admins`.
- **Stored** where accounts are, in the account store (`settings`/`putSettings`), which is **memory only**: a restart loses settings, as it loses every account. Every request reads them again, so a change takes effect on the next request without a restart: `Accounts` asks a `policy` function, the OIDC client a `providers` function (its discovery cache is keyed by id and issuer, so an edited issuer is discovered again), the provider a `clients` function, and mail is sent through the server the settings name at the time.
- **Secrets** are never sent back: the settings page sees whether a password or client secret is set, not what it is; an app's secret is answered once, when it's made. A field left empty keeps the saved secret.
- **Roles.** The owner and admins read and change settings, list members, and list and revoke any invite; only the owner makes or removes admins. Admins are a new store record (`admins`, `setAdmin`). Members and invites are listed by scans (`accounts()`, `invites()`), the store's only scans.
- **SMTP** (`src/accounts/smtp.ts`) now does STARTTLS (RFC 3207), TLS from the start (RFC 8314 §3.3) and AUTH PLAIN (RFC 4616); certificates are checked against the host except for a server on this machine. Every failure is a sentence for the person: nothing listening, a name that doesn't resolve, a refused password, a server without STARTTLS, a rejected sender or recipient.
- **The page** (`public/account/node.tsx`, `<origin>/account/node/<section>`): sections down the side as a server's settings are on chat platforms: Overview (address, version, updates, the node's discovery URL), Sign-ups, Members, Invites (with making one), Email (with Send test email), Sign-in providers (add, edit, remove, Test: the discovery document is fetched and checked), Apps (add with a secret shown once, remove). Signed out or not an admin, it says who may and links to the account page.
- **Update status**: the launcher tells the node nothing, so the overview says updates aren't reported. Having the launcher pass its state (current, available, failed versions) to the node is left open.

### No console-only errors

- A sign-in link that can't be sent says so in the form, why in plain words, and where it's fixed ("Whoever runs this node can set up email in Node settings → Email", linked). The send is awaited: a link is sent to every well-formed address, so waiting tells nothing about which have accounts; it answers 503 with `fix: "email"`.
- An OIDC sign-in that can't start returns to the account page with why.
- Grants an invite couldn't make are said after joining or accepting.
- The site-information popover says when the node isn't answering; Invite people says when the browser refused to copy.
- Every account and settings request that fails, the node not answering included, is said where it was made (`public/account/api.ts`).
- Not changed: `src/device.ts` and `src/relay.ts` log subscription and socket failures that no one's action caused. Every other action's failure is said in place since Round 17.

### Tested

- `test/node-settings.test.ts`: who may read and change settings and make admins; a change taking effect on the next request; the operator's environment shown and read-only; no secret in what the page reads; the sign-in link refused with why when no mail server is set and when nothing is listening, and the test email's failure; listing and revoking invites.
- `test/real-history.test.ts`: the traversal and arrival rules, and addresses mapping to real URLs and back.
- `test/passkeys.test.ts` now drives the account page inside the shell, on the demo node.
- `scripts/browse.ts`: the profile menu, site information, Invite people, the reaction picker and the repost menu each open on a press, stay open when the pointer leaves, and close on Escape (the profile menu also on a press outside); a site's real URL; the real Back and Forward and the shell's Back; a reload keeping the tab; Forward after a reload; a deep link in a fresh browser; Account and sign-in opening in a tab; the sign-in link refused in the form with where to fix it; the owner setting up SMTP in node settings against a local mailpit, the test email arriving there, and the same form then sending the link; the members and invites lists; the setup and invite tokens leaving the address once used. The click-through now takes a free port (or `BROWSE_PORT`) and runs its own mailpit.

### Left for the user

1. Whether the real Back after a tab switch should switch back to the other tab (as now) or stay in the active tab and leave the real history.
2. Where settings and accounts are kept durably: both are in memory.
3. Whether admins may do everything the owner may except making admins (as now), and whether there are more roles (a moderator who only manages invites and members).
4. Removing a member: built in Round 17.
5. Update status from the launcher.
6. A real mail server's TLS was not tested here: mailpit ran without TLS or AUTH. STARTTLS, implicit TLS and AUTH PLAIN are written to their RFCs and untested.

## Round 17 — gaps

The user asked for the gaps earlier rounds left open to be closed. Everything below marked *provisional* is mine, for the user to confirm.

### Durable storage

- **The core** is pinned at the `storage` branch, commit 6d151de (`flake.nix`, `?ref=storage&rev=6d151de7a350f73b3b59950267a1480cce8af326`), since another agent is still committing there.
- **The relay's data** (`src/store.ts`) is format 2: a directory with the core's disk store (`ops/`, opened by `World.openDisk`), blobs as files (`blobs/<hash>`, each written to a temporary file, fsynced, renamed, and the directory fsynced), and a `format` marker written last. The relay syncs after every batch it takes, before it answers anything after it, so a device's `sync` is answered only once what it sent is on disk. When the core reports its store failed (`failure()`), or a sync throws, the relay closes every connection, answers 503, and the process exits 1 so the service manager starts it again, which opens the store again (the core takes nothing more after a failure).
- **Format 1 is upgraded** on open: the log is moved to `<path>.v1`, where it stays, and replayed into a new format-2 directory at the same path; an upgrade interrupted before its marker is written starts again from the kept log. *Provisional:* this release both reads format 1 and makes format 2, against Round 10's rule of two releases, because format 1 is the in-memory replay this round removes. Going back one release means running it on the kept `.v1`, without what came after. The `--data` path in the units and the image is unchanged (`relay.log`, now a directory), so an installed relay upgrades in place.
- **Data from a newer version** is refused, untouched, with exit 78, which the units don't restart on. That is now 78's only meaning.
- **Accounts** (`src/accounts/store.ts`, `openStore`): the same `AccountStore` shape, kept as a snapshot replaced whole and a journal of every changing operation since it, appended and fsynced before the operation's promise resolves. Operations run one at a time in the order called, so nothing is answered from a change that isn't on disk yet. A record is framed with its length and a CRC-32 (`src/durable.ts`): a torn last record is cut off on open; damage with records after it refuses to open. Opening folds the journal into a new snapshot, under a new journal generation, so a crash between the two never replays a journal twice. After a failed write the store refuses everything until opened again. *Provisional:* one fsync per write and no group commit; the whole state is also held in memory, which at the sizes accounts reach on a friend group's node is small, and isn't at a platform's.
- **What's kept with accounts:** accounts, methods and their claims, sessions, one-time records, provider tokens, invites, the owner and setup link, admins, node settings, the provider's signing keys, and the pepper when `ACCOUNTS_PEPPER` isn't set (made once, in `<data>/accounts/pepper`; recovery codes and pairwise subjects depend on it). The demo keeps all of it with `--data DIR` (`DIR/relay`, `DIR/accounts`). *Provisional:* the demo's scenario is still made at every start, so each start adds its seeded things to the relay again.
- **Signing keys** (`src/accounts/provider.ts`): the oldest key not retired signs, one newer is always published, and a key is retired after `LIFETIME.providerSigningKey` (30 days, *provisional*: no source sets it), staying in the JWKS until `ACCESS_MS` after that, when every ID token it signed has expired. So the next key is in the key set a whole period before it signs. Private keys are kept as JWK in the account store, unencrypted, readable by whoever can read the node's data (*provisional*).
- **Not durable: the beings' keys** (CORE-FINDINGS 14). An account survives a restart and signs in, but the node's device no longer holds its being's key, so the account can read nothing as it and post nothing. The demo's personas are made again at every start, with new keys.
- **Paging and the catalogue.** `src/paging.ts` pages with the core's cursor, `positionIn` and `countIn`, not by listing everything newer. The device's catalogue is gone: `backlinks` and a thing's `refs` come from `relatedTo`, the kinds from `heldOfKind`. Counting held things by kind (`/api/devices`) is still a pass (CORE-FINDINGS 15).
- **The memory refusal is gone.** It predicted memory from the log's size, and memory no longer follows the data's size. Measured, `scripts/probe-relay.ts` pushing one channel to a relay process on this machine (native backend), once each:

  | | before (master, log replayed into memory) | after (the core's disk store) |
  | --- | --- | --- |
  | RSS after taking 50,000 messages | 401 MB | 220 MB |
  | restart until `/healthz` answers, 50,000 | 1,093 ms | 1,096 ms (nothing flushed yet: the core replays its buffer) |
  | RSS after the restart, 50,000 | 451 MB | 373 MB |
  | RSS after a reader paged all 50,000 | 1,288 MB | 1,083 MB |
  | RSS after taking 200,000 | 1,256 MB | 248 MB |
  | restart, 200,000 | 4,242 ms | 426 ms |
  | RSS after the restart, 200,000 | 1,402 MB | 239 MB |
  | data on disk, 50,000 | 28 MB | 28 MB |

  Memory now grows with what a relay serves rather than what it holds (CORE-FINDINGS 18), which a check at start can't predict. `memoryMax` in the NixOS module stays, as a limit the service manager enforces and restarts under.

Tested (`test/restart.test.ts`, `test/formats.test.ts`): a relay process stopped and started keeps its ops and a blob; a relay killed with SIGKILL while a device writes as fast as it can keeps every message whose `sync` it had answered; accounts, a session cookie, a node setting, an invite (used after the restart), a recovery code (so the pepper) and a device key's sign-in survive a restart of the account node; an account store killed with SIGKILL mid-write by a separate writer process keeps every write that process had been told was done; signing keys are the same after a reopen, rotate on time, and leave the key set once their tokens have expired; a format-1 log upgraded with everything in it and the log kept; an interrupted upgrade done again; a newer format refused untouched. The NixOS VM test now checks the newer-format refusal (exit 78, not restarted) instead of the memory refusal.

### SMTP over TLS

- **Tested** (`test/smtp-tls.test.ts`) against mailpit on free local ports, with a certificate authority and certificates made by openssl for each run: STARTTLS (RFC 3207) with AUTH PLAIN (RFC 4616) delivers, read back through mailpit's API; TLS from the start (RFC 8314 §3.3) with AUTH PLAIN delivers; a self-signed certificate, a certificate from an authority the sender doesn't trust, and a certificate for another name are refused; a wrong password is refused over both; STARTTLS asked of a server that doesn't offer it is refused. Each refusal is checked for the sentence the person sees. This closes Round 16's item 6.
- **Certificates are checked on this machine too.** Round 16 skipped the check for localhost, 127.0.0.1 and ::1, which hid a bad certificate from the person and couldn't be tested. A local server without a proper certificate is reached with TLS "None". `sendSmtp` takes the authorities to trust (`Trust`, default the runtime's bundled roots); an operator adds a private authority with `NODE_EXTRA_CA_CERTS`, which Bun honours. *Provisional*: no node setting for trusted authorities.
- **Said in plain words**: a certificate no trusted authority vouches for, one for another name, an expired one, and one not yet valid each have their own sentence instead of "check the TLS setting".
- **Fixed**: text the server sent in plain after agreeing to STARTTLS was kept and could be read as the reply to the encrypted EHLO; it is now discarded (RFC 3207 §4.2). A STARTTLS handshake that stalled waited forever; it now fails after the timeout. An IP address is no longer sent as the TLS server name (RFC 6066 §3). Neither of the first two is covered by a test: mailpit doesn't inject text or stall a handshake.
- openssl is in the dev shell, for the tests' certificates.

### Real paths, and deep links offline

- **Address scheme** (*provisional*). A web address `http(s)://<authority><path>?q#f` is reached at `/http(s)/<authority><path>?q#f` on the node (`/https/murmur.social/@id`, `/https/foo/x`, `/http/[::1]:8080`); any other address at itself escaped as one path segment with its first `:` kept (`/about:keys`; one without a `:` past its first character gets a `:` in front); the account pages keep their paths; `/` is the start. No node route's first segment is `http`, `https` or has a `:`, so a site's host can be anything, `foo`, `account` or `sw.js` included, and every address round-trips: `addressOf(realPath(a)) === a`. Before, sites were `/host/…`, told from node routes by a dot, so `https://foo` couldn't be reloaded; old `/murmur.social/…` URLs are now 404s. A host of `.` or `..` (a dot segment in a path) goes by the escaped form. Typed http(s) addresses are normalised as browsers do (`https://foo` → `https://foo/`).
- **One rule.** `public/real-paths.ts` defines the layout and which real paths are the shell's (`isShellPath`, `isAccountPage`, the account pages' headers). The server (`src/ui.ts`), the account routes and the shell (`realPath`, `addressOf` in `public/urls.ts`) import it; the service worker is bundled with it (`bundleWorker`, `src/ui.ts`; the packaged release bundles it minified).
- **Service worker.** A navigation to any shell path is answered with this build's cached page, the account pages with their no-framing headers added, so offline they still can't be framed. No other navigation, and never the API, is answered from the cache. Shell navigations are now cache-first, as `/` was; account pages used to go to the network. Offline the shell loads but the node's API doesn't, so it shows "Loading…"; drawing tabs without the node is left open.
- Tested: `test/real-paths.test.ts` (about 4,900 addresses, hosts with and without dots, named after node routes, with ports, IPv6, userinfo, every kind of path, query and fragment, other schemes, unparseable strings, go to a real path and back unchanged and are the shell's; the node's own routes aren't; the demo server answers accordingly, account pages with `x-frame-options: DENY`; the served worker, run with stub globals, answers exactly the shell's paths); `test/real-history.test.ts` with the new paths and dotless, port and IPv6 hosts; `scripts/browse.ts`: `https://foo/x` typed has the real URL `/https/foo/x` and a reload lands on it, and with the network offline after the worker is active, `/https/murmur.social/@wren`, `/https/foo/x?q#f`, `/about:keys`, `/account` and `/account/node/email` load the shell from the worker while `/version`, `/api/devices` and `/murmur.social` aren't answered from the cache.

### Failures said where they happen

- Every action outside the account code now says its failure beside the control that caused it, in plain words, and never only in the console or a toast. `act`, `inviteTo` and `removeFrom` (`public/api.ts`) answer every failure, the node not answering included, as `{ ok: false, reason }`; `readable` turns the core's reasons into sentences ("needs write" → "You aren't allowed to do that here: it takes write access, which you don't have."). The toast now only says an update is ready.
- `public/failure.tsx` is the one mechanism: `useFailure` keeps a failure under a key until the next attempt there answers, applies only the latest attempt's answer, and `<Failed>` draws it as the existing inline `.problem`. Actions taken away from their control (the like key, double-clicking an image, the item tools' quick reactions) use a key per item that the item's reactions read; the owner-style key opens the site-information panel when it fails, so the failure is said there.
- Covered: posts, replies (inline and in the thread panel), reposts and quotes, reactions, follows (profile and who to follow), game moves and joins, list entries, page titles, blocks, sub-pages, duplicates, links, new pages, renaming a conversation, a new DM, a message from a person card, making a space or a channel, a space's name, description and roles (grants and revokes), identity fields, density, toggles, removing someone from a space (Remove people), the layout editor's save and reset, the look editor's publish, and the theme, icon, motion and owner-style preferences. Settings now answer their outcome (`setSetting`, and each module's `setting.set`). Invite people already said its reason; it now gets one when the node isn't answering too.
- *Provisional*: where each message sits: under the composer, reply box, board, list field, page actions, block, link picker, New page, rename field, the dialog's footer (new DM, making a space), each settings field, the roles table, the density choice, the removed member's row, after the toggle, beside Publish and the layout editor's status, Follow, the owner-style checkbox, and under the theme, icon and motion choices in the profile menu.
- Controls draw what the node holds, so a failure leaves them as saved; text a person wrote is put back or kept (posts, replies, quotes, list entries, a person-card message). Changed to match: the theme menu closes once the choice is saved, not before; a quote's writer stays open when it fails; a follow fetches posts only after it succeeds; making a community or server stays in its dialog when the space or its first channel can't be made. *Provisional*: a block's text that couldn't be saved stays in the field beside why and goes with the next save, rather than being rolled back. The create-channel field closes before the answer, so a refused name is said under the space menu and the name has to be typed again.
- The action endpoints (`/api/act`, `/api/invite`, `/api/remove-member`, `/api/meet`) answer every failure as `{ ok: false, reason }`; the read endpoints keep `{ error }`. Bad base64 in `attach` is a bad request, not a 500.
- No UI sends `attach`, so uploads have no control to say a failure beside.
- Not changed: the account pages keep their own `useOutcome`/`Said` (busy, done and the email fix link), so there are two mechanisms. `preact/compat`, imported by `public/space/frame.tsx`, makes `onChange` on text inputs fire per keystroke, so a page title, a space's name and identity fields are saved on each keystroke.
- Tested: `test/failures.test.tsx` (happy-dom, the real API client over a stubbed `fetch`): every action above, Remove people included, except the layout and look editors, the person card, a new DM and the menu's channel, refused by the core and with the node down, said inside its control's own element, with the control as saved or the text put back; non-JSON and `{ error }` answers read as reasons; only the latest attempt's answer said. `test/action-answers.test.ts`: a core refusal and every bad request to the action endpoints answered with a reason. `test/look-editor.test.ts`: a refused and an unanswered publish said beside Publish. `scripts/browse.ts`: a refused chat message said under the composer with its text put back; a theme that couldn't be saved said in the profile menu, with the saved theme still chosen.

### Removing members

- **From the node** (Node settings → Members → Remove; `node/remove`). The owner and admins remove a member; nobody removes the owner or themselves, and only the owner removes an admin. The store checks the owner and admin conditions in the same step as the removal (`removeAccount`), so a concurrent promotion can't slip past.
- *Provisional:* **the account record is deleted, not marked removed.** Its methods and their claims, its admin mark and its record of received grants go with it in one step. Its sessions and provider tokens stop at once, since both are checked against the account. Its methods' claims are freed, so none of them signs in to it again, and a new invite can make a new account with the same passkey, key, address or provider account: removal isn't a ban. The account's beings stay in the world with their history, and their keys stay on the node's device, where no account may act as them. A ban from the node (keeping the claims) is left for the user. The removal is journaled like every other change, and a restart keeps it.
- **Grants received through invites are revoked through the core.** Each grant an invite makes is recorded on the account (`addReceived`: the being, the granter, the scope and the role). On removal each is revoked as the being that granted it (`revoke`, no `deny`), through whichever device on the node holds its key, and judged by the core. The page says which it couldn't revoke and the core's reason ("read on side room (needs admin)"). A removal that lands while an invite is still granting has the grant taken back as soon as it's made. Roles the beings got any other way aren't touched. A role revoked here is gone even if the being also had it from elsewhere, since the core keeps roles as a set.
- **From a space** (a kick: "Remove people" in the space's menu, beside "Invite people", opening the `remove-people` module; `/api/remove-member`). It revokes the membership roles (`MEMBERSHIP`, read and write, `src/membership.ts`) through the core, write first, without `deny`, so a new invite lets them back. Only the core decides who may; a refusal is shown in that member's row with its reason ("You aren't allowed to do that here: it takes an admin, which you don't have."), as every failure is (Failures said where they happen). The menu entry shows under the same condition as Invite people, a direct admin grant (finding 13), and only where the composition has a space menu and the module (the server and chat presets today, so not forums or vaults, as with Invite people). A kicked admin keeps admin, and the outcome says so. Ops their device makes before it sees the kick aren't stopped (`cancel` isn't used). Whether a kick should also take admin, mod or cancel concurrent ops is the user's.
- A principal whose last role is revoked stays in the core's roles map with none; the spaces' member lists now skip such entries (`beingsIn`).
- *Provisional UI:* a Remove column in Node settings → Members (shown for members to admins, for admins too to the owner, never on the owner's or your own row), with no confirmation step, as Revoke on invites has none; "Remove people" in the space's menu below "Invite people", opening a dialog over the space, in `invite`'s pattern, that lists the others holding read or write, each with Remove, and says the outcome under the list. Whether removing asks for confirmation is the user's.
- Tested: `test/members.test.ts` (who may and may not remove, both ways; a removed account's sessions, copied cookie and provider token stop at once; its device key isn't recognised; its space grants are revoked in the core and it can no longer fetch the server through the relay; a grant whose granter lost admin is reported refused with the core's reason; a kick revokes access in the core; a refused kick answers the core's reason); `test/restart.test.ts` (a removal kept across a restart); `scripts/browse.ts` (a removal in Node settings, the friend signed out on reload, and a kick from the server's menu, tomek leaving the dialog's list and the members list beside the server).
- Found, not fixed: `onScreen` in `public/menu.ts` measures a panel before it's shown, so it places it as 300px wide whatever its width. It made the bar's 360px popovers overflow the right edge; with Invite and Remove people now dialogs, no menu here is known to overflow, but any panel wider than 300px near the edge would.

### Back after switching tabs

*Provisional, as the user said:* the real Back after a tab switch switches back to the earlier tab (Round 16's rule). It matches what the real history entries stand for: each is one tab's position, in the order they were visited. This settles Round 16's "Left for the user" 1 for now.

## Round 18 — Solid and the floor

The user asked that the UI move from Preact to Solid through interact's `packages/solid` bridge, that every feature be a general module any site can use (a platform being only a preset composition, module options and a skin, so adding a platform touches no module), that platform actions be bundles of composable primitives rather than one platform's bundle, that each site's default skin have an identity of its own, and that the open defects be fixed. The coordinator relayed the user's standing authorisation for agents to make UI and architecture choices for these prototypes; every choice below marked *provisional* is mine, for the user to confirm. What the coordinator relayed as settled is under "Resolutions relayed by the coordinator", and is recorded as relayed, not as the user's own words, which this round didn't see.

### The migration

- **Compiling.** Solid's JSX is compiled by `babel-preset-solid` (`src/solid-jsx.ts`), a Bun plugin for the bundle (`bundleApp`) and, through `test/preload.ts`, for `bun test`. Bun's own JSX transform makes calls a runtime would diff, which Solid has no runtime for. Babel only removes JSX; Bun strips the types. *Provisional:* events are compiled without Solid's document-level delegation (`delegateEvents: false`), so a module's file runs without a document and handlers are on their elements, which shadow roots need no help with.
- **Solid's browser build under Bun.** Bun's runtime resolves `solid-js` to Solid's server build by its export conditions, and runtime plugins don't resolve bare specifiers, so the test preload puts the browser build in its place with `mock.module`. The bundle resolves it by the plugin. Both resolve one copy for the app and interact's bridge.
- **Reads are stores.** `createRead`, `createLoad`, `createThing` and `createProjection` (`public/space/read.ts`, `public/api.ts`) keep each answer in a Solid store and reconcile the next one into it by `id`, so a thing asked again is the same object and only what changed in it is drawn again; this is what lets a whole page re-read on every change without remaking its DOM. Each store gets its own copy of an answer, since reconciling writes into what it holds and answers are shared. An answer already held is there in the same pass that asks, as Round 13 requires. `Ready` (formerly `Show` in `common.tsx`) makes its children again only when the value is another thing.
- **Modules are made once per composition** (`Composed`), with `App`'s fields as getters over the current props and the view's own cells, so a module that reads the space, what's shown or a cell when it draws sees the latest. Wiring that read app state when modules were made (`space-menu`'s invite and remove entries, `space-settings`' and `profile-editor`'s look and layout tools, the icon function, links, the logo) was made into functions; those Needs are now accessors.
- **The windowed list** (`public/space/windowed.tsx`): each row is a Solid component made by the bridge's `componentItems`, placed and measured by `render`'s facets as before; its item follows the store as it changes. The `content` facet is no longer needed.
- **The shadow root**: the host is made in the page's own document. Elements from Solid's templates start in an inert document, whose shadow roots can't adopt the page's stylesheets (the click-through found this as "Sharing constructed stylesheets in multiple documents is not allowed").
- **Saving fields.** Solid's `onChange` is the native change event, so the page title, a space's name and description, identity fields and settings save once, on commit, not per keystroke (Round 17's open note about `preact/compat`). One rule, `saveField` in `public/failure.tsx`, saves a committed value and puts back what the node holds if the save is refused.
- **Surfaces stack.** Popouts, modals and the confirmation each close on Escape or an outside press through interact's `dismiss`, but only the one opened last: a press on a question a dialog asked doesn't close the dialog under it. Focus goes back to what had it when the surface opened, found through shadow roots (the document names only a space's host, so focus was lost on close before).
- **Found while porting, fixed:** a dropped tab is one change (the drag ending and the move), so its settle starts from where it was drawn; a new block takes focus as soon as it's made, not after its order is saved; a block's second save before the first's answer splices from what the first sent (two splices from the same old text made the core refuse "can't edit that text"); device and persona switch in one batch, so no read goes out as a persona the new device doesn't hold (the old code relied on Preact batching the two `setState`s); the icon scanner (`scripts/icons.ts`) finds only literal `icon("…")` calls, so the shell's icon accessor is called through a function named `icon`.
- The look editor's colour picker drops its hand-made "fitted" anchor for interact's `popover` with `inView`. The layout editor's overlay goes through Solid's `Portal`, which wraps it in one `div` in `<body>`.
- **Not kept:** `Logo` draws its figure once (nothing changes its mark today). A field that commits a change in the layout editor's inspector rebuilds the inspector, so focus leaves it. The colour picker, when it doesn't fit below its swatch, is moved up into the window rather than flipped above the swatch, so it can cover the swatch.

### interact

Added to interact on `list-gaps`, by its rules (one module, its own shapes, tests, `design.md`): **`inView`** (`packages/list/src/in-view.js`, commits 9079c89 and f635e6d, documented under Case 4). `popover` places its element against its anchor and can't know the element's size; menus near the window's right edge overflowed, and the prototype had two hand-made anchors that guessed a size (300 px). `inView`, beside `popover`, moves a shown element by the least that keeps its layout box (without transforms, so an element still scaled by its opening animation isn't misplaced) a margin inside the window, using its own `margin-left`/`margin-top` only, once everything that heard it open has (a microtask), and before the next frame after a scroll, a resize or a change of its size. `createMenu` (`public/menu.ts`) and the colour picker use it. The prototype's flake input moved to `list-gaps` at 8d91aa0.

### The defects found, fixed

- **Roomful's day dividers drew as a left column.** Cause: `.item` in `space.css` was still a fixed grid (`side head / side body / side foot`) from before Round 13, and beat the generic `[data-dir]` layout, so a message's column of regions put the divider in the side column. Items now lay out by their tree like every other region; the divider is a line across with the date.
- **Quipline's reposts drew as a quote card.** A repost is now an inclusion (below), drawn as the original with "X reposted" above it. A quote stays a post of one's own with the quoted post inside.
- **Quipline's composer had a markdown toolbar.** `composer` has a `tools` option (`auto`: where Enter is a new line; `on`; `off`); Quipline's are `off`.
- **Quipline's dates.** Older than a day reads "Nov 13" (with the year when it isn't this one), as `timeAgo` in `public/things.ts`.
- **Quipline had no Post button and no trends.** The nav's Post opens a composer over the page (`composer` `surface: "dialog"`); `trends` sits in the side column.
- **Menus near the right edge overflowed**: `inView`, above.
- **Text fields saved on every keystroke**: the change event, above.

### Each site's look

- *Provisional:* each site's default look is the Round 15 theme inputs set on the host of every space it draws, `:host([data-site=…])` (the frame names the site), in a cascade layer `site`, so the viewer's theme and an owner's stylesheet, both unlayered, win over it whatever their specificity. Quipline: Manrope, a tangerine accent on warm neutrals, round 16 px corners. Roomful: dark, Nunito, mint on deep green, 12 px. Threadhouse: parchment, Fraunces headings over Inter, violet, 5 px. Photoloop: DM Sans, teal on cool grey, 14 px. Jotter: cream paper, Lora headings over Inter, ink blue, 4 px. None is any platform's palette or type.
- *Provisional:* the fonts are variable fonts from Fontsource under the SIL Open Font License 1.1 (Manrope, Nunito, Fraunces, Inter, DM Sans, Lora), Latin and Latin Extended subsets only, shipped with the UI under content-addressed names (`src/fonts.ts`, served by `uiRoutes`, cached by the service worker with the shell, copied into the release). Nothing is fetched from elsewhere. Their `@font-face` rules are written into `chrome.css` when it's served, since a font face declared in a shadow root isn't used.
- **Not done:** an illustration per site. The marks (`public/logos.tsx`) are each site's own, but no site has original artwork of its own beyond its mark (empty states, headers); that is the part of "visual identity" still missing.

### Floor modules built

Each is a general module in the table, wired by hand, used by every preset that has the feature.

| Module | What | Presets using it |
| --- | --- | --- |
| inclusion (the renderer, `inclusion` in `public/things.ts`) and `included-by` | An item born in a container whose only content is an `includes` reference to another item is drawn as that item, with the including item handed to item parts as `via`; `included-by` says who included it ("tomek reposted"). The included item's own readers decide whether it's seen ("isn't shared with you" otherwise) | timeline, profile (Quipline's reposts) |
| `confirm` (with `public/confirm.tsx`) | Asks before an action that opts in goes ahead; Cancel, Escape and an outside press answer no. Node settings' member removal asks through the same piece | server |
| `moderation` (replacing `remove-people`) | The space's members, each with the space's actions; an action is a bundle of primitives named in the composition (`revoke-membership`, `revoke-roles`, `deny`), each one or more of the core's own acts made as the viewer, with an optional question first. Roomful's Kick is `revoke-membership`; its Ban is that and `deny`. The server's `/api/remove-member` (a kick bundled on the node) is gone: a kick is two `revoke` acts through `/api/act` | server |
| `space-profile` (kind `overlay`) | A member's own fields for one space (nickname, pronouns, flair), a thing the member makes and owns, born in the space so its readers get it; it names only its maker. Bylines and member lists show the nickname there (their `nameOf` Need) | server (Roomful's nickname, from the server menu) |
| `trends` (with `trends` in `src/search.ts`) | Tags and longer words more than one author wrote lately, as the reader reads them, each leading to a search | timeline, profile |
| `composer` options `tools`, `surface`, `into` | The formatting toolbar or none; drawn in place or as a dialog the site's main button opens; writing into what's shown or one's own posts | timeline, profile |

Also *provisional:* wiring may ask for every entry of a module (`of.all`), so the nav's Post button opens the dialog composer only where the composition has one. Moderation's and the profile's dialogs keep the `remove-people-*` hooks the stylesheet and click-through use.

Tested: `test/moderation.test.tsx` (each bundle's acts in order, nothing done on a no, what's kept said, an unknown primitive refused at load); `test/overlay.test.ts` (an overlay read by the space's readers names only its maker); `test/search.test.ts` (trends, as the reader reads them); `test/members.test.ts` (a kick as the core's acts, and a refusal's reason); `test/failures.test.tsx` (moderation refused and with the node down); the click-through (the Post button's dialog, trends, a server nickname in bylines and the member list, a kick that asks first, a node removal that asks first).

### Resolutions relayed by the coordinator

The coordinator relayed these as settled by the user's rules (no monolithic bundles; never "a or b" where both are general). They are recorded here as relayed; the user's own words weren't seen this round.

- **AG-22, inclusion.** A container can include a reference to any item, its own or anyone else's, with the item's own permissions still deciding who sees it. Born-in membership stays as it is; inclusion is beside it. Crossposts, announcement follows, quote posts, shared playlists, boards and feeds are bundles over inclusion. Built as floor, above; only reposts use it so far.
- **Identity.** Not per being or per site: a being carries its profile; any space can carry a per-member overlay of profile fields (Discord's server nickname and avatar, per-community flair); a person can hold many beings, and linking them is optional. Per-site identity is an overlay at the site's spaces. The overlay is built, above (nickname, pronouns, flair; not avatars).
- **No runners.** In the model there's no difference between a bot and a person: both are beings acting through keys, and who or what holds a key doesn't matter to the model. Bots are beings whose keys a program holds, wherever it runs, with the same identity, roles, invites, permissions and moderation as anyone; a "bot" badge, if shown, is a profile field the being sets. Scheduled sends are a being's own key or a delegated key acting later, the same machinery as any delegation. Expiry and disappearing messages need no actor: readers and replicas enforce them. Feed generators are beings publishing lists by inclusion.
- **AG-5, deletion** goes to the core: GDPR erasure and COPPA deletion alongside signed history. Nothing is built for it here beyond what the core exposes.

### Waiting on the core

- **Deletion (AG-5):** deleting a post or message for everyone (CMP-08), disappearing messages and view limits in their honest form (PRV-03, PRV-04), retention (PRV-06), account deletion (DAT-02), trash (DAT-06), deleting a space (COM-27), and the content-range primitive of moderation (MOD-07).
- **Expiry at create** (CF12, `until` on genesis grants ignored): ephemeral items whose end readers and replicas enforce (MED-13 stories' end, PRV-03), temporary bans (MOD-03's "for a time", MOD-04 timeouts), invites' grants made at once.
- **Narrower delegated grants** (CF10, `self` all or nothing, and `delegate` without attenuation): scheduled sends and reminders by a delegated key (CMP-05, MSG-21, NTF-11), bots and webhooks with only the rights they need (INT-01, INT-02), apps acting for a person (INT-06).
- **Rights per prop and overwrites** (AG-2, AG-3): moderators who aren't admins, pinning and locking, channel permissions, joining a community without an invite.
- **The search index and trusted counts** (CF14, CF3): trends and search past one device's stand-in.

### Left for the user

1. Whether the site looks are right (each is mine), and illustrations for them.
2. Which bundles each platform's moderation offers beyond Roomful's Kick and Ban (Threadhouse's ban and removal reasons, timeouts once expiry works).
3. Which overlay fields each site offers and where (Roomful's nickname is in the server menu; Threadhouse flair has no control yet).
4. Whether a kick or ban should also take admin or moderator roles (`revoke-roles` is there to bundle).

### Remaining defects, by looking at every site (see the screenshots)

- Every site: no illustration of its own; avatars are initials on a hue, as before.
- Roomful: no unread markers or typing (Round 13's list stands).
- Quipline: Explore, Notifications, Messages and Bookmarks still have no pages; no view counts, bookmark or share. Trends rank plain words people happen to share ("genuinely", "eleven") beside tags: with no topics or phrases in the stand-in index, words written by two people are as much a trend as a tag.
- Threadhouse: Join can't be used (needs per-prop rights); no user pages; flair has no control.
- Photoloop: no post modal, profile grid or highlights.
- Jotter: blocks are separate editors; the page buttons look like a form's.
- Two click-through steps failed now and then and passed on the next run, causes not found: the layout editor not appearing after its button was pressed (once in about ten runs), and going to a profile not being seen as a view transition within the check's 1.2 s (twice). The final run passed all 182.

## Round 19 — floor

The user asked for the floor of general modules to go on: notifications, mentions, mute, block and restrict, attachments, editing, link previews and emoji, then the pages still missing (Quipline's Explore, Notifications, Messages and Bookmarks; Photoloop's post modal and profile grid; Jotter as one document; Threadhouse flair; an illustration per site), each a composition of floor modules, and fixes to trends, Quipline's side column and two flaky click-through steps. Everything below marked *provisional* is mine, for the user to confirm. Four parts were built by agents working beside this one on their own branches (parity, the fixes, Jotter, and attachments, editing and previews), merged here; their choices are recorded as theirs.

### The user's words, relayed by the coordinator

Recorded as the user's own, as the coordinator relayed them during the round.

1. **Inclusion also comes by copy.** "Some platforms copy instead of referencing. Discord's announcement follow posts a copy into the follower's channel, with provenance and only limited source details visible. So inclusion must support: by reference, where the item's own permissions govern who sees it; by copy with provenance, where the copy gets its own permissions and the source details carry their own, limited, visibility. Both are options of one capability, at full strength. Map every platform's crosspost, follow and repost onto them."
   Then, as a correction: "don't build inclusion as 'one capability with two modes'. That's a closed enum. Reference and copy aren't modes; they fall out of primitives that already exist: a reference is an item whose content is a relation to another item; a copy with provenance is a new item made by the includer, holding copied values plus a provenance relation to the source. Each part (the item, its props, the relation) has its own visibility. So every variant comes from the same parts with no mode switch: references, snapshots, live mirrors, partial copies, quotes, copies whose source details only some can see. Platform presets bundle them. If something is needed that the primitives can't express, record it as a gap. Don't add a mode. Apply the same check to anything else you're tempted to build as an enum of behaviours."
2. **Identity isn't 1:1.** "'A being carries its profile' was wrong. Profiles are things of their own. Beings and profiles relate many-to-many, so one being can have several profiles and one profile can be presented by several beings (team, brand or shared personas). The per-space overlay is one case of that relation, not a special mechanism. If the core can't express it as relations without special cases, record that in CORE-FINDINGS."
3. **No difference between a UI and a bot.** "A UI is a program acting with a person's capabilities, and so is a bot, a script or an adapter. So the web UI must have no privileged paths. Everything the UI can do must be available to any program through the same API and the same auth: delegated keys or tokens, not only cookie sessions. That includes account and node-settings endpoints and every action. Audit for UI-only capabilities, fix them at the root, and test parity by driving key flows with a non-browser client."

### Sharing from parts (the user's 1)

`share-to` puts an item into another place as a new item of the sharer's, from the same parts every variant is made of, named in the composition: `copy` (the source's props copied: a snapshot, a partial copy, or none), `relate` (relations from the new item to the source: `includes` draws the source in its place and lets the source's readers decide; `reposts` draws it inside, quoted), `provenance` (the readers of a record born in the new item, a `provenance` thing holding a label copied from the source's place, the source's time and a `source` relation; none, and no record is made) and `title`. `provenance` draws the record for those who may read it, and a way to the original only for the original's own readers. No mode is chosen anywhere: each preset lists parts.

| Platform action | Parts (as the preset bundles them) |
| --- | --- |
| Discord Forward (Roomful) | `copy: [text]`, `relate: []`, `provenance: [read@{into}]`: a copy whose readers see "Forwarded" and where from; the original only to its own readers |
| Reddit crosspost (Threadhouse) | `copy: []`, `relate: [reposts]`, `title`: a titled post quoting the source, which its own readers decide |
| X repost (Quipline, Round 18) | a new item with only `includes` |
| X quote (Quipline) | a post of one's own with `reposts` |
| Discord announcement follow, Telegram channel forward to followers | `copy` and `provenance` as Forward, but made by a program holding a being whenever the source posts: not built, since no such program runs here (the user's 3 makes it an ordinary being with a token) |
| A live mirror | `includes` alone: the source's later edits show |
| Copies whose source details only some can see | `provenance` with narrower readers than the copy's (tested: a reader of the copy outside the record's readers sees the copy alone) |

What the parts can't express: the new item can't copy an attachment's bytes by reference, since a blob is opened through the scope it was attached to; a copy with pictures has to attach them again (not done). The born-in container of the source isn't in a view (CORE-FINDINGS 20), so the label is the place the sharer saw it in.

### Profiles, many-to-many (the user's 2)

- A **profile** is a thing of kind `profile` (fields name, handle, bio, pronouns, banner, flair; `for` a space or none). A being **presents** a profile when it relates to it by `presents` and the profile relates back to it by `presenter`; neither half alone counts, so a profile can't claim a being and a being can't claim someone else's profile (`presents` in `src/views.ts`). One being presents several (everywhere, one per space); one profile is presented by several beings.
- **Resolution** is one operation, `profileOf(being, space)`: the being's first profile for that space, each empty field from its first profile for everywhere. Views give every being its profile (`Thing.profile`), names and handles come from it, and `profiles` (a projection) answers how each member is shown in a space. The being's own `name` is only the label it was made with.
- **The per-space overlay is gone**: Roomful's server nickname and Threadhouse's user flair are profiles `for` the space, born in it so its readers get them. *Provisional:* overlays stored before this round aren't read (the demo makes its world afresh each start).
- **Sharing a profile**: Edit profile (Quipline) and My account (Roomful) list who presents it, add someone by handle (the profile names them) and list profiles others shared with you to present (you relate to it). *Provisional* UI.
- The seed's beings each present a profile born in themselves; search finds a being by the profiles it presents, so a profile's edit moves the being's entry.

### No privileged UI (the user's 3)

Built by the parity agent (`floor2-parity`). The audit found: every account, node-settings and hosted-device endpoint took only the `as_session` cookie; sign-ins answered the session only as `Set-Cookie`; every account POST required the node's own `Origin`, which a program doesn't send; and the hosted device's `/api/act` and `/api/invite` took a cookie with no Origin check (a CSRF gap, guarded only by SameSite=Lax). Fixed at the root: one credential rule, `credentialOf` in `src/accounts/http.ts`, takes `Authorization: Bearer <token>` or the cookie (the cookie ignored when a bearer is present); a sign-in asked with `bearer: true` answers the token in its body; CSRF rules apply only to cookie-authenticated requests (any request carrying another origin's `Origin` is refused; a cookie request must carry the node's own; a bearer request needs none). Tokens (`tokens/make`, `tokens`, `tokens/revoke`, and "Tokens for programs" on the account page): *provisional* — a session record with limits, `beings` (some of the account's, or all) and `admin` (node rights, off unless asked); 90 days by default, a year at most, no idle end; a token never makes a wider one; a limited token can't manage tokens or methods; sign-out-everywhere and removal end them. `test/parity.test.ts` drives a demo node with plain `fetch`: setup by the printed link with a program's own key, an admin token changing a setting and listing members, an invite joined by a second program, a limited token posting, liking, following, reading views and projections, refused for another being and without a token, and a demo device's `/api` used the same way. Blocked on the core: a key per program in the world, which history would show as "being (via program)" and every replica would enforce (CF9, no key import; CF10, `self` all or nothing).

### Floor modules built

Each is a file in `public/space/modules/`, a line in the table and the catalog, wired by hand, with narrow Needs.

| Module | What | Presets using it |
| --- | --- | --- |
| `notifications` | What concerns the viewer (below), under tabs of causes, worded, iconed and grouped by options, places limited to the site's own (`within`), drawn whole for replies and mentions, unseen marked and then seen | Quipline (Notifications page), Roomful (Inbox) |
| `notify-settings` | A level per space, per shown place and, inside items, per item; levels are named lists of causes in the options; "Default" leaves it to the place around | Roomful (header bell), Threadhouse (community bell, Follow post) |
| `mentions` | `@handle`, `@role`, the words for everyone: suggested while writing, drawn over words (`.mention[data-mention]`), the item marked for whom it reaches | Roomful, Quipline (posts, messages), Photoloop |
| `emoji` | Every Unicode emoji (emojibase-data 16.0.3, MIT, generated into `public/emoji/emoji.gen.ts` by `scripts/emoji.ts`) found by name and shortcode; a space's own (items of kind `emoji` with a picture) drawn in words as `:name:`, offered on pickers and suggestions; in the layout the space's emoji settings | Roomful (from Server settings), Quipline and its pages (suggestions only, `most: 0`) |
| `person-actions` | Mute, block, restrict and the like as bundles of primitives (`mute`, `quiet`, `restrict`, `deny`), each undone by its inverse | Quipline (post "…" and profile), Roomful (hover tools), Threadhouse (post head), Photoloop (post head and profile) |
| `muted` | An item by someone the viewer muted folded to a line that opens it; without it such items aren't drawn | Roomful ("Blocked message") |
| `saved` | Bookmarks: a place of the viewer's own no one else reads relating to what's saved; button in items, list in the layout | Quipline (posts, Bookmarks page), Photoloop (Save) |
| `share-to`, `provenance` | Above | Roomful (Forward), Threadhouse (Crosspost) |
| `gallery` | What's shown as a grid of pictures with like and comment counts on hover, opening each | Photoloop (profile) |
| `post-modal` | One item opened over the page, drawn whole by the space's item tree, with previous and next | Photoloop (profile) |
| `post-flair` | A label a post's author picks from the place's list, as a pill; in the layout, the list to edit (from Mod tools → settings) | Threadhouse |
| `attachments`, `edit`, `link-preview` | Built by the media agent: files, images and video from any composer with progress and failure in place; editing one's own items with an edited marker and versions from the core's op history; OpenGraph cards fetched at the node's edge (EDGE), tested against a local fixture server | Roomful, Quipline, Threadhouse, Photoloop (as each platform shows them) |
| `document`, `page-actions` | Built by the Jotter agent: a page as one document in interact's editor over its blocks, through interact's new `segments` module | Jotter |

Options added to existing modules, each data, not a mode: `profile` `of` (which of the being's places it shows) and `tabs`; `reactions` `any` (any emoji besides the offered values); `site-nav` `notices` (which places' notices its badge counts); `toggle` `hidden`, with regions' `hidden` (a region that starts hidden until shown, as an inbox); `space-profile` `button`; `byline` draws a person's flair here (`flairOf`). `space-settings` lists settings other parts bring (`more`: Emoji, Post flair). Writers take suggestion sources (`suggest`, interact's `suggestions`), and modules may give an overlay over every item's words (`Made.text`, drawn through interact reader's `overlays`).

**Notices** (`src/notifications.ts`) are a stand-in, as search is: other people's things born in the being's things (`born/<parent kind>/<kind>[/<prop>]`, an author's latest mark only, a mark taken back not news), their relations to them (`rel/<rel>`), mentions (`mention/you`, `mention/role/<role>` where the role is held in a place the item is in, `mention/everyone`, `mention/here`), and everything said where the being chose to hear it (`in/message`). What a person hears is a list of causes matched by path prefix, per scope, in their prefs (`notify`); the nearest scope with a setting decides, from the item up through its places, else the module's `defaults`. Those the person quieted send none. Every notice names the kinds of the places it happened in, so each site shows its own. *Provisional:* times are the time an item claims (`published`) where it carries one.

### Surfaces, each a composition

- **Quipline**: `notifications`, `explore`, `bookmarks` and `messages` are presets over the viewer's being, routed at `/notifications`, `/explore`, `/i/bookmarks`, `/messages[/<conversation>]`, sharing the site's nav and side column (`quipline()` in `src/composition.ts`). Messages draws the viewer's own messages as bubbles at the end (`data-mine` on items, from the item tree knowing the viewer). The nav counts unseen notices.
- **Photoloop**: `photo-profile` at `photoloop.pics/<id>/` (a byline leads there): the profile header over the person's gallery, restyled as Instagram's header, the grid, and posts opening over it.
- **Roomful**: the Inbox (a hidden region under the header's button), the notification bell, Forward, mentions highlighted, the server's own emoji.
- **Threadhouse**: post flair and user flair, Crosspost, the bells.
- **Jotter**: one document (the Jotter agent).
- **Illustrations**: one original SVG per site (`public/illustrations.ts`: Quipline's lines on a string, Roomful's lit doorway, Threadhouse's stitched house, Photoloop's prints in a loop, Jotter's open notebook), handed to the space by its frame as `--empty-art` and drawn over a page's empty state, so modules draw no art and an owner's sheet can restyle it.

*Provisional:* a stored composition applies to pages of the preset it was made from, and a person's own composition of a space is kept per preset (`<space>#<preset>`), since a being is the space of its profile and of the pages over it; before, a profile's layout would have become the layout of its owner's notifications and messages.

### Defects fixed

- **Trends picked up plain words** (the fixes agent): a topic model in `src/search.ts`, `topicsOf` (tags; terms that aren't stopwords, numbers, links or mentions, against the Snowball English list and more; two-word phrases in one clause, replacing their words), documented as a stand-in until the core's index (CF14). Seed trends were frogs, heron, asking, eleven, genuinely; now frogs, pond, frog, heron, leaf. Modal and common verbs were added to the stopwords this round after Explore's longer list showed "can" and "asking".
- **Quipline's right column** (the fixes agent): `.trends` had its own box with only block margins (`space.css:786`) while the search box and the who-to-follow card had 16px inline margins; trends now uses the shared `card` hooks, and the click-through checks the three share their edges.
- **The profile view transition** (the fixes agent): the update callback removed the old morph copy right after Chromium captured it (`public/motion/navigate.ts:222`), and Chromium then aborted the transition ("Prepaint layout check failed") on some frames; the copy now keeps its layout, loses its name and is hidden, and goes when the transition ends. 0 failures in 100 runs against 11 of 150 before.
- **The layout editor not appearing** (the fixes agent): the site-information popover's account row arrived with `/account/api/me`'s answer and pushed "Arrange this page for yourself…" down 35px under a click aimed before it; a placeholder row now holds its place. 0 in 90 runs against 1 in 30.
- Found on the way: settings written before the last write was read back overwrote each other (one `settings` prop), and two at once on a person with no prefs would have made two prefs things; writes now go one after another, each over the ones before. JSON options read their fallback when absent (they read `undefined` before, which some decoders turned into nothing). Overlays redraw when what they draw from arrives. A search hit in a server but no channel led nowhere; it leads to the server. The click-through's cheatsheet step clicked the page's middle, which a taller post page put on a reply field; it now types from a page with nothing focused. Editing text born plain and positions after an emoji (the Jotter agent's, in `src/device.ts`). Blobs are served with their own type, sandboxed (the media agent's and this round's).

### CORE-FINDINGS, continued

Numbered after the `gaps` run's 19.

20. **No way to ask where an item was born.** `belongsIn(item)` answers whether it belongs, not where; the genesis knows its `in`. The search and notices stand-ins re-derive containment by listing every container's items, and a shared copy's provenance names the place the sharer saw the source in rather than where it was born. The change: `containerOf(item)`.
21. **Profiles many-to-many are expressible as relations, at a cost.** Two relations, each in its own scope (`presents` on the being, `presenter` on the profile), say both agreed, with no special case. But: there's no single op both parties sign, so every reader checks both halves; `relatedTo` finds what names a being, not which of those it names back, so resolving costs a lookup per candidate; and an op is shown as its being, not the profile it was presented under, since history records only `by` and `via` (a team account acting would need `via` semantics or a profile on the op).
22. **A deny doesn't reach readers of what anyone may read.** Tested this round: `revoke read deny` on a container readable by `*` leaves it readable to the denied being, as FEATURES AG-19 predicted; on a container with explicit readers the relay stops serving it, and a later grant lets them back. Block's "they can't see my posts" holds only for places with listed readers.
23. **A text born plain can't be edited as text.** The core edits only a prop already held as a Loro text; a plain string is refused ("can't edit that text"), thrown as an error rather than a rejected op, so the node answered 500. The prototype now makes the Loro text on the first edit (the Jotter agent), and two concurrent first edits double the text. Positions are code points in the core and UTF-16 in the UI.
24. **Editing is anyone-with-write.** "Only the author edits" holds only in the UI (the media agent): anyone who may write an item may set its text (PPR, AG-2). History shows who did.

### Blocked on the core, and not worked around

- **Rights per prop** (AG-2): only authors editing their items, moderators alone editing a community's flair list or adding a server's emoji, mod-assigned flair.
- **Expiry at create** (CF12): timed mutes and blocks (Mastodon's mute duration), snoozes.
- **Narrower delegated keys** (CF9, CF10): a program's own key in the world; Discord's announcement follow and other bots as beings acting later.
- **The search index** (CF14): notices, mentions by handle, trends and people search all read the stand-ins.
- **Trusted counts** (CF3): the gallery's like counts and grouped notices count what the device holds.
- **The new op format**: nothing this round needed it.
- **A deny of `*`'s read for one being** (AG-19, finding 22).

### Remaining defects, by looking at each surface against its platform

- Quipline: Explore has no tabs (For you, Trending, News); notification times for marks seeded at start read "1s"; the composer's media button sits by Post, not at the bar's start (the media agent).
- Roomful: the bell's "Default" isn't worded "Use server default"; no unread pills; the inbox has no Unreads tab; Forward has no search, no message and no multi-select; Forward copies words only, not attachments; some emoji draw in a monochrome font in headless Chromium.
- Threadhouse: the community bell sits on its own line under the banner; Follow post shows on every post in the list, not only on the post's page; flair has no colours.
- Photoloop: no notifications panel (Instagram's slides from the nav); the home feed doesn't open posts in the modal; the profile shows "@handle" where Instagram shows the bare username; no highlights or Reels tab.
- Jotter (the Jotter agent): no slash commands, drag handles or block types; a reorder from another device shows on reopening.
- Every site: avatars are still initials on a hue.

### Left for the user

1. Whether a being's display should be a profile at all times (as now) or a profile only where one is presented, with the label as fallback; and how a profile's presenters are invited (now: added by handle, accepted from Shared with you).
2. Which notice causes each platform hears by default, and whether a person's settings follow them across sites (now: one `notify` map per persona).
3. Whether muting hides or folds by default (each site says now), and whether a block should also stop DMs, which needs INBOX request handling.
4. The token design: lifetimes, whether a token may have node rights at all, and in-world keys per program once the core allows them.
5. Whether shared copies should copy attachments, and who may read a Forward's provenance by default.

## Round 20 — floor

The user asked for the floor to go on: the defects Round 19 left open (Quipline's Explore tabs; Roomful's unread pills and markers, the bell's "Use server default", Forward's search, note and attachments; Threadhouse's bell placement, Follow post only on the post's page, flair colours; Photoloop's notifications panel, the home feed opening the modal, the cause of the red, scrolled profile screenshot; Jotter's slash commands and drag handles through interact's drag modules; avatars and banners as uploaded pictures), then the next modules of FEATURES' build order that unlock most and need no core change. Eight agents built it on branches of their own (`live`, `server`, `threads`, `content`, `programs`, `sites`, `jotter`, `images`), merged into `floor3`; every choice below marked *provisional* is theirs or mine, for the user to confirm.

### The user's rules, as relayed this round

Every feature is a floor module available to every site, and a platform is a preset composition, module options and a skin (adding one touches no module). No bandaiding. Composable primitives with platforms as bundles, never "a or b" and never an enum of behaviours. No difference between a bot and a person, or a UI and a bot: programs are beings acting with capabilities, and the UI has no privileged path. Inclusion is built from parts (items, relations, props, provenance), each with its own visibility. Profiles are things presented by beings, many-to-many. Missing pieces go into interact (`list-gaps`) as new modules. Imitate the real platforms closely; skins are original.

### The release build

`nix build .#release` didn't rebuild `node_modules` when `bun.lock` changed: a fixed-output derivation's store path depends only on its name and `outputHash`, so a changed lock evaluated to the same path, and the old `node_modules` was used unbuilt and unchecked (shown by changing the lock: same path). Its name now carries a hash of `bun.lock` and `package.json` (`nix/release.nix`), so a changed lock is a new path that is built and checked against `outputHash`: removing a dependency fails with "hash mismatch … specified … got", and the unchanged lock builds and matches.

### Floor modules built

Each is a file in `public/space/modules/`, a line in the table, with narrow Needs, and tests against fakes.

| Module | What | Presets using it |
| --- | --- | --- |
| `unreads` | Read positions and what's unread: the "N new messages since …" bar with Mark As Read, the red NEW line, opening at the first unread, Escape and Shift+Escape to mark read (keys from memory: Discord's help refused fetches), the inbox's Unreads tab (`unreadsList`); channels' and servers' pills and mention badges, the DMs button's count | `server`, `dms`; `messages` (positions only) |
| `typing` | "tomek is typing…" up to "Several people are typing…", sent by the composer at most every 8 s and stopped when the field empties or sends | `server`, `dms`, `messages` (dots only) |
| `presence` | Online, idle (10 min without input), do not disturb, invisible: a heartbeat signal on the viewer's own being every 20 s; dots on avatars, the member list grouped Online — N / Offline — N, the user panel's status menu | `server`, `dms` |
| `pins` (rewritten) | Pin and unpin from the More menu (a `pins` relation from the place), Discord's "X pinned a message" line (a `notice` item the pinner writes), the Pinned Messages popout | `server`, `dms` |
| `audit-log` | A view over the core's own history of a space and everything in it, worded by rules that are data, merged within a window, filtered by who and action | `server` (Audit Log), `forum` (Mod log) |
| `space-invites` | A space's invites: inviter, uses, time left, revoke, Pause Invites | `server` |
| `emoji` (finished) | Server Settings → Emoji: upload (named from the file), rename, uploader, remove, slots | `server` |
| `thread-summary`, `thread-start`, `thread-view`, `thread-join`, `thread-archive`, `threads-browser`, `channel-threads` | Discord's threads as places of their own (`place.thread`, born in their starter message or channel, `parent` and `starter` relations): the "N Messages ›" box, Create Thread, the side panel, join and leave, archive, the Threads popout (active and archived), threads under their channel | `server` |
| `labels`, `label-filter` | Post flair and forum tags as one module (`post-flair` loads it): a label set offered by the place, chosen per item up to `max`, with colours and emoji as data; filtering a feed by labels | `forum` (flair), `server`'s forum channel (tags) |
| `choice` | A viewer setting picked from listed values (the forum's List / Gallery), which stylesheets follow | forum channel |
| `poll` | Polls on any item carrying a `poll` prop; votes are marks of the chosen keys; results as of the end; vote, change, peek, end, voters as options; made through the composer's `parts` | `server`, `dms` (Discord), timeline and Quipline's pages (X), `forum` (Reddit) |
| `events` | Discord's scheduled events: "N Events", cards, Interested (a mark) with who, state from times, a three-step Create Event | `server` |
| `stories` (rewritten), `highlights` | Instagram's tray (Your story +, unseen first, seen rings), the viewer (bars, tap, hold, reply into a DM), highlights as inclusions of stories | `photos`, `photo-profile` |
| `publish`, `follow` | Discord's announcement channels: Publish (a `publishes` relation from the channel), Follow into a channel you manage, follower count | `server` |
| `export-data` | Download your data: a zip of JSON and files with a readme, by the same reads a program uses | `server`'s User Settings; the account page |
| `slash-commands`, `page-links` | Notion's "/" menu (block types and inserts, items as data) and `[[` links to pages | `notes` |
| `search-results` (now placeable) | Results under a standing query, on any page | Quipline Explore's tabs |

Options added, each data: `notify-settings` `default` (per target: Discord's "Use Server Default"), `fallback`, `mute`/`unmute`, `durations` (a timed mute is the viewer's own setting, honoured by whatever reads it); `share-to` `heading`, `within`, `note`, `many`, `search`, `send`, and attachments copied by their bytes; `community-header` `parts`; `site-nav` `panels`; `thread` `icon`, `label`, `one` and an `open` Need (the post modal); `notifications` `sections`, `follow`, `pictures`, tab `list`; `byline` `name: "handle"` and a profile's `tag` (SERVER); `profile` `at`; `channels` `followed`, `icons`, `under`; `sort` `active`, `names`; `feed` `windowed` and `keep`; `composer` `parts`, `menu`, `kinds`; `document` `handles`; `profile-editor`, `user-settings`, `space-settings`, `space-profile` `pictures`, `removable`, `crop`; `space-settings` `noun` and `sections`; `user-settings` `more`.

Floor capabilities that aren't modules:

- **Tabs are a region layout** (`dir: "tabs"`, children named by `label`), showing one child region at a time; Explore's For You, Trending, News, Sports, Entertainment. *Provisional:* the tab is per page shown, not in the URL as X's is.
- **Item regions drawn in some states** (`when: { focused | mine | muted }`), so Threadhouse's Follow post is on the post's own page only; the post modal counts as focused.
- **A region may carry its own item tree**, and a channel's own composition replaces the server region of the same name (`withInner`, `INNER["forum-channel"]`): Discord's forum channel is a composition the seed's `pond-log` carries; no site or module knows "forum".
- **Pictures** (`Picture` in `src/kinds.ts`): a profile's `avatar` and `bannerImage`, a place's `icon` and `bannerImage`, as blobs on the thing, resolved by `profileOf` like every other field (a server profile's avatar overrides the general one); served pinned to their hash (`/api/blob?blob=`, cached as immutable); drawn everywhere an initial was, with each site's default when there's none, without layout shift; changed where each platform changes them, with an X-like crop. The seed's pictures are original SVGs drawn in code (`src/artwork.ts`). SVG and every blob are served with `default-src 'none'; sandbox` and `nosniff`.
- **Signals over the relay** (protocol 3, `signal` and `signals`; UI API 2, `/api/signal`, `/api/signals`, `event: signal`), so typing and presence reach readers on other devices and programs.
- **Read positions** (`src/unreads.ts`): a `reads` thing only its being reads, one prop per place `{item, at}`, set once when the viewer reaches the newest item. *Provisional.*
- **The announcement program** (`src/programs/announcer.ts`): a being whose key a program holds, acting only over HTTP with a bearer token, as any outside bot would. It joins by an invite granting `read` and `broadcast` on the channel, names itself after the source ("pond people 🐸 #announcements", tag SERVER), reads follow records, and makes copies with the same parts as Forward (`src/share.ts`). It runs in the demo node's process (`ANNOUNCER=off`) or alone.
- **Jotter's handles and moves** use interact's `drag` with two new interact modules (below); the page's order is a Loro movable list, and an open page follows a reorder from another device.

### interact

Added on `list-gaps` by the Jotter agent (fast-forwarded cb22cf9 → 289a802; the flake input follows): `segments.move` (a segment moved before or after another in one transaction, keeping its key, text and cursor), `segmentGaps` (where a segment dragged to a point would land, a Gap for list's `drag` over one editor's segments), suggestions keeping their source's order on ties with `section` and `icon`, a test that read the file system's order, and design.md entries for each.

### Defects fixed, with causes

- **The red, "scrolled" Photoloop profile.** It was never scrolled. Click-through steps 27–28 publish an escape-test stylesheet on dae's Quipline profile; it was stored as `style` on her being, and every page drawn over that being adopted it (`public/sites.tsx`, `public/space/frame.tsx`, one `style` per space in `src/kinds.ts`), so Photoloop's profile got a sheet that sets `.space { position: fixed; inset: -400px -400px 0 -400px; background: red }`, moving the page 400 px up and left inside its frame with `scrollTop` 0. Wren's seeded style leaked the same way. An owner's stylesheet is now kept per page preset (`style:<preset>`), as compositions are. *Provisional:* a plain `style` stored before is no longer drawn.
- **Modals off-centre on long pages.** A space's frame is the containing block of its fixed layers (that is what keeps an owner's sheet inside it) and is as tall as the page, so a modal centred on the whole page. `.viewport` is a size container and every modal's stage is sticky at the top of it, `100cqb` tall.
- **Roomful's chat grew the page and opened at its oldest message.** `.space { block-size: 100% }` (a class) beat Roomful's `:where(…)` height, and was a percentage of an indefinite height; the windowed list set its scroll once before rows were measured. Sizing is `:where(.space)`, the chat is the viewport's height, and the list keeps its distance from the end as rows arrive.
- **`/api/blob` served a scope's bytes to any being on the device**, not only its readers; it checks `canRead` first.
- **Who-reacted kept people who had taken their reaction back** (take-backs dropped before choosing each person's latest).
- **Ops forwarded from a stranger couldn't be judged or shown** (the device didn't fetch what a forwarded op depends on); `pullPinned` fetches the author's being and profiles.
- **Jotter's open page didn't follow a reorder** (it listened to an array the store keeps through a reorder, and had no order step), and leaving a page could write its order over the next page's.
- **Threadhouse's bell on its own line** (the header was one indivisible module); **Follow post on every post** (an item part couldn't depend on which item is opened); **the bell's "Default"** (fixed wording); **Forward words only** (attachments now copied as bytes the forwarder may read).
- Found on the way: settings sections that didn't switch (an unkeyed `Match`), items of different kinds grouped as one author's run, a page error from a cleanup reading a reactive accessor, two items in one millisecond treated as read, suggestions in a monospace font with underlined matches (CodeMirror's scoped theme outranked the site's), a poll answer field that kept one character (rows rebuilt per keystroke), two profile makes racing on the first save, and click-through steps that clicked before what they clicked was listed.

### Provisional choices, by area

- **Kinds (AG-1).** `poll` is a part of a message, and `event` and `highlight` are decoded by their own modules from a thing's props, with no case in `src/kinds.ts`; `notice` and `place.thread` did get entries there. AG-1 is half-answered: modules can decode their own kinds, at the cost of reading raw props, which `Thing.props` once reserved for the inspector.
- **Read state.** Above. Counting stops at the position, at most "100+", over what the device holds; a server sums its channels. A conversation opens at the viewer's first unread message, and goes to the newest when the viewer's own message arrives there, as Discord does.
- **Presence.** The chosen status is a setting; the live one a signal on one's own being, so it's said once whatever spaces show it, and is visible to everyone who reads the being.
- **Forward.** The note is a separate message after each copy; at most five places (both from memory).
- **Pins.** The "pinned a message" line is an item the pinner writes, so a program that pins writes it too; unpinning leaves none.
- **Invites.** Pausing is the space's `invitesPaused` prop (an end time) that the node enforces; the invites endpoints sit beside `/api/invite`; there are no codes, since the node keeps only a digest of each link.
- **Audit log.** Entries no rule words aren't shown; long values are left out.
- **Threads.** Placement and relations as above; membership as `member` marks plus those who started or wrote; archive by inactivity read by viewers (`archiveAfter`, 3 days by default) or by hand (`set archived`, by any writer); tags edited from Server settings while the forum is shown; the forum's layout a per-viewer setting; threads can't be renamed; DMs keep the Slack-style thread, as Discord has no threads there.
- **Labels.** One label is its text or `{text, emoji, background, color}`; several are a list; an item keeps a label as it was when chosen (colours and emoji), matched to the place's list by text, since labels aren't identity. User flair colours are the member's.
- **Polls.** One mark holds the chosen keys; "N votes" counts voters; Discord's poll has its own question and empty text, X's and Reddit's use the post's words.
- **Events.** "Where" is a text channel or somewhere else (there are no voice channels); "starting soon" is the hour before; sharing gives the server's link.
- **Stories.** Seen is the viewer's setting; replies go into a 1:1 conversation with `replyTo`; highlights are by reference, so once expiry works an expired story leaves its highlights too.
- **Announcements.** One being per announcement channel (only a being can carry the source's name, since a byline shows a being, not a per-item profile: CORE-FINDINGS 21); follow records in a container anyone may write, readable by the channel's readers (Discord shows followers to managers only); the program can read the follower channel (a write-only grant can't be judged); only items published after the follow are sent; edits reach copies; unfollowing leaves past copies.
- **Export.** An uncompressed zip of JSON, the files and a readme, of what the being made.
- **Jotter.** A block's type is markdown in its text (one source the reader, search and the markdown adapter already read); dividers are `***`; Toggle and Callout are left out; Page and Database make the thing inside and link to it.
- **Pictures.** Prop names, crop shapes (1:1, 3:1, 4:1) and sizes; community pictures in Mod tools' Overview; each site's default avatar drawn in CSS.
- **Explore.** For You is trends and the posts this device's likes rank highest, News is posts sharing links, Sports and Entertainment are posts using those words (no edge source, no ranking, no topics: CF3, CF14).
- **Photoloop's notifications panel** stays open until its nav entry closes it.

### CORE-FINDINGS, continued

25. **A blob can't be attached by reference.** A blob is opened through the scope it was attached to, and `attach` takes bytes, so a Forward with pictures, a crosspost or an export re-downloads and re-uploads every file. The change: attach an existing blob by hash, allowed to an actor who may read a scope holding it.
26. **A movable list moves by index.** A move in a Loro movable list is sent as a position, so a reorder on another device just before it moves the wrong block, or is refused and the node answers 500. The change: a move by element id, or "before X".
27. **A `change` on a prop holding a plain value throws** rather than being refused (the node answered 500), as finding 23. Jotter sets the order to null first, two acts where one should do.
28. **Claimed times bound nothing.** A poll's results leave out marks whose op claims a time after its end, but the time is the voter's own clock; nothing in the core limits what an op may claim relative to its arrival.

### Blocked on the core, and not worked around

- **Rights per prop** (PPR, AG-2): only moderators pin, pause invites, manage emoji, edit the flair list, archive or lock others' threads; only the author ends a poll or edits an event (the UI offers it to them alone, the core lets any writer).
- **Expiry at create** (CF12): stories pass `until` and stay readable; nothing view-side imitates it.
- **Narrower delegated keys** (CF9, CF10): the announcement program has no key of its own in the world; the node holds its being's key and the program a token, so history shows the being, not "being via program", and whoever runs the node can act as it.
- **The search index and trusted counts** (CF14, CF3): unread and mention counts, poll and interest counts, Explore's ranking and thread listings read what the device holds.
- **Views** (VIEW): who saw a story.
- **Something acting on its own** (RUN, PUSH): event reminders and state changes.
- **Deletion** (AG-5): emoji "removal" hides; no unpublish; nothing deletes in an export.
- **Private threads**: delivery to someone added later, and Manage Threads seeing all (OVR).
- **Where an item was born** (finding 20): a source's server name is data on its followers container; whether a message sits in a thread is guessed by CSS in the thread view.
- **The new op format** and **a deny of `*`'s read**: nothing this round needed them.

### Remaining defects, by looking at each surface against its platform

- **Roomful:** the Forward dialog's places show a letter, not the server's icon; the audit log names beings the device doesn't hold "(not here)"; muted channels aren't greyed; 1:1 DM avatars have no status dot; the NEW line and a day divider are two lines, not Discord's one; opening at the first unread can take seconds to settle; no mark unread; the inbox's Unreads doesn't name a channel's server from DMs; no UI makes an announcement channel or a forum channel; the header shows "#" for an announcement channel; copies show an initial, not the source server's icon, and don't carry attachments; the program re-reads a whole follower channel per change; the thread box's latest line uses the person's own name, not their server nickname; a gallery card without a picture has no placeholder; no forum guidelines, default reaction or "Search or create a post"; no "See all threads" from the started-a-thread line; the click-through's layout-editor steps leave "About this community" in pond people's header for every later screenshot.
- **Quipline:** the X poll composer's placeholder doesn't become "Ask a question"; Explore's tabs aren't in the URL; Quipline has no settings page, so no data export.
- **Threadhouse:** the expanded composer squeezes the sort bar; a poll's own question isn't searchable or in reply previews.
- **Photoloop:** Follow back never shows (a follow relates to Quipline's posts place, and Photoloop has no follow of its own); the panel names people by display name and doesn't close on Escape; the post modal's comment field sits above the like bar; the story viewer doesn't show neighbouring people's stories; profile tabs stretch to half widths.
- **Jotter:** to-dos are `- [ ]` text, not checkboxes, and numbered items show their numbers; a heading block has less space above it; the drag ghost covers the line under it; the block menu opens below the handle, without search or Move to; links in the editor can't be followed.

### Left for the user

1. Whether a module may decode its own kinds from raw props (how AG-1 was half-answered here), or kinds become data in the core.
2. Where read positions live, and whether presence should be per space or per audience rather than on the being.
3. Whether a block's type is markdown in its text or a prop.
4. Whether announcement followers should be readable by the source's readers (as built) or its managers only, which needs a container read by managers.
5. Whether owner stylesheets are per page preset (as now) or per site, and what becomes of styles stored before.
6. Which of Discord's from-memory details to check: Escape bindings, typing wording, Forward's note and limit, poll vote counting.

## Round 21 — floor

The user asked for the floor to go on: Round 20's six open choices applied as settled by the user's rules, the defects Round 20 left (Roomful's Forward icons, announcement copies without attachments, no way to make announcement or forum channels, the NEW line beside the day divider; Photoloop's Follow back; Jotter's to-dos and block menu; click-through steps polluting later screenshots), Discord details checked against sources, then the next modules of FEATURES' build order that unlock most with no core change. Helpers built parts on branches of their own (`floor4-roomful`, `floor4-graph`, `floor4-jotter`, `floor4-media`, `floor4-community`, `floor4-a11y`), merged into `floor4`; each recorded its own subsection below. Every choice marked *provisional* is mine or theirs, for the user to confirm.

### Resolutions (the user's, relayed this round)

Round 20's "Left for the user" 1-5, and the owner-stylesheet question, are settled by the user's rules:

1. **Modules decode their own kinds** (the open set); they move to the core's typed schemas when those land. Done: `src/kinds.ts` keeps the kinds many parts read (messages, places, beings, profiles, pages, blocks, lists, marks, prefs, the game). Notices (`pins`), provenance records (`provenance`), a space's emoji (`emoji`), labels and label sets (`labels`, `label-filter`, `thread-start`), followers (`follow`, `publish`, `channels`, the announcement program) and a thread's archive (`public/space/threads.ts`) are decoded where they're drawn, from `Thing.props`; the message's and place's fields for them are gone, and the dead `flair`/`flairs` fields with them. Any `place.<anything>` kind is a place, so a new kind of place adds no case (`place.thread` had one). Value decoders several modules share (`labelsValue`, `flairValue`) stay in `src/kinds.ts` as a helper library, as `options.ts` is.
2. **Read positions live in the person's own private data.** Done: a position is the prop `read:<place>` of the being's prefs thing (`src/read-position.ts`, read by `positions` in `src/unreads.ts`), set through a new App cell, `keep(prop, value)`: a prop of the viewer's own private data, made with the prefs thing if there's none, sequenced with settings writes in `public/sites.tsx` so two first writes never make two prefs things. The `reads` kind and the `reads` setting naming it are gone. *Provisional:* positions kept in a `reads` thing before this round aren't read; the demo's personas are made afresh at every start, so none outlive a restart.
3. **Presence is a signal to an audience**; per-space and per-being are just audiences. Done: `presence` takes `to`, any of `me` (the viewer's being: everyone who may read them, Discord's), `space` (the space drawn: its readers, as a workspace's presence) and `shown` (what's shown: a page's readers, as who's in a document), and says the status to each; statuses are read from the signals of every audience the reader hears, the latest winning. Roomful keeps `me`.
4. **A Jotter block's type is a prop**; markdown is only an input shortcut. The jotter helper's subsection.
5. **Who can see announcement followers is the visibility of that relation**, with a default per preset (Discord: managers only). The roomful helper's subsection.
6. **Owner stylesheets attach to whatever they style and cascade.** Done: an attachment is the space (`style:space`, wherever it's drawn), a site (`style:site:<host>`) or a page preset (`style:page:<preset>`), each its own prop, drawn in that order after the viewer's theme so the nearest wins (`Attach`, `sheetAttachments`, `sheetOf` in `src/kinds.ts`; `Frame` takes the cascade). Round 20's `style:<preset>` reads as the page's where no `style:page:<preset>` replaces it; a plain `style` from before Round 20 stays undrawn, since nothing says what it styles. The look editor says what it applies to ("Applies to": This page, All of <site>, Everywhere), keeps a draft and history per attachment, and starts on the page, Round 20's behaviour. *Provisional:* the three labels and the default.

### Discord details checked

- **Escape and Shift+Escape**: Discord's keyboard-shortcuts article lists Mark Channel as Read as Escape and Mark Server Read as Shift+Escape (support.discord.com/hc/en-us/articles/225977308, through search snippets: the page refuses fetches), and third-party lists agree. *Confirmed.*
- **Typing**: "Several people are typing…" is confirmed by users quoting it (Discord feedback threads) and by the client's message key `SEVERAL_USERS_TYPING` that the Vencord TypingTweaks plugin patches (github.com/Vendicated/Vencord, `src/plugins/typingTweaks`). The one-, two- and three-name forms ("X is typing…", "X and Y are typing…", "X, Y, and Z are typing…") weren't found in any reachable source: *unconfirmed, from memory*.
- **Forward**: the dialog is "Forward To" with a search and Send, a forward reaches at most five places, and a copy is labelled "Forwarded" without its author (support.discord.com article 24640649961367 through search snippets; Beebom and Whop's guides). *Confirmed.* The optional message ("Add an optional message…") and its being sent as a message of its own after the forward weren't found in any reachable source: *unconfirmed, from memory*.

### Click-through hygiene

Steps that publish what later steps see now put it back as they found it: the layout editor's published layout of pond people, Dae's escape-test stylesheet and Wren's edited profile style. `remember(who, scope, prop)` in `scripts/browse.ts` reads the prop as it is and returns what sets it back, as the owner, through the same `/api/act` any program uses; the layout step then checks the server is drawn as before. The cause of "About this community" in every later Roomful screenshot was that the layout steps published a composition for everyone and never took it back.
### Merging, and what it found

The six branches were merged in this order: roomful, graph, community, jotter, a11y, media; interact's `list-gaps-jotter` (`segmentData`, `popover`'s left side) and `list-gaps-a11y` (`toolbarKeys`) were merged into `list-gaps` and the flake input moved to af31d7b. The helpers' new core findings are numbered 29 to 34 here. Found by the merged click-through and axe, and fixed:

- **The look editor published to the wrong page.** What the editor edits was captured once when the space's page was made; once Home and one's own profile became pages over the same space (the graph branch), the attachment still named the timeline when the profile was shown, so the sheet went to `style:page:timeline` and the profile drew nothing. The editor now keeps which kind of attachment was chosen (page, site, space) and resolves it against the page shown.
- **A channel's mark didn't follow its channel.** The channel list and the header drew their icon once from the first value (`Show` not keyed), so a channel made as Announcement kept "#" until redrawn.
- **The merged surfaces' axe findings**: carousel tracks that scroll take focus; friends' headings follow the page's order; Unfollow names the button while it shows (it was `aria-hidden`); accent-coloured text uses `--accent-ink`; role-coloured names keep their hue at a lightness that reads against the page (a role's colour is whoever made it's choice); Lists and Settings have a `main`; a dragged block and its ghost keep readable text; rules both the Jotter and accessibility branches rewrote were kept once.
- The modules the new branches added read their kinds from props, as resolution 1 has it (the roomful branch's channel mark and a test, the graph and community branches' fixtures).
- The click-through's moderator check brings the moderator online first (Discord lists offline members under Offline whatever their roles), and it now names the address of any answer of 400, which twice showed in console errors without one.

### Roomful (floor4-roomful)

What Discord does is from memory where it says so: Discord's support articles refuse automated fetches, and searches found no source quoting the Create Channel dialog's wording.

**Built**

| Module | What | Presets using it |
| --- | --- | --- |
| `create-channel` (new) | Discord's Create Channel over the page: the channel types the space allows, each with its icon and line of description, Channel Name with the chosen type's icon (written lower case with dashes as typed), Private Channel, Cancel / Create Channel; "in Text channels" when opened from a list. A type is data, the parts its channel is made of: `kind`, `props`, readers, writers, admins (`{space}`), `composition` (a composition the channel carries as its own, by name; the wiring resolves `INNER`), and `followers` (a container of follow records the channel names, with its name, readers and writers, `{channel}`; the space's picture is attached to it again). The types are the space's own list where it carries one (its `channelTypes` prop, option `prop`), else the composition's `types`. It replaces `space-menu`'s inline name field, which is gone | `server` |
| `space-menu` (changed) | Its entries are Needs; Create Channel opens `create-channel` where the composition has one; its `child` option is gone | `server` |
| `channels` (changed) | The `+` beside the list's name opens `create-channel` (`add` Need, `addLabel` option); a place's picture through the `pictureOf` Need; `channelIcon` names the icon a channel is marked by, for whatever else names channels | `server`, `dms`, `messages` |
| `title` (changed) | Draws the place's mark before its name (`mark` Need, from the space's channel list's own rule): `#`, the megaphone of an announcement channel, a forum's icon; the stylesheet's `"# "` is gone | every preset with a title |
| `follow` (changed) | `readers`: who reads each follow record (who may see the channel's followers), with the channel's posters always added, since they read the records to deliver; the records no longer give the followers container's readers read (`containerReads: false`); the count is shown to whoever those readers name (`among`, resolving `role@{source}` through the space's roles, as `manages` did). Roomful: `["admin@{source}"]`; the module's default stays `read@{source}` | `server` |
| `share-to`, `spaces`, `person-modal`, `search-results` (changed) | A place's picture through one operation, `placePicture` (`public/space/people.ts`): its own picture, else a one-to-one conversation's other person as the space shows them; wired once (`placePictureOf`) for every list of places | every preset with those |
| `share` (moved to `src/share.ts`) | Sharing by the parts, reading each file as the sharer and attaching it again, is now the one operation the UI's Forward and the announcement program both call; parts gain `verb` (how the provenance record words the copy) | Forward, announcements |

The announcement program (`src/programs/announcer.ts`) now copies with `["text", "attachments"]` through `share`, reading bytes with `/api/blob` and attaching with `/api/attach` under its token, as any outside program; and shows its copies by the source server's picture: the followers container carries the server's `icon` (as it carries the name), which the program attaches to its own profile's `avatar` when it starts.

**Options added:** `create-channel` (all); `channels` `addLabel`; `follow` `readers`. **Action field added:** `make`'s `containerReads` (default true): false means the item's own readers are all its readers, not also those of what contains it (`src/actions.ts`, `src/inputs.ts`, read from programs' JSON too).

**The NEW line and the day divider** are now two parts of one row of the chat item (`divider`: `day-divider` then `unreads`), each drawn by its own module as before; the stylesheet draws them as one line where both are drawn (`li[data-day-start] .day-divider + .unread-line`): the date in red on a red line with NEW at its end, as Discord does (from memory). Neither module knows the other.

**Provisional choices**

- *Provisional:* Roomful offers Text, Forum and Announcement, in that order (Discord's order from memory). Left out: Voice and Stage (nothing here carries voice or an audience, AG-7), Media (no composition here is one; it would be the forum's with pictures required), and categories (the channel list has one fixed heading; there's no category to make).
- *Provisional:* an announcement channel is written by the server's moderators (`mod@{space}`) and read by its readers, its followers container read by the channel's readers and written by anyone; private channels are read by `mod@{space}` and their maker (Discord's next step, choosing members and roles, isn't built).
- *Provisional:* a new announcement channel has no program posting its copies until someone invites one (the demo runs one for the seed's channel only); Follow then says "Nothing posts this channel's updates anywhere yet."
- *Provisional:* the source server's picture on the followers container is copied when the channel is made; a later change of the server's icon doesn't reach it (as the name there doesn't: finding 20).
- *Provisional:* the click-through's channel is hidden by the server after its step (`hides`), since nothing deletes (AG-5).

**Defects fixed, with causes**

- **Forward showed letters for servers and DMs.** Each list of places worked out a place's picture itself (the rail from `typed.icon`, the DM list from the other person), and Forward did neither; one operation now serves all of them.
- **Announcement copies dropped attachments.** The program copied `["text"]` with its own copy of the sharing steps; it now calls the same `share` as Forward.
- **Copies showed an initial.** The program's being had no picture: it couldn't read the source server's icon (it's granted only the channel). The followers container carries it, as it carries the name.
- **The header showed "#" for an announcement channel.** The `#` was a stylesheet rule on every channel's title; the header now draws the mark the channel list draws.
- **Two lines for NEW and the day.** They were two rows of the item tree; they are parts of one.
- **Followers were readable by every reader of the channel.** Every item gave its container's readers read (`read@related:contains`), so records in a container any reader can hold were any reader's; records now carry only the readers the composition names.

**CORE-FINDINGS:** none new. "Managers only" is expressible: `admin@<channel>` as a reader is resolved through the channel's grant of admin to `mod@<server>` (tested: Priya and the program read Dae's follow record, Tomek, a reader of the channel and the container, doesn't, and isn't listed it). What it took was in the prototype, not the core: `make` gave every item its container's readers.

**Blocked on the core, and not worked around:** a channel can't be deleted (AG-5), so the click-through hides its own; who may create channels is anyone who may write the server (PPR: Discord's Manage Channels); the program still holds no key of its own (CF9, CF10).

**Remaining defects, by looking at each surface against Discord**

Screenshots `r21-roomful-01-forward-icons` to `r21-roomful-07-new-and-day`, against Discord as remembered (no source reachable showed these surfaces):

- Create Channel: the footer band doesn't reach the dialog's edges, and the name field keeps a faint inner border; Discord's type rows are a little taller with larger icons; no "in {category}" when opened from the menu (there are no categories); Private Channel doesn't go on to Discord's "Add members or roles" step.
- Voice, Stage and Media types aren't offered (above).
- Forward: a group conversation without a picture of its own still shows its initial (Discord draws a group icon).
- The merged divider centres the date in the space left of NEW, not across the whole line.
- The announcement header's name is cut short where the click-through's earlier layout steps leave "About this community" in pond people's header (Round 20's defect, still there).
- Found on the way, worked around in the program only: a later op on an item (an `attach` after its genesis) doesn't reach devices that hold the item through its container until they fetch the item itself; Tomek's laptop and the node didn't see a file attached a moment after its message until they fetched it. The program now fetches a source whose files it can't read yet and waits for them (up to 30 s) before copying without them. The cause in the device's subscriptions isn't found; it is the coordinator's to place.
- The click-through's Discord poll steps failed in three of six runs of this branch ("a second person's vote on another device is counted", or the vote after it, with Tomek's conversation scrolled back to his first unread message while the step votes at the newest); the last run passed all 365 checks. One run of the base (529a169) beside it failed elsewhere (a console 400). Cause not found: the opening at the first unread keeps placing its row for a while (`windowed.tsx` `place`), which a step scrolling to the end races; this branch only changes which rows the divider and the NEW mark sit in.
### Social graph, privacy and notifications (floor4-graph)

Following, follow requests and private accounts, friends, lists, and whom notices come from, as floor modules every site uses. Everything marked *provisional* is mine (the graph helper's), for the user to confirm. Platform details not checked against the live platforms this round are marked *(from memory)*: help.instagram.com rendered nothing to a fetch, and earlier rounds found help.x.com and support.discord.com refuse fetches.

#### Built

| Module | What | Presets using it |
| --- | --- | --- |
| `following` (`public/space/modules/following.tsx`) | One capability for following a person or a place: the viewer's follows place relates by `rel` to what's followed, and a follow tells a person of it by the core's `invite` (read on the follows place, through their inbox). The button (Follow, Follow back, Following with Unfollow under the pointer, Requested/Pending), the counts, suggestions, notices' Follow back and the source of a feed of what's followed all read that relation, wired once in the table (`followingNeeds`, `followButton`). Parts placed by `part`: none (the entry says how the site follows), `button`, `requests` (Confirm and Delete), `privacy` (a private-account switch), `friends` (All, Pending, Add Friend). Its draw also takes up the viewer's invitations (`TakeUp`: their inbox asked for once, each invitation not held fetched), so follows of the viewer reach their device | `timeline`, `profile`, `notifications`, `explore`, `bookmarks`, `lists`, `settings` (Quipline), `photos`, `photo-profile`, `photo-settings` (Photoloop), `dms` (Roomful's friends) |
| `lists` (`lists.tsx`) | Lists of people: a `people-list` thing in the viewer's lists place (named on their being as `lists`) relating to each member by `member`; public (`*` reads) or private (no readers); Your Lists with Create a new List, a list's header, Pick a List from the menu on a person; a list's timeline is a feed source (`listKey`) | `lists`, every Quipline page (the dialog) |
| `notify-from` (`notify-from.tsx`) | Whom each kind of notice is heard from: off, only those the viewer follows, or everyone, per cause, kept in their `notify.from`, which the notices stand-in honours (`heardFrom` in `src/notifications.ts`) | `settings` (Quipline: Notifications from), `photo-settings` (Photoloop: Likes, Comments, New followers) |

Options added to existing modules, each data: `feed` `source` is now an open name the app resolves to a source value it hands the feed (`items`, `followed`, `held`, or `list`, brought by `lists`; AG-12), and `closed`/`closedNote`; `gallery` `closed`/`closedNote`; `profile` `counts` (which counts, in order, with their words) and Needs `follow`/`counts` in place of its own follow code; `who-to-follow` Needs `followed`/`follow`; `notifications` `requests` (follow rows of a pending request left to the requests list), `above` (lists other parts bring drawn above every tab: `follow-requests`), Need `person` (a follow row leads to who followed), and its own Follow back replaced by the site's button (`follow`); `site-nav` `more` (More as a menu of pages), `labels`, `heard` (the causes the badge counts, as the page's `defaults`), pages `lists` and `settings`; `person-actions` Need `personMore` (entries other parts offer on the person shown).

Not modules: the `feed` projection (`src/views.ts`, `/api/project?fn=feed`) takes `places` (a being related to is read as those of its places) and `also` (more scopes, the viewer's own); a being's view carries its `inbox` for the device holding its key; Quipline gained `/i/lists[/<list>]` and `/settings`, Photoloop `/accounts/settings/`.

#### The name clash

Discord's announcement follow was the module `follow`. It is now `follow-into` (its catalog label already said "Follow into"), with `follow` kept in the table as its earlier name, as Round 20 kept `post-flair` for `labels`: a stored composition naming `follow` loads Discord's follow as before. The floor capability is `following`. The `server` preset now names `follow-into`; its behaviour and options are unchanged (the roomful helper is changing its followers' visibility on the same line of `src/composition.ts`, and the table line moved to `const FollowInto` in `public/space/modules.tsx`, so the merge may need that line by hand).

#### Provisional choices

- *Provisional:* **a person is followed as a person**: the relation is to their being, not to one of their places, and each site's feed reads the places it shows (`places`: Quipline `posts`, Photoloop `gallery`). So the world has one follow graph: following someone on Quipline follows them on Photoloop too. The alternative, a graph per site, is a follows place per site. Follows stored before this round relate to a posts place; a feed still reads those (a place is read as it is), but profiles don't count them.
- *Provisional:* **a private account is one whose followed places nobody may read without a grant**; there is no "private" flag. A follow of it is a request until the account grants the follower read on its `grants` places (Photoloop: pictures and stories; Quipline: posts). Going private grants each current follower read, then revokes `*`'s read; going public grants `*` read (the per-follower grants stay, and change nothing). The seed's accounts are private (friends-only places) except wren's posts and, this round, dae's pictures (an artist's public account), so both cases are on Photoloop.
- *Provisional:* **a request is the follow itself**, seen by its owner through the invite; Delete/Decline/Ignore lists the person in the owner's own setting `<rel>.declined`. The requester can't see that, so their button keeps saying Requested until they take it back (Instagram makes it Follow again, *from memory*).
- *Provisional:* **approval reaches the follower when they look**: a Requested button asks for the places again once per page drawn (a fetch), since nothing tells the follower of a grant.
- *Provisional:* **friends are two relations** (`friends`, each in its maker's follows place; AG-21's first option). Remove Friend takes back one's own half and ignores the other's, which stays theirs: they see an outgoing request where Discord would show nothing.
- *Provisional:* **follows places are readable by anyone** (a list of whom someone follows is public on X; Instagram hides a private account's, which isn't built). Lists places likewise; each list has its own readers.
- *Provisional:* **lists relate to members by `member`**, a relation the member's notices see ("added you to a list"), only where they may read the list (a private list tells no one).
- *Provisional:* **Quipline's home is drawn over the viewer's being**, not their follows place: a viewer with no follows place (any new account) had a page that never finished loading.
- *Provisional:* **a place the viewer may not read is drawn around**: `Composed` no longer replaces the whole page with "This space isn't shared with you"; the parts that list its items say so in the site's words (X's "These posts are protected", Instagram's "This account is private", *from memory*), and the header and its Follow stand. Visiting a place not held asks the relay for it once.
- *Provisional:* the badge on a nav's Notifications counts the causes its page hears (`heard`), so relations to a being that aren't news on that site (`restricts`) aren't counted there.
- *Provisional:* where things are: X's Lists and Settings and privacy under More (*from memory*: X's left nav puts Lists there for many accounts); Settings and privacy on one column with Protect your posts, Follower requests (Accept, Decline) and Notifications from (X has a list of sections beside the open one, and its notification filters are checkboxes of whom to mute, *from memory*); Instagram's Settings under More with Account privacy and per-cause notifications (Off / From profiles I follow / From everyone, *from memory*); follow requests as a line at the top of Instagram's notifications that opens the list; Discord's friends where no conversation is open (*from memory*). Instagram's notices of follows are one row each, so each has its Follow Back.

#### Defects fixed, with causes

- **Photoloop's Follow back never appeared.** The notices' Follow back and the profile's Follow asked whether the viewer related to the person's *posts* place (Quipline's), and Photoloop had no follow; a follow notice's row needed the follower's follows place held by the followed device, which nothing delivered. Now one relation, to the being, delivered by invite and taken up from the inbox.
- **The notices stand-in never saw relations to the being itself**: a being's owner is its key, so `ownedBy(being)` left the being out. The being is now among its own things.
- **Quipline's home never loaded for someone with no follows place** (above).
- **A protected profile was a blank page**, and a profile whose places weren't held showed "isn't shared" until something else fetched them (above).
- Found on the way: "1 posts" on profiles; the requests list's avatars drew initials (owners' pictures weren't passed).

#### CORE-FINDINGS, continued

29. **Nothing tells a requester they were approved.** Approval is a grant on the account's places; grants aren't relations, so neither the requester's notices nor their device hear of it, and the follower's client asks again for what it follows. Instagram's "accepted your follow request" needs either a relation the approver makes as well, or the core delivering a grant to its grantee (the inbox, as `invite` does).

30. **A being's inbox isn't heard until asked for.** Invites written to it reach the device only after something fetches the inbox (`src/world.ts` does it by hand for tomek); the device doesn't subscribe to its own beings' inboxes. The UI now asks once per page.

#### Blocked on the core, and not worked around

- **Who may message, mention or tag you** (PRV-12, GRA-17): a DM is a place its maker names the reader in, and a mention is words; nothing the recipient sets refuses either (OVR, INBOX request handling). Not offered in any settings page.
- **Remove a follower of a public account** (GRA-04, AG-19 / finding 22): nothing to revoke where `*` reads. For a private account it would be revoking their read; there is no followers list to do it from yet.
- **Hiding a private account's follower and following lists**: they're relations in places anyone may read; readers per relation would need FIELD (AG-8).
- **Trusted counts** (CNT, CF3): follower counts are what the viewer's device holds (Gloria sees wren's followers as 1).
- **Deletion** (AG-5): a list can't be deleted, so the click-through can't take a list it made back; it uses the seed's list instead.
- **"Accepted your follow request"** (finding 29 above).

#### Remaining defects, by looking at each surface against its platform

- **Photoloop:** a profile's Following button has no menu (Instagram's opens Close Friends, Mute, Restrict, Unfollow, *from memory*) and there's no Message button beside it; posts, followers and following aren't in one row; followers and following counts don't open lists; Suggested for you suggests the announcement program's being; Requested stays after a request is deleted; no "accepted your follow request"; the settings page is one column, not Instagram's list of settings beside the one open.
- **Quipline:** a protected account's header shows the fallback handle and no picture to a viewer whose device hasn't fetched the account's profile (Gloria on tomek); the Pending button has no hover state; Settings and privacy is one column; X's notification filters are mute checkboxes, here a choice; no list pinning, list following, list members page or list banner; lists can't be renamed or deleted.
- **Roomful:** the header keeps the conversation's tools (bell, pins, member list, search) at home where Discord shows the Friends tabs there; no Online or Blocked tab (presence isn't wired to the list); no Friends entry at the top of the DM list; no Active Now column; Remove Friend isn't behind a menu or asked first.
- **Every site:** a person whose profile the device doesn't hold shows a made-up handle (`@0semdk`) in suggestions and requests.

### Events, roles and onboarding (floor4-community)

Built on `floor4` at 529a169. Everything marked *provisional* is this helper's choice, for the user to confirm. Facts about Discord's data come from its developer docs, read this round (the scheduled event's recurrence rule and its limits, the onboarding, prompt and option objects, the role object); Discord's UI wording and layout (Server Settings → Roles, the onboarding pages, the event's page, the repeat choices) are **from memory**: `support.discord.com` refused automated fetches (403), and so did Reddit's and Meetup's help centres, Facebook's returned only its title, and the web archive couldn't be fetched.

#### Built

| Module | What | Presets using it |
| --- | --- | --- |
| `roles` (new) | A space's named roles: each the core's role on the space by an opaque key (`r` and 12 hex digits, so `@<key>` is one mention word and never a handle), shown by a thing of kind `role` born in the space (`name`, `colour`, `hoist`, `mentionable`, `position`), read by the space's readers, written by its admins (`admin@<space>`); a role thing counts only when its maker made the space or holds `admin` there. Server Settings → Roles: the list with member counts and search, Create Role, Display (name, colour swatches, shown apart, mentionable, Delete Role) and Manage Members (search, Add Members, remove). Deleting revokes the role from every holder and the space hides the thing | `server`, `dms` (the chat overlay) |
| `onboarding` (new), with `src/onboarding.ts` and `src/programs/onboarder.ts` | Discord's server onboarding: the welcome, each question asked while joining (options as cards with emoji and description, one or several, required or skippable), then the rules to agree to; Channels & Roles in the side column to answer again. Answers are a thing the member makes (`in: null`, read by them and `admin@<space>`, the space relating to it by `answered`); their latest counts. The channels they see follow from their own answers; the roles are given by the onboarding program | `server` |
| `events` (extended) | Answers as data (`answers`: Discord's Interested by default; Facebook's or Meetup's Going, Maybe, Can't go are the same option), the first counted on cards; an event's own page (Event Info, who gave each answer, who made it); repeats by Discord's rule (`recurrence`, worked out by readers: `startsOf`, `occurrenceOf`); sharing into one of the space's places as a message relating to the event (`shared`), drawn there as its card by the same module placed inside items; Cancel Event for its maker (`cancelled`); `surface: card`, a side card of coming events | `server` (button, and inside messages), `forum` (Threadhouse's side card) |

The onboarding program is a being like the announcement program: it joins by an invite the space's admin makes (granting `read` and `admin`, since only an admin may grant), keeps only a token limited to its being, and acts over the HTTP API. For each member's latest answers that agree to the rules (where there are some), it grants every role the chosen options name that the space shows as its own role and the member doesn't hold; never `admin`, `read` or `write`, and nothing from an onboarding a non-admin made. It takes none away. Its profile shows the tag APP by its name (*provisional*, Discord's word for an app's account, from memory), and it is a member of the space like anyone, listed as one. The click-through runs it in its own process, as any outside program, and revokes its grants afterwards; the demo node doesn't start it (*provisional*), so it isn't a member of pond people in every screenshot. `src/programs/client.ts` is what it and the announcement program share: joining by an invite, the API with a token, and passes after each change (moved out of `announcer.ts`, which now uses it).

**Who does what, as the task asked (the user's rule that a bot is no different from a person):** the channels a member sees are the member's own data (their answers), since seeing a channel needs no grant and nobody else need agree; the roles their answers name are granted by a being that may grant (the program, holding admin), since a member granting themselves a role is exactly what the core forbids. *Provisional.*

Options added to existing modules: `members` `listed` and `colourOf` Needs (roles listed apart come from the wiring, each member once under the first group they're in; before, a member holding two listed roles was drawn twice); `byline` `colourOf`; `mentions` `shownRoles` (a role's word drawn as `@Name` in its colour) and suggestions by role name; `channels` `hidden` (places the viewer's answers leave out, the shown one listed anyway); `space-settings` `roles: {}` drops its own table of the core's roles (Roomful's Roles page is now the `roles` module's; Threadhouse keeps the table for `mod`).

Seed: pond people's roles as things (Moderators over the core's `mod`, green, shown apart; frog spotters, yellow, held by tomek).

#### Provisional choices

- A role's key is random and opaque; its name is display only, so renaming changes every mention and byline at once. Mentions carry the key in the text (`@rspot0f1a9c`), which the reader draws as the role's name with CSS over the key (`data-label`); while writing, the editor shows the key.
- A role thing is trusted only when an admin made it, and the newest of two showing one key wins by position.
- New roles go on top; there's no reordering yet.
- Onboarding answers are private to the member and the admins; that someone answered is visible to the space's readers (the space's relation). The onboarding thing is the newest an admin made; hiding it (`hides`) turns it off.
- Admins don't meet onboarding (they make it); members who joined before it was made meet it the next time they open the space, since the core has no join time to compare.
- Repeating events: Discord's choices (weekly, every other week, monthly on the nth weekday, yearly, every weekday), stored in Discord's rule fields; a repeating event's stage, count and card follow its next time.
- Sharing an event makes a message with no words and a relation; Discord pastes a link that its client unfurls.
- Cancel Event is offered to the event's maker; any writer of the event may set it (PPR).
- Threadhouse's side card: Reddit's calendar widget, from memory (Reddit's reads a Google Calendar; this lists events made in the community), with no answers.

#### Defects fixed, with causes

- **A member holding two listed roles was drawn under both** (`members` filtered each group from all members); now each is placed once, highest first.
- **The member list counted anyone holding any role as a member** (`beingsIn` lists every principal with a role), so a kicked member who kept a named role stayed listed. Members are now those holding a membership role (`members` `membership`, by default read, write, admin), in the member list and the Roles page alike.
- **Three reads of the same list per space drawn**: the space's emoji, roles and onboarding each asked for the space's items on every change. One shared read (`spaceItemsOf` in `modules.tsx`) now serves them.
- **The click-through left Round 20's "frog count night" event and its interest behind** for every later screenshot; the step now takes its interest back and cancels it. Its Create Thread check read the starter before it was drawn (it passed by timing alone); it now waits for it.
- Found on the way: `members.test.ts`'s kick assumed a kicked member holds no role at all; with named roles, a kick (`revoke-membership`) leaves them, which is the open Round 18 question 4, so the test now checks membership only. Server settings listed other parts' pages after Appearance and Developer; they now come between the space's own pages and those, as Discord's Roles, Emoji, Invites and Audit Log do.

#### CORE-FINDINGS, continued

31. **No grant waits for its grantee.** Reddit's moderator invite makes someone a moderator only once they accept; the core's `invite` grants at once and drops a note in the inbox. A pending grant would need a program to finish it (as onboarding's roles do), or a grant that holds only once its principal relates back (as profiles' two halves).
32. **Nothing says when someone joined.** Onboarding shows to every member who hasn't answered, since nothing records when a being was first granted `read` in a form a view returns.

#### Blocked on the core, and not worked around

- **Rights per prop and overwrites** (PPR, OVR): what a role may do (Discord's permissions tab, per channel, per category); a role that may manage roles but not the server; only Manage Events cancelling events. No Permissions tab is drawn.
- **Ordered roles** (HIER): managing only roles below one's own, and acting only on members below; the onboarding program holds `admin` with no way to hold less.
- **Something acting on its own** (RUN, PUSH): event reminders, events moving to active and completed, a welcome message on joining (Reddit's), Discord's "not started a few hours after" cancellation.
- **Rules as data that refuse** (RULEX): agreeing to the rules gating what one may say.
- **Trusted counts** (CF3): interest and answer counts are the marks the device holds.
- **Deletion** (AG-5): a deleted role and a cancelled event are hidden or marked, not removed; the click-through's shared-event message stays in #🎶-music, saying the event was cancelled.

#### Not done

- Server Settings → Onboarding (no editor: the click-through makes one through the API, as an admin's program would), default channels' limits, the server guide, to-dos and resource pages, Browse Channels.
- Reddit's moderator list in Mod tools and invites (needs CORE-FINDINGS 31 or a program); Threadhouse keeps its table granting `mod`.
- First-run on a site (X's or Bluesky's interests at sign-up): no site has a sign-up here to put it after.
- Facebook- and Meetup-style events on a site: answers, the event page and the card are options any site can use, tested with Going, Maybe and Can't go, but no site imitates Facebook or Meetup, so none draws them. Whether to add such a site is the user's.
- Events on a person's page; calendar views and export (EVT-04); exceptions to a repeating event.
- Role icons, gradient colours, a custom colour picker, reordering roles, View Server As Role, the unsaved-changes bar (each setting saves at once).

#### Tested

`test/community-modules.test.tsx` (roles: what counts as one, colours, the Roles page's acts, members grouped and coloured, members only, role mentions drawn by name; events: repeats and their words, answers as data with the event's page, sharing into a place and drawing it there, cancelling, the side card; onboarding: what counts, latest answers, hidden channels, roles waiting for the rules, the newcomer's pages and the answers they make); `test/onboarding.test.ts` (end to end over the relay: the program joins with admin, grants only after the rules, only the space's own roles, never `admin`; answers private to their maker and the admins; a non-admin's onboarding ignored); the click-through, `r21-community-01` to `14`, each step taking back what it made.

#### Remaining defects, by looking at each surface against its platform (Discord's and Reddit's from memory)

- **Roles** (`r21-community-02` to `05`): no Permissions or Links tab (PPR, OVR), no `@everyone` row, no role icon, no custom colour, no reordering by drag; each setting saves at once, without Discord's unsaved-changes bar. While writing, a role mention shows its key (`@rspot0f1a9c`) until sent; once drawn, a screen reader hears the key and the name.
- **Names** (`01`): the colour is the role's as given, with no adjustment for contrast on the site's background.
- **Events** (`06` to `10`): no Edit Event or Start Event; Cancel sits in the page's footer, not in a "…" menu; sharing is a menu on the card rather than Discord's dialog, and the shared message has no words of its own where Discord's has the link; the repeat field is called Event Frequency from memory; the Threadhouse card is my reading of Reddit's calendar widget.
- **Onboarding** (`11` to `14`): a dialog over the server, not Discord's full page with the server's banner; no Server Guide after it; Channels & Roles reopens the same questions rather than Discord's page with Customize and Browse Channels; the program is listed as a member, "onboarding" with APP, where Discord's server acts without one.
- Every Roomful page after the Round 20 layout-editor steps still has "About this community" in its header (Round 20's open defect, not touched).

#### Left for the user

1. Whether role keys stay opaque random words (as built) and role mentions carry them in the text, or roles get names that are unique in their space.
2. Whether a kick or ban should also take named roles (Round 18's question 4, more visible now that roles have names).
3. Whether onboarding's roles should come from a program holding `admin` (as built), or wait for the core's rules that grant on request (RULEX), and whether the demo node should start it.
4. Whether to add a site that imitates Facebook or Meetup, where Going, Maybe and Can't go, events on a person's page and an event's own page would be drawn.
5. Which of the from-memory details to check: Discord's Roles page wording, onboarding's pages, the repeat choices' words, Reddit's calendar widget.

### Jotter blocks (floor4-jotter)

Settled choice 4 built: a Jotter block's type is a prop; markdown is an input shortcut in the editor and an edge format. Then to-dos as checkboxes, the block menu beside the handle, and Round 20's other Jotter defects. Everything marked *provisional* is mine, for the user to confirm.

#### What was built

| Module or file | What | Presets using it |
| --- | --- | --- |
| `document` | A block's `type` and `checked` are props of its item, kept beside its segment by interact's new `segmentData` and drawn on its lines (`data-block`): headings, bulleted and numbered items (numbers counted per run), to-dos with a real checkbox, quotes, code, dividers, and an empty typed block's placeholder ("Heading 1", "To-do", "List"). Markdown shortcuts (Notion's: `# ` `## ` `### `, `- ` `* ` `+ `, `1. ` `a. ` `i. `, `[] `, `" `, ```` ``` ````, `---`) turn the block and aren't kept. Enter after a heading or quote starts text, in a list item or to-do another of its kind, in an empty one ends the list; Backspace at a typed block's start makes it text; Enter in code is a line. A click or Ctrl+Enter (`block.check`, a command like every other shortcut) ticks a to-do. A click on a link follows it. Saving writes each changed prop with a `set` beside the text's splice; a type or tick changed elsewhere is laid in unless the person changed it here and hasn't saved. Option `types` (below); Needs `pages` and `go` | `notes` |
| `block-handle.tsx` | The menu opens to the left of ⋮⋮, level with it, with "Search actions…" (focused), the block's type named, Turn into ›, Duplicate, Move to and Delete; searching lists matching actions and "Turn into" types; Move to is a page picker ("Move block to…"); arrow keys move between items, Enter in the search picks the first. The drag ghost is the block where it was taken, seen through, under the drop line | `notes` |
| `slash-commands` | An item's `type` replaces Round 20's `turn` and `wrap` (markdown prefixes): a type item asks the editor to turn its block (`turnBlock`, a facet in `public/text/block-types.ts`), and in an editor without typed blocks writes the type's markdown | `notes` |
| `src/blocks.ts` | The one decoder every reader goes through (`blockOf`: the document, search, the item reader's `markdownOf`, export), reading blocks stored before this round; and markdown at the edges (`fromMarkdown`, `toMarkdown`, `blocksOf`, `documentOf`) | — |
| markdown-folder adapter | A note's text is imported as typed blocks, one per markdown block (it went into the page's `body`, which no Jotter page draws); `folderOf` writes pages back as a folder, each block's type as its markdown | — |
| export (`src/export.ts`) | `notes/<title>.md` for each page the being made, by `folderOf`; a block's props in `things.json` as the decoder reads them | `server`'s User Settings, the account page |
| the item reader (`markdownOf` in `public/things.ts`) | A block drawn as an item (search results) is drawn from its type's markdown | every preset drawing items |
| search (`src/search.ts`) | A block is indexed by its words, not its markdown | — |
| seed (`src/furnish.ts`) | Typed blocks: "to read" has two headings, a ticked and an unticked to-do, a numbered list and a quote; the daily note a to-do; the weekly-review template headings | — |

Options added: `document` `types`, a list of types, each as parts, not an enum: `shortcuts` (what typed at a block's start turns it), `next` (the type Enter's new block takes; its own when absent), `ends` (Enter in an empty one makes it text), `numbered`, `check`, `lines` (Enter is a line in it) and `placeholder`. A type not listed is drawn as text with its name. `slash-commands` items take `type` (`turn` and `wrap` are gone: a stored composition that set them no longer decodes; none in the seed did).

#### interact (branch `list-gaps-jotter` in `~/git/interact-jotter`, to merge into `list-gaps`)

- **`segmentData`** (editor, 3613e34; a fast path in 0d1d27e): a value kept with each segment of `segments` by key, moved and joined with it and brought back by undo; a segment Enter splits off another starts with the app's `split` of the other's, found from where the transaction put the new line break and `of`, nothing else of `segments`; `change` (an effect for the app's own transaction), `put` (from elsewhere, out of history), `inverse` (for the app's history: `invertedEffects.of(inverse)`, so the module depends on no history) and `changed` (what to save). `segments` is unchanged. Tests and a design.md entry.
- **`popover` `side: "left"`** (list, 0d1d27e): ending where the anchor starts, level with its top, placed by `right` so the element's width isn't needed. A unit test and design.md.

The prototype was built and tested with `nix develop --override-input interact git+file:///home/me/git/interact-jotter?ref=list-gaps-jotter`; `flake.lock` still names `list-gaps` and needs updating after the merge.

#### The migration

Blocks stored before this round (no `type`, the type as markdown at the text's start) are **read** as typed blocks by `blockOf`, everywhere, and **stored typed the next time someone saves them**: the document compares what it shows with the decoding of what's stored, so a block whose words or type the person changes is saved as a `set` of `type` (and `checked`) and one splice from the stored text, which takes the markdown off. A block nobody changes stays as it was stored. *Provisional*, and why not a write when a writer opens the page: readers who can't write, and every program, have to read old blocks the same way anyway, so decoding on read is needed whatever else is done; a write on open would make every writer who opens a page write to every old block on it (history noise for nothing they did), and two opening it at once would make concurrent first edits of texts born plain, which double the text (CORE-FINDINGS 23). The cost: unchanged old blocks keep their markdown in storage for good, and a program reading raw props without `blockOf` sees it (export and search go through it).

#### Provisional choices

- Type names are `text`, `heading-1`…`heading-3`, `bulleted`, `numbered`, `to-do`, `quote`, `code`, `divider`; `checked` is a boolean prop written only when true at make. Headings deeper than 3 in markdown become heading 3, and a code block's language isn't kept (both listed as losses on import).
- **Move to** makes the block anew at the end of the other page, born there with that page's readers, and takes it out of this one (emptied and hidden, as a join does), out of undo; Notion keeps the block itself. An item can't change where it was born (below). The pages offered are those this device holds whose title holds what's typed, the page shown left out.
- `>` is Notion's toggle, not built, so it turns nothing; `"` makes a quote, as in Notion.
- From memory, not from Notion's help (which doesn't say): the menu opening to the left of the handle, "Search actions…" and "Move block to…" (the help says only that the Ctrl+/ menu has "a text box at the top"), the menu naming the block's type, ```` ``` ```` as the code shortcut (the help gives Ctrl+Alt+8 and `/code`), Enter in an empty list item ending the list, Backspace at a typed block's start making it text, the type a quote's next block takes, the empty-block placeholders, heading sizes and the space above them (1.875, 1.5, 1.25 em; 2, 1.4, 1 em), and the moved block landing at the end. Checked against https://www.notion.com/help/keyboard-shortcuts and https://www.notion.com/help/writing-and-editing-basics: the shortcuts `[]`, `*`/`-`/`+`, `1.`/`a.`/`i.`, `#`…`###`, `"`, `---` and `>` (toggle), Ctrl+Enter for a to-do, and the ⋮⋮ menu's Turn into, Duplicate, Move to and Delete (it also has Color, Copy link to block, Comment, Suggest edits and AI items, not built).
- The formatting toolbar's Quote and List aren't offered in the document: they wrote markdown, and a block's type is the block's.

#### Defects fixed, with causes

- **To-dos were `- [ ]` text.** A block's type was markdown in its text (Round 20's choice). Now a prop, with a checkbox drawn by the editor; the tick is the block's `checked`, saved with a `set`, so other devices see it (tested over the relay: a tick here reaches the other device, and one made there shows here).
- **Numbered items didn't show their numbers.** The editor drew the markdown `1. ` as typed, and Turn into wrote one number from the line before that nothing renumbered. Numbers are now drawn per run of numbered blocks, counted again after another type.
- **A heading had less space above it than Notion's.** Every block had the same 10 px gap; a heading's first line now has more above it by level.
- **The drag ghost covered the line under it.** It was centred on the pointer, over the drop line, which had no z-order of its own. It now keeps the block where it was taken (offset by where the grip was pressed), is seen through, and the drop line is drawn over it.
- **The block menu opened below the handle.** `createMenu` placed it `below`, and interact's `popover` had no side to the left of an anchor; `side: "left"` was added there.
- **Links in the editor couldn't be followed.** The editor's links are syntax, not anchors, so the shell's link handling never saw them; a click on a link (found in the syntax tree) goes to its address through `go`.
- **An imported note drew nothing in Jotter**: the adapter put its text in the page's `body`, which no Jotter page draws.

#### CORE-FINDINGS, continued

33. **No op sets several props at once.** A block turned and changed in one move of the person's (a migration taking the markdown off and setting the type; Turn into with text) is two or three ops, so a reader between them sees half (an old block's text without its markdown and no type yet reads as text), and a failure between leaves half. The document reads what's stored by one rule, so it shows whichever half landed. The change: a `set` of several props in one op.

34. **An item can't move to another container.** Where an item was born is fixed (and not even askable, finding 20), and placing it elsewhere by `contains` keeps the readers it was made with, so Notion's Move to, which keeps the block, is a new block here.

#### Blocked on the core, and not worked around

- Moving a block with its identity (above).
- Rights per prop (AG-2): anyone who may write a page's blocks may tick its to-dos and change its types.
- One op for a type and a text (above).

#### Remaining defects, by looking at each surface against Notion

(See the screenshots `r21-jotter-01-typed-blocks` to `r21-jotter-07-link-followed`, and `88-jotter-block-drag`.)

- The checkbox is the browser's own, tinted by the accent, not Notion's square; a ticked to-do is struck through and quiet, as Notion's (from memory).
- The block menu lacks Color, Copy link to block, Comment, Suggest edits and the AI items, and shows no shortcut hints (Ctrl+D duplicate, Ctrl+/ to open it from the keyboard aren't built); there's no "last edited by" footer. Move to's picker lists titles only, without each page's icon or path, and offers no new page.
- The handle and the block menu can't be reached from the keyboard (no Ctrl+/); the a11y helper's area.
- The drag ghost is the block's words at its place, seen through; Notion's carries the block's look (a heading stays large).
- Dividers are a line drawn under an empty editable line, which the cursor can enter; Notion's divider is a block the cursor skips. Code blocks have no language and no highlighting.
- `[[Name]]` written on import stays as words in the block; links followed by a click are markdown links.
- A block moved to another page by Move to is new there (above); its backlinks, if any, aren't moved.
### Accessibility (floor4-a11y)

The click-through runs axe-core (4.14.0, a pinned dev dependency) over every surface it reaches, inside every space's shadow root, and fails on any violation; every site was driven by the keyboard alone, its accessibility tree read through CDP, and reduced motion checked from both the person's setting and the system's. The fixes are at the root: the tokens, the renderer, the shared surfaces and menus, and the modules that draw the markup, so surfaces other helpers add inherit them.

**The audit.** `audit(page, what)` in `scripts/browse.ts` injects axe once per document, waits for finite animations to finish, runs it over the document (axe walks open shadow roots itself), and records each violation once by rule and element with every surface it was seen on; the run fails at its end if any were. Every `shot()` audits what it photographs, and steps can audit surfaces they don't photograph (`audit(page, "the profile menu")`), so a step another helper adds is audited as soon as it takes a screenshot. All of axe's default rules run (WCAG 2.0–2.2 A and AA, and best practices). One rule is narrowed, with its reason: `color-contrast` doesn't look inside a space drawn with an owner's stylesheet (`.space-frame[data-styled]`), since those colours are the owner's (the look editor shows their contrast as they're chosen) and the app can't change them without overriding the owner. The first run found 4,225 element-level violations of 19 rules; the last found none.

`tabThrough(page, what, n)` presses Tab `n` times and checks that every control that takes focus inside a space shows it (an outline, ring or colour that goes when it loses focus; a text field's caret counts), on each site's own skin.

**What was built**

| Module or piece | What | Presets using it |
| --- | --- | --- |
| `landmark` on a region (`src/composition.ts`), drawn as its element by `public/space/space.tsx` | A region may be a landmark (`main`, `navigation`, `complementary`, `region`, `search`, `banner`, `contentinfo`), named by its `label`; it is drawn as `main`, `nav`, `aside`, `section`, `header` or `footer` (not a role on a `div`: a module's `header` or `footer` is a page banner unless it is inside one of those elements) | every preset: one `main` per page; Roomful's server rail ("Servers sidebar"), channel column, channel header and thread sidebar; X's left column as its banner and its sidebar; Reddit's community header, sidebar and about column; Notion's sidebar |
| `skip-link` (`public/space/modules/skip-link.tsx`) | Out of sight until focused, the first stop in the space; moves focus to a layout region by name. A button, since a space is in a shadow root a page's `#fragment` never reaches (and axe looks for a fragment's target in the document only) | Quipline ("Skip to main content", "Skip to trending"), Roomful ("Skip to content"), Threadhouse ("Skip to main content") |
| `public/roving.ts` | The WAI-ARIA composite keys: one Tab stop (a roving tabindex), arrows, Home and End, radio groups checking as they move, nested widgets and fields keeping their own keys | every `createMenu` menu with role `menu`, in-place menus, the browser's tab strip, the reaction picker, who-reacted's tabs, the message toolbar (`item-tools`), polls' and labels' radio groups, region tabs |
| `menuInPlace` (`public/menu.ts`) | A menu drawn in place (Roomful's server menu, the account menu) closes on Escape and outside presses, gives focus back, opens on its first item | `space-menu`, `account` |
| `public/live.ts` (`speak`) and `Said` (`public/failure.tsx`) | Two live regions made once in the document; words go into them after they're there. `Said` draws an outcome and says each new one | outcomes of person actions, moderation, follow, invites, story replies; the shell's toasts |
| `feed` option `announce` | A windowed list says each item someone else wrote as it arrives ("dae: …") | `server`, `dms`, `messages` |
| `title` option `empty` | The heading while nothing is shown | `dms` ("Direct Messages") |
| `byline` option `heading` | The byline is the item's heading (`h2`), as Discord's message headers are, so a screen reader moves message by message | `server`, `dms`, `messages` |
| interact `toolbarKeys` (`list-gaps-a11y`, de566b1) | The WAI-ARIA toolbar keys composed onto a toolbar's buttons; `toolbar` gave `role=toolbar` and nothing gave its keys | the composer's formatting toolbar |

**Defects fixed, with causes**

- **Text on the accent failed contrast on Roomful and Quipline** (white on mint 2.6:1, white on tangerine 3.7:1). `--accent-text` chose black or white by OKLCH lightness at 0.7, which isn't where the two contrasts cross. It now chooses by relative luminance (the `y` of the accent in XYZ) at 0.1791, where black and white have equal contrast, so text on any accent is at least 4.58:1.
- **The accent as text failed contrast** (links, mentions, Photoloop's Switch, the poll's add-answer, search tabs; 3.0–4.3:1). A new derived token, `--accent-ink`, is the accent scaled in luminance (keeping its hue) to at most 0.12 on light surfaces and at least 0.45 on dark ones; every `color: var(--accent)` in both stylesheets uses it.
- **`--bad` and `--good` failed as text on light surfaces** (4.47:1, 3.9:1): darkened to `#a8322b` and `#267a43`. The CSS view's string colour likewise. Opacity used to quieten text (offline members, the layout editor's region names, a dragged block, Jotter's markdown marks) is now `--text-quiet`.
- **Lists that weren't** (1,998 `listitem`, 1,941 `aria-required-parent`): `ol.items` had `role=feed`, which `ol` can't take and whose children must be articles; it is a list again (`aria-setsize`/`aria-posinset` stay on its items). Menus held bare `li`s; they are `role=none`. The reaction picker was a listbox per group of `li > button[role=option]`; it is one listbox of groups, with arrow keys. The layout editor's part picker, Rummage's suggestions and the search box's suggestions were listboxes of links or plain buttons; they are lists. Jotter's page tree claimed `role=tree` with no tree keys and links and buttons inside each item; it is nested lists with disclosure buttons (`aria-expanded` on the toggle; the hook is now `.tree-node[data-expanded]`).
- **The shell's profile menu was `role=menu`** holding checkboxes, radio groups and an ordering list; it is a dialog. The browser's tab list held its New tab button and each tab a focusable close button: the button is beside the list, the close is a pointer-only mark (Delete closes the focused tab, as the Practices' tabs allow).
- **No landmarks** (`region` on nearly every surface, no `main`, duplicate banners and contentinfos from module `header`s and `footer`s): regions are landmarks, above; modal and popout surfaces are `section`s, so their footers are theirs.
- **Names**: the omnibox is a combobox with its suggestions' active option; the reaction and repost buttons' names include their counts (label in name); Photoloop's nav kept its labels from assistive technology while the notifications panel collapsed it (`display: none`, now visually hidden); the invite link field, the graph (a group of links, not an image whose links vanished), Rummage's and the new tab page's headings.
- **Headings out of order, and pages without one**: an item's title is `h2` (was `h3` under the page's `h1`); chat bylines are `h2`; a poll's question and an embed's title are no longer headings (their groups are named by them; in a windowed chat a grouped message's poll could follow the page's `h1` directly); settings' and the thread members' sub-headings are `h2`. Pages without an `h1`: each site's logo in `site-nav` is one (X's is), Jotter's page title is inside one, the graph page has "Graph view", Roomful's DM home says "Direct Messages" (`title` option `empty`), a DM's renamable title is a button inside one, the new tab page and Rummage's results have one. Item-level `section`s with names (replies, polls, embeds) were region landmarks repeated per item; they are groups.
- **Menus drawn in place had no Escape**: `space-menu` and `account` now close on Escape and an outside press and give focus back; every `createMenu` menu gives focus back to its button when it closes with focus inside.
- **Popouts and modals didn't take focus** (a keyboard user stayed behind them): they take it as they open unless something in them did, and a modal keeps Tab inside it. They also mark themselves keybinds' overlays (`data-keybinds-modal`, `open`), so the page's bindings (Escape to mark read, j and k) don't hear keys pressed in them, and hold what modules draw in a `section` (no box of its own), so a module's `header` or `footer` there is the surface's, not the page's banner or contentinfo.
- **An in-place menu never closed on Escape**: `dismiss` listens on its elements' document, and an element from a Solid template is in another document until it's inserted; `menuInPlace` sets it up once mounted.
- **The search box's suggestions closed when Tab moved into them** (it closed on the field's blur): it closes when focus leaves the whole box, and on Escape.
- **Reduced motion missed the person's setting in several places**: `--duration` (every hover and state transition) and `--tab-anim` were zeroed only by the system's media query; the tab strip's script checked only the system's; the skeleton shimmer, the look editor's motion preview and the layout editor's outlines had their own media queries or literal durations; Roomful's server icons a literal `.15s`; a revealed search hit scrolled smoothly by the system's setting only. One switch, `--motion-allowed` (0 under the person's Reduced, or the system's unless the person chose Full), now scales every duration token, and every animation and transition takes its duration from a token (`test/motion-tokens.test.ts` holds both stylesheets to it).

**Provisional choices**

- *Provisional:* `landmark` is a field of a region in the composition, named by the region's `label`, rather than a module's or a convention on region names. Which regions are landmarks in each preset is mine, from what I recall of each platform (Discord's "Servers sidebar" and channel header, X's banner column); the labels are from memory, not checked.
- *Provisional:* skip links where I recall the platforms having them (X's "Skip to home timeline"/"Skip to trending" written as "Skip to main content"/"Skip to trending", Reddit's "Skip to main content", Discord's "Skip to content"); none on Photoloop or Jotter. From memory.
- *Provisional:* chat bylines as headings (Discord's message headers are headings, from memory); new messages said politely as "name: words"; outcomes said politely.
- *Provisional:* the reaction picker's arrows move one emoji at a time, not by rows.
- *Provisional:* the story bar keeps filling under reduced motion: it is how long the story has left, timed by the viewer, not decoration (`test/motion-tokens.test.ts` names it as the one exception).
- *Provisional:* the browser tab's close mark is pointer-only; the keyboard closes with Delete or Ctrl+W.
- *Provisional:* each site's logo heads its pages (`h1` in `site-nav`), as X's does.

**interact**: `toolbarKeys` on `list-gaps-a11y` (de566b1, from list-gaps 289a802): one module, its own shapes, tests, a design.md entry and a `.changes` file. It needs merging into `list-gaps`; the prototype uses it in the composer's toolbar, and until the flake input moves its check needs `--override-input interact git+file:///home/me/git/interact-a11y?ref=list-gaps-a11y`.

**The release.** axe-core is a dev dependency and the release installs with `--production`, so the `node_modules` output is unchanged: `nix build .#release` built a new fixed-output derivation (its name carries the lock's hash) that matched the existing `outputHash`, which stays.

**Remaining defects, by looking at each surface**

- Jotter: the block handle and its menu are pointer-only (`tabIndex=-1`; the "/" menu is the keyboard's way to turn a block, but duplicate, delete and move have no keys).
- Every site: a list of items has j and k but not the Practices' feed keys (Page Up, Page Down), and is labelled "Items" everywhere, not "Messages in #general" as Discord's is.
- The reaction picker's arrows move one emoji at a time; Discord's move by rows.
- Contrast inside a space drawn with an owner's stylesheet isn't audited (above), and placeholders (Jotter's "Untitled") aren't checked by axe.
- The focus check covers the first 40 Tab stops of each site's first page, not every page; each site's skin showed its ring there (`r21-a11y-1*-*-focus`).
- Landmark labels, skip-link wording and chat bylines as headings are from memory of each platform, not checked against them this round.
- Roomful's buttons on the accent are black on mint and Quipline's black on tangerine, where Discord and X put white on theirs: the contrast rule decides, and an owner or a theme with a darker accent gets white.

**Screenshots**: `r21-a11y-01-quipline-skip-link`, `r21-a11y-02-roomful-menu-keyboard`, `r21-a11y-03-reaction-picker-keyboard`, `r21-a11y-10-quipline-focus` to `r21-a11y-14-jotter-focus`.
### Media (floor4-media)

Video, voice messages and albums as floor modules. None draws anything of its own in an item: each lends a part to an existing primitive through the table (`public/space/modules.tsx`), so `attachments` stays the one path that draws files and the composer's tray the one path that uploads them.

| Module | What | Presets using it |
| --- | --- | --- |
| `video` | A player `attachments` draws videos with: the declared size from the first frame, the frame the uploader's browser took (`<prop>:poster`), muted autoplay while at least half in view (none under reduced motion), loop, a sound button and the time left, the browser's controls or a press to play | `timeline`/Quipline's posts (autoplay, controls), `server`/`dms` (controls), `messages`, Photoloop's posts (autoplay, loop, no controls, sound), `forum` (autoplay) |
| `voice` | A composer part recording from the microphone (MediaRecorder, Opus; a fake recorder in tests) with the time, a live waveform, Delete and Send; the recording goes as a chosen file declaring `duration` and `waveform` (64 bytes, base64). A player `attachments` draws any audio that declares a waveform with: play, the waveform filling as it plays (a slider: click, arrows, Home, End), the time, speeds | `server` and `dms` (speeds 1×, 1.5×, 2×; the microphone in the bar beside the field), `messages` |
| `carousel` | An arrangement `attachments` places pictures and videos with: one at a time in a scroll-snapped track (swipe), arrows, arrow keys, dots or a count, all at the first one's shape held between `narrowest` and `widest` | Photoloop's posts (feed and post modal; 4:5 to 1.91:1, dots), `forum` (1:1 to 16:9, a "1/3" count) |

Changed in the existing primitives:

- `attach.tsx` (the tray): a chosen file is measured in the browser before it can be sent (`probe` Need; `public/space/probe.ts`: pixels, length, a video's frame as JPEG of at most 1080 px), declared with it (`width`, `height`, `duration`, `poster`), and the frame uploaded beside the file as `<prop>:poster` in the same retryable upload; Send waits while measuring ("Getting the files ready…"). `add(file, about)` chooses a file made in the page.
- `attachments`: reads what each file declares beyond `kinds`' `Attachment` from the item's props itself (`shownOf`), since kinds are decoded by the module that needs them; images carry `width`/`height` and the figure `--media-shape`; Needs `blob`, `players` (tried in order) and `arrange`. Rows are keyed by prop, so a playing video keeps its element while likes and replies change the item around it.
- `composer`: the tray always exists, so parts can attach files even where people can't choose any (`attach: "none"`); a part's `View(send, attach)` gets `attach`, and its `send` sends what's chosen with it; options `bar` (parts beside the menu, not in it), `own` (which of the viewer's places "own" is: `posts` or `gallery`), `submit` (the button's words); Need `posts` became `own(place)`, and `probe`.
- `gallery`: Need `picture` became `tiled` (the first picture or video's frame, its type, how many); corner marks for albums and videos; option `tabs` (by the profile's tab key, media types and the tiles' shape and columns) and `emptyTabs`; Need `tab`.
- `site-nav`: option `acts` (entries doing the site's main action: Photoloop's Create opens the dialog composer into one's own pictures).
- `feed`: the profile's Media tab counts attached pictures and videos, not only the `image` prop.
- `/api/blob` answers one `Range` (206, 416, `accept-ranges`), which media elements need to seek (`byteRange` in `src/http.ts`).
- Seed (`src/furnish.ts`, `src/sounds.ts`): a three-picture album of dae's, and voice messages from tomek in #general and in his DM with priya, synthesised as WAV here.
- Icons: `chevron-left`, `volume`, `muted`, `album`, `reel`.

*Provisional:*

- A voice message is any audio attachment that declares a waveform; no flag on the item. Discord's file name `voice-message.<ext>` (from memory). The live waveform is the recorder's peak level every 100 ms; the declared one is those peaks resampled to 64 steps and scaled so the loudest is 255. Recording stops at `max` (600 s) and waits for Send or Delete.
- Roomful offers recording although Discord's desktop and web clients don't (a third-party guide, March 2026, says there's no desktop button; Discord's own help refused fetches); playback speeds are on desktop since Discord's 3 June 2025 patch notes. The player's time shows the length until it plays, then the time played (WhatsApp's, from memory).
- The carousel applies to a single picture too (no controls are drawn), so a lone picture also takes the 4:5–1.91:1 crop, as Instagram crops (from memory).
- Reels on Photoloop's profile are the videos among the person's posts at 9:16 (shape from memory); no Reels feed (MED-09).
- Photoloop's Create is the dialog composer: caption, files, Share. Instagram's is steps (select, crop, filters, caption); not built. Someone without a pictures place (priya, in the seed) is told there's nowhere to post: making one needs a choice of its readers, which is the user's.
- X's video: muted autoplay with the browser's controls; X's own control bar and the media viewer from memory, not imitated.

**Defects fixed, with causes:**

- A dialog composer's send button (Quipline's Post, Photoloop's Share) was transparent: `.modal footer button` resets every button in a modal's footer, and the writer's bar is a footer. A rule for `.composer-submit` in modal footers.
- Videos couldn't be sought by a player asking for a range: `/api/blob` answered every request whole.
- The Media tab of a profile left out posts whose pictures are attachments (it read only the `image` prop).

**Blocked, and not worked around:**

- EDGE: transcoding (a video plays only where the viewer's browser plays its format; MediaRecorder's WebM doesn't play in Safari), thumbnails and waveforms made at the node, transcription of voice messages.
- VIEW: view counts on videos and Reels tiles; "played" marks on voice messages; view-once voice and media (PRV-05 also needs AG-5).
- AG-5: deleting a sent voice message or video.
- CORE-FINDINGS 25 (a blob can't be attached by reference) applies to Forward of a voice message: its bytes are copied again.

**Remaining defects, by looking at each surface against its platform** (screenshots `r21-media-01` to `r21-media-11`; the platforms from memory, since their help pages refuse fetches):

- Quipline messages: X draws a voice message in its bubble with an avatar and no speed; ours has no avatar beside it; X's own video controls aren't imitated.
- Roomful: Discord's voice message is a wider card with a play button, waveform, time and speed on the message's surface colour; ours is a pill. Discord's mosaic for several pictures isn't imitated (they stack). The microphone sits after the field, as on Discord mobile.
- Photoloop: Create is one dialog, not Instagram's steps, and has no title "Create new post"; the post modal's carousel letterboxes in black where Instagram sizes the modal to the media; no mute state shared across videos (Instagram remembers it); no Reels feed or tagged people; Reels tiles show no play count (VIEW).
- Threadhouse: the gallery carousel has no seeded post; it's tested in `test/media-players.test.tsx` only.
- Every site: no video lightbox or full screen beyond the browser's own controls; a video's frame is taken at 0.5 s, not chosen.

**Click-through steps of others changed by this work:** the seed's new album makes dae's Photoloop profile three tiles, its newest an album (steps 60–61 count three and look for any picture in the opened post). The reaction picker's step found no message with reactions drawn in #general (only messages with reactions carry the button), where the base found one; the cause wasn't established (the seed's voice message there, or pictures now declaring their size so rows measure at their final height, both change which older rows are drawn): it now opens the picker from the newest drawn message's tools, pressed in place.

Tested: `test/media-players.test.tsx` (attachments' declarations, players and arrangement with rows kept; the video player's options; the voice player's bars, slider and speeds; recording through a fake recorder: send, delete, a refused microphone; the composer sending a recording as an attachment with its upload, the microphone outside the menu; the tray measuring, uploading a frame and adding a made file; the carousel's shape, steps, keys and single slide; the grid's marks, tabs and empty tab; Create in the nav; byte ranges). Existing tests updated for the changed Needs. The click-through (`r21-media-*`) records from Chromium's fake microphone and makes a video in the page with MediaRecorder.
