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
