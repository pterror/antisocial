# The server

Puts the world in [`../db`](../db/README.md) on the network: people act, and those who have something open that it changes are told what changed. [`PROTOCOL.md`](PROTOCOL.md) is for writing a client.

## Running it

```sh
nix shell --inputs-from .. nixpkgs#postgresql nixpkgs#cargo nixpkgs#rustc nixpkgs#gcc nixpkgs#nats-server
export WORLD_PG_DATA=$PWD/.pg
../db/pg start; eval "$(../db/pg env)"
createdb world
cargo run -- migrate --database-url "postgres://postgres@localhost/world?host=$PGHOST"
psql -c 'create role world_login login replication in role world_server'
cargo run -- serve --database-url "postgres://world_login@localhost/world?host=$PGHOST" --dev-sign-in
```

`serve --help` lists every setting; each is also an environment variable. Limits without a default aren't limited. The database needs `wal_level = logical`, and `max_wal_senders` and `max_replication_slots` of at least one for each server process. The tables have to belong to a superuser, since that's how `db` tells its own functions from what others add.

`cargo test` needs the same `DATABASE_URL` and `nats-server`. Each test makes a database of its own.

## How it's built

| | |
| --- | --- |
| `live.rs` | one task for each connection: reads what the client says, writes what it's sent |
| `acts.rs` | does acts, several in one transaction where many go to one place |
| `wal.rs` | every committed transaction in order, by logical replication |
| `hub.rs` | who has what open; what each change means to them |
| `query.rs`, `catalog.rs` | the views there are, and which tables, acts and facts there are now; makes keys of numbers |
| `now.rs`, `bus.rs` | presence, typing, cursors; NATS between processes |
| `clock.rs` | what happens because time passes |
| `text.rs`, `files.rs` | merges text written together; keeps bytes by hash |
| `signin.rs`, `session.rs` | ways to sign in plug in here; sessions |

**A change goes out once it's in the log.** An act is only a call to `perform_as`. What it did is heard from Postgres's log like everything else, so what's changed by a trigger, by `run_later`, by another server or in `psql` reaches people the same way, and so do kinds and facts that didn't exist when the server started. The log says which things a row is about; what clients get is read from the tables, once for everyone who gets it, however many they are.

**What a change costs** goes by who it concerns. The hub keeps, for every thing and place that somebody has open, who that is, and looks up the ids in each row of the log. A row about something nobody has open costs a few lookups.

**Nobody gets what they may not see.** What's read about a change is as of some moment after it, and the rights may have changed by then. So before anything goes out, the hub reads the log up to that same moment. Views whose rights are touched are set aside, asked about (one question for all who have the same place open), and only then get what they missed. What has rules of its own is asked about for each viewer. A right that ends at a time is treated as a change at that time.

**Catching up needs nothing kept on the server.** A client says which rows it has and their versions, which are hashes of what the rows say, and gets the ones that differ. So it doesn't matter how long it was away, or which server it was at.

**An act is done once** because `perform_as` writes its request down in the same transaction. Acts to one place wait in one line and share a transaction, since the schema lets a place take one at a time; each can fail by itself.

**Code that others add** runs on database connections of its own, so an endless one holds up only others like it until `mind_makers` stops it.

**Several processes** can share a database if they're given the same NATS. Each follows the log by itself and tells the people it has; presence and what passes by goes between them only for places that both have somebody in. A process that dies is noticed by the lock it held, and what it said about who is where is cleared. Nothing about a world is outside of the struct `World`, so one process can have several databases, but nothing yet decides which one a thing is in.

