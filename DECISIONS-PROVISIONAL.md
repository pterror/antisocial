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
