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
