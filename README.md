# antisocial-network prototype

A prototype of the idea in `~/git/rhizone/github-io/incubating/antisocial-network.md`. It's built on the spike core in `~/git/exoplace/antisocial` and uses only that core's typed wrapper (`bindings/index.ts`, mapped in `tsconfig.json`). A chat, a personal page, a game and a shared list are all built on the same core at once, and none of them comes first. The notes say the architecture is tested by building on it together, and this is that kind of test.

That checkout has to exist with its native or wasm bindings built. The prototype doesn't build them.

## Run

```sh
nix develop -c bun install      # once
nix develop -c bun run start    # http://localhost:8787 (PORT=… to change)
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

The left rail switches between apps, all over the same world: **Timeline** (`1`), **Chat** (`2`, servers and DMs), **Forum** (`3`), **Photos** (`4`, with stories) and **Notes** (`5`). The top bar picks the device you look through and who you are on it. **inspect** shows the raw thing behind the current view.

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
- `test/adapters.test.ts`: a markdown-folder vault imported through the one adapter interface, with its losses listed
- `test/world.test.ts`: the startup world, including that a refused post leaves nothing on the relay

## Layout

- `src/protocol.ts`: the relay wire protocol. Ops travel in the core's wire form.
- `src/relay.ts`: the relay
- `src/device.ts`: a device. Keys, fetching as a given being, sending every write to the relay.
- `src/actions.ts`: what anyone can do to anything, written once
- `src/inputs.ts`: shorthand for the inputs to `make`
- `src/adapters/`: the adapter interface and the markdown-folder import
- `src/views.ts`: read-only projections of one replica
- `src/world.ts`: the test world
- `src/main.ts`: the HTTP server and the UI bundle
- `public/`: the UI

See `DECISIONS-PROVISIONAL.md` for the choices made here that the notes leave open. None of them are decisions for the real project.

## Writing and keys

Every composer is interact's markdown editor (`~/git/interact`, linked as a dependency; that checkout has to exist), and posts are drawn by its reader with the same grammar and Look. Every shortcut is a command in `public/commands.ts`, routed through interact's keybinds: **Ctrl+K** opens the command palette, **?** the cheatsheet, and **about:keys** (profile menu → Keyboard shortcuts) rebinds them.
