# antisocial

A private world for a small group of friends. It has its own chat, short posts, photos, forum, notes and search, and they all share the same people, posts and places.

The long-term idea is a whole world rather than a set of apps: shops, money, homes, games, places to go. None of that is here yet.

This is a work in progress. Expect missing pieces.

## Sites

| Site | What it is |
| --- | --- |
| Roomful | group chat |
| Quipline | short posts |
| Photoloop | photos and stories |
| Threadhouse | forum |
| Jotter | notes |
| Rummage | search |

## Running it

You need [Nix](https://nixos.org). The flake also uses two repos that are only on my computer (`antisocial`, the old core, and `interact`), so for now `nix develop` won't work anywhere else.

1. Start the database and server on port 8790, as described in [server/README.md](server/README.md).
2. Fill it with some example people and posts, once:

   ```sh
   nix develop -c bun install
   nix develop -c bun run ui/demo.ts --world http://127.0.0.1:8790 --out demo.json
   ```

3. Start the pages, then open http://127.0.0.1:8080:

   ```sh
   nix develop -c bun run world --world http://127.0.0.1:8790 --demo demo.json
   ```

## Code

- `db/`: the world as a Postgres database, including who may do what
- `server/`: the Rust server, which keeps everyone's screens up to date
- `client/`: talks to the server, and keeps working offline
- `ui/`: the sites, in SolidJS
- `src/`: the old server, being replaced
- `public/`: the old pages, plus styles and icons the new ones still use

## Tests

```sh
nix develop -c bun run check
nix develop -c bun test test/ui
nix develop -c bun test test/world   # needs DATABASE_URL, and BROWSER_PATH for the browser tests
```

The database and server have their own, run with `cargo test` in `db/` and `server/`.
