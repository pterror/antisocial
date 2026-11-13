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

The page is a browser on the device you look through. Its sites are the platforms, all over the same world: **murmur.social** (timeline and profiles), **porch.chat** (servers and DMs), **thicket.forum**, **glimpse.photos** (with stories) and **loam.notes**. The profile button switches persona and device, picks a client theme, and turns on the raw inspector.

Above every page is a bar the page owns, outside the space: what the space is composed as, **Parts** (turn modules on and off, for you), **My theme** (edit your client theme on the live page), and, on a space you own, **Customise look**. A space someone styled says who, with a switch to see it without their style. Wren's profile is styled; frogposting has its own composition (no downvotes).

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
- `src/composition.ts`: modules, compositions, patches and the platform presets, decoded from the core's JSON
- `src/owner-css.ts`: the policy for a stylesheet an owner gives their space
- `public/space/`: the module system's UI: `ctx.ts` (what a module gets), `space.tsx` (a space drawn from its composition), `frame.tsx` (the shadow root and the frame around it), and the modules in `items.tsx`, `places.tsx`, `notes.tsx`
- `public/sites.tsx`: the sites: which preset and which space each URL shows, and the bar over each space
- `public/style/`: the style editor (`editor.tsx`, `model.ts`), the parts panel, the token list
- `public/chrome.css`, `public/space.css`: all the styling, over the hooks below
- `public/`: the rest of the UI (browser shell, keys, palette)

See `DECISIONS-PROVISIONAL.md` for the choices made here that the notes leave open. None of them are decisions for the real project.

## Writing and keys

Every composer is interact's markdown editor (`~/git/interact`, linked as a dependency; that checkout has to exist), and posts are drawn by its reader with the same grammar and Look. Every shortcut is a command in `public/commands.ts`, routed through interact's keybinds: **Ctrl+K** opens the command palette, **?** the cheatsheet, and **about:keys** (profile menu → Keyboard shortcuts) rebinds them.

## Platforms are compositions

A platform is a list of modules with options (`src/composition.ts`), nothing more. murmur's timeline is `composer, feed(followed), byline, repost, thread(count), reactions(like)`; porch's server is `spaces, channels, title, feed(oldest, grouped), byline, pins, embeds, reactions(emoji), thread(panel), composer(trail), members(mod)`; and so on for the profile, DMs, forum, photos and notes. None of the six has code of its own: a site (`public/sites.tsx`) only says which preset and which space a URL shows.

- **Modules** are behaviour and data drawn as semantic parts into regions: a space has `nav`, `header`, `lead`, `items`, `trail`, `aside`; each item has `head`, `side`, `body`, `foot`. A module may give a space part, item parts, and a `target` (which container the space shows: a chosen channel, a page). Modules meet only through the context (`public/space/ctx.ts`): the target, the focused item, the order, the open panel. A new module is an entry in the union, its decoder, and its parts.
- **A space's composition** is its `composition` prop, set like any prop (so the core decides who may); without one, the site's preset. **A person's patch** (`remove`, `add`) lies over it for them alone, kept in their own `prefs` thing in the core.
- A variant is data: frogposting is the forum preset with `reactions.values = [1]`.

## Styling

All styling is two stylesheets over semantic markup: `chrome.css` for the page around spaces, and `space.css` inside every space. Tokens are custom properties on `:root` (`--bg`, `--surface`, `--surface-2`, `--text`, `--text-quiet`, `--accent`, `--accent-text`, `--line`, `--good`, `--bad`, `--font`, `--font-size`, `--radius`, `--gap`, plus `--chrome`, `--chrome-2` for the shell). A theme replaces them, or anything else.

**Hooks.** Every module's part carries the module's name as its class, and its pieces are `module-piece`:

| Where | Hooks |
| --- | --- |
| space | `.space[data-composition][data-kind][data-modules]`, `.space-nav`, `.space-main`, `.space-header`, `.space-lead`, `.space-items`, `.space-trail`, `.space-aside` |
| items | `ol.items[role=feed]`, `li[data-state=selected][data-grouped]`, `article.item[data-kind][data-depth][data-state=focused]`, `.item-head`, `.item-side`, `.item-body`, `.item-foot`, `.text` (the markdown), `.focused`, `.up` |
| byline, heading | `.byline`, `.byline-avatar`, `.byline-name`, `.byline-handle`, `.byline-time` (a `time[datetime]`), `.pin`, `.heading` |
| reactions | `.reactions[data-show=count\|score]`, `.reaction[data-value][data-prop][aria-pressed]`, `.reaction-count`, `.reactions-score`, `.reaction-add`, `.reaction-open[aria-expanded]`, `.reaction-picker` |
| thread, repost | `.thread-link[data-count]`, `.thread-count`, `.replies`, `.replies-toggle[aria-expanded]`, `.reply-open`, `.thread-panel`, `.repost`, `.repost-open`, `.repost-menu`, `.quoted[data-bare]`, `.reposted-by` |
| media, embeds | `.media-image`, `.embeds`, `.embed[data-embed=game\|list]`, `.board`, `.cell[data-mark]` |
| composer | `form.composer[data-enter]`, `.composer-title`, `.editor[data-editor][data-language]`, `.composer-bar`, `.composer-count[data-state=near\|over]`, `.composer-submit` |
| places | `.spaces`, `.spaces-item[aria-current]`, `.channels`, `.channel[data-kind][aria-current]`, `.title`, `.title-name`, `.title-topic`, `.profile`, `.profile-banner`, `.profile-name`, `.profile-handle`, `.profile-bio`, `.profile-follow[aria-pressed]`, `.members`, `.members-group[data-role]`, `.member`, `.about`, `.sort`, `.sort-choice[aria-checked]`, `.stories`, `.story`, `dialog.story-viewer`, `.story-progress li[data-state]` |
| notes | `.tree`, `.tree-node[aria-expanded][data-kind]`, `.tree-row`, `.tree-link[aria-current]`, `.page`, `.page-title`, `.blocks`, `.block`, `.links`, `.link`, `.tags`, `.tag`, `.backlink`, `table.table`, `figure.graph`, `.graph-node[data-state=orphan]`, `.graph-edge` |
| state | `.empty`, `.closed`, `.loading`, `.problem`, `.avatar` (`--avatar-hue`, `--avatar-size`) |

**Two kinds of custom CSS.** A viewer's **client theme** is how everything looks to them: one of the built-in ones (profile menu) or their own (**My theme**), kept in their prefs and applied to the page and inside every space. A space's **owner stylesheet** (its `style` prop) is how everyone sees that space. Each space is drawn in its own shadow root on a host inside a frame the page owns; the owner's sheet is adopted into that root only, the frame clips and contains it, and `src/owner-css.ts` removes anything that could fetch, add words to the page, or hide either by escaping. Inside a styled space the owner's sheet comes after the viewer's theme.

**The style editor** (Customise look, My theme) works on the live page. Hover shows what a click would pick and its hook; a pick selects the hook, outlines every element it reaches, and offers widening to any hook above it. Properties show what the page has now as placeholders; set ones are bold with a reset. Lengths scrub by dragging their label and step with arrow keys (Shift ×10, Alt ÷10). Colours take a picker or a token. Tokens are edited on `:host`. The source view is interact's editor with the CSS grammar; every visual change is an edit in it, so undo covers both, and moving the cursor into a rule picks that rule. What the policy drops is listed under the source, with why. Saving happens a moment after the last change.
