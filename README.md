# antisocial

Self-hosted social platform for small groups: chat, microblog, photos, forum, notes and search over one shared database.

Rust + Postgres backend, SolidJS frontend. WIP.

## Requirements

- [Bun](https://bun.sh) >= 1.4.2
- Rust (stable)
- PostgreSQL 18

`flake.nix` still has local paths in it, so it won't work on other machines yet.

## Setup

```sh
git clone https://github.com/pterror/antisocial && cd antisocial
git clone --branch antisocial-2026-11 https://github.com/pterror/interact deps/interact
bun install

# database
db/pg start
eval "$(db/pg env)"
createdb world

# server, on :8790
cd server
cargo run -- migrate --database-url "postgres://postgres@localhost/world?host=$PGHOST"
psql -c 'create role world_login login replication in role world_server'
cargo run -- serve --database-url "postgres://world_login@localhost/world?host=$PGHOST" --dev-sign-in
```

In another terminal:

```sh
bun run ui/demo.ts --world http://127.0.0.1:8790 --out demo.json   # seed data, once
bun run world --demo demo.json                                     # http://127.0.0.1:8080
```

See [server/README.md](server/README.md) for configuration and accounts, and [server/PROTOCOL.md](server/PROTOCOL.md) for the WebSocket API.

`src/` and most of `public/` are the previous implementation and will be removed. `src/` depends on an unpublished library, so it doesn't build from a fresh clone, and `bun run check` and one file in `test/ui` fail without it.

## Tests

```sh
bun run check
bun test test/ui
bun test test/world            # needs WORLD_SERVER, DATABASE_URL, BROWSER_PATH
(cd db && cargo test)          # needs DATABASE_URL
(cd server && cargo test)      # also needs nats-server, dex, mailpit, openssl
```
