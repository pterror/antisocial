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

The login needs `replication` of its own, and every connection does `set role world_server` by itself.

`serve --help` lists every setting; each is also an environment variable. Limits without a default aren't limited. A server opens up to about 95 connections, 64 of them for acts, and Postgres' own `max_connections` is 100: raise it for more than one server, or lower `--act-connections`. The database needs `wal_level = logical`, and `max_wal_senders` and `max_replication_slots` of at least one for each server process. The tables have to belong to a superuser, since that's how `db` tells its own functions from what others add.

### Accounts

Anyone may read what the rules let anyone see; `--signed-out false` ends that. To act, somebody needs an account, and at first those are by invite only:

- `serve` prints a link that makes whoever opens it the owner, as long as there is none. `setup-link` prints a new one, and the one before stops working.
- `invite --uses 5 --days 7` prints a link for others.
- The owner and the admins they name change the rest on the settings page, for the next request on: who may sign up and invite, the mail server, the providers people sign in with, the apps that sign in with this server. What's set here (`SIGNUPS`, `INVITES`, `SMTP`…, `OIDC_PROVIDERS`, `OIDC_CLIENTS`) is shown there and can't be changed there.

Set `ORIGIN` to the address people use, `https://` anywhere but on this machine: passkeys and device keys work only for the address they were made at, and what other apps know people by goes with it. Behind a proxy set `TRUST_PROXY=true`, or everyone shares one limit on tries. `ACCOUNTS_PEPPER` keeps what recovery codes are checked with out of the database; without it, the database has one of its own. Changing it makes the codes useless and everybody a stranger to other apps. `CA_CERTS` adds authorities for mail servers and providers. A password for the mail server or a provider's secret that's set on the settings page is in the database as it is, since the server has to send it.

`OIDC_PROVIDERS` is `[{"id", "name"?, "issuer", "clientId", "clientSecret"?, "scopes"?}]`, `OIDC_CLIENTS` is `[{"id", "name"?, "redirectUris", "secret"?}]`.

How long everything lasts, and what says so, is in `accounts/lifetimes.rs`.

`cargo test` needs the same `DATABASE_URL`, and `nats-server`, `dex`, `mailpit` and `openssl` (nixpkgs `nats-server`, `dex-oidc`, `mailpit`, `openssl`), which the tests run by themselves on free local ports. Each test makes a database of its own. Many at once are slow on a slow disk; `fsync = off` helps in a Postgres that has nothing else in it.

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
| `preview.rs`, `pages.rs` | what links lead to, fetched without reaching into this network; the pages people see |
| `accounts/` | who may have an account, invites, who runs the server, programs, limits; the routes under `/account/api` |
| `signin.rs`, `signin/` | ways to sign in plug in here |
| `session.rs` | what tells who asks |

**A change goes out once it's in the log.** An act is only a call to `perform_as`. What it did is heard from Postgres's log like everything else, so what's changed by a trigger, by `run_later`, by another server or in `psql` reaches people the same way, and so do kinds and facts that didn't exist when the server started. The log says which things a row is about; what clients get is read from the tables, once for everyone who gets it, however many they are.

**What a change costs** goes by who it concerns. The hub keeps, for every thing and place that somebody has open, who that is, and looks up the ids in each row of the log. A row about something nobody has open costs a few lookups.

**Nobody gets what they may not see.** What's read about a change is as of some moment after it, and the rights may have changed by then. So before anything goes out, the hub reads the log up to that same moment. Views whose rights are touched are set aside, asked about (one question for all who have the same place open), and only then get what they missed. What has rules of its own is asked about for each viewer. A right that ends at a time is treated as a change at that time.

**Catching up needs nothing kept on the server.** A client says which rows it has and their versions, which are hashes of what the rows say, and gets the ones that differ. So it doesn't matter how long it was away, or which server it was at.

**An act is done once** because `perform_as` writes its request down in the same transaction. Acts to one place wait in one line and share a transaction, since the schema lets a place take one at a time; each can fail by itself.

**Code that others add** runs on database connections of its own, so an endless one holds up only others like it until `mind_makers` stops it.

**A way to sign in is a module** in `signin/`, with its own migration, settings and routes, and a line in each of three lists in `signin.rs`: `mod`, `Options` if it has settings, and `parts()`. It implements `Part`, finds out whose a proof is, and calls `accounts::enter`. A way is a row in `server.way`, which the module's own table points at. Nothing else knows which there are: `GET /sign-in`, what `me` lists, the settings page and what's cleared away come from the modules. Being a provider for other apps is one of them too. To take one away, delete its lines and its file; its tables can stay.

**Signing out is deleting a row.** Sessions, app codes and app tokens all hang on one row for each account that's signed in, `server.signed_in`, and go with it. A connection goes when the hub reads in the log that its session did, whichever server it's at.

**Several processes** can share a database if they're given the same NATS. Each follows the log by itself and tells the people it has; presence and what passes by goes between them only for places that both have somebody in. A process that dies is noticed by the lock it held, and what it said about who is where is cleared. Nothing about a world is outside of the struct `World`, so one process can have several databases, but nothing yet decides which one a thing is in.

## Measurements

With `examples/load.rs`, on a Ryzen 9 9900X (12 cores, 24 threads), 60 GB of memory, NVMe with btrfs, Linux 7.3.5, PostgreSQL 18.7 with its default settings, migrations to 0016. The people, Postgres and the server were all on that one machine, which was busy with other programs (load average 14 to 34), and there was no network in between. One run each. Confirming a write takes this disk 4 to 7 ms, which is most of an act's time.

These were with 16 `--act-connections`, which was the default until then; what that did is below. Everyone is in a room of 50, and has four things open: the room, who is there, what's new, and their places. Milliseconds from sending an act until another has what it did:

| connected | acts a second | messages out a second | median | 90 % | 99 % | processor, of one core |
| --- | --- | --- | --- | --- | --- | --- |
| 1,000 | 100 | 5,200 | 5.1 | 5.8 | 8.6 | 10 % |
| 1,000 | 1,000 | 51,900 | 7.8 | 14 | 160 | 67 % |
| 1,000 | 2,000 | 103,400 | 33 | 56 | 83 | 88 % |
| 20,000 | 100 | 5,200 | 5.3 | 7.9 | 130 | 11 % |
| 20,000 | 1,000 | 51,900 | 7.8 | 11 | 19 | 75 % |
| 20,000 | 2,000 | 99,700 | 12 | 243 | 456 | 121 % |
| 60,000 | 100 | 5,200 | 4.6 | 5.4 | 9.7 | 13 % |
| 60,000 | 1,000 | 52,000 | 6.7 | 473 | 1,015 | 71 % |

The server adds about 1 ms to the act itself at the median, and up to 4 ms at 2,000 a second. The slow ones were slow in Postgres: whoever acted waited just as long.

**Why some were slow.** They waited for the disk. An act holds its connection until the disk has confirmed it, about 3.6 ms here for one small write and up to 240 ms at worst. All that wait at the same moment are confirmed by one write, but only as many can wait as there are connections, so 16 of them do at most about 2,000 acts a second and stand in line after each hiccup. While it was slow, all 16 were in Postgres' `WALWrite` or `WalSync`, and next to none waited for a lock. The same machine, on another day and busier (load average 25 to 50), migrations to 0018, one run each, 20,000 connected, milliseconds until an act is done for who did it:

| connections for acts | waits for the disk | 1,000 a second: median, 90 %, 99 % | 2,000 a second: median, 90 %, 99 % |
| --- | --- | --- | --- |
| 16 | yes | 8.6, 38, 249 | 291, 561, 777 |
| 32 | yes | 13, 26, 47 | 214, 432, 547 |
| 64 | yes | 8.9, 20, 65 | 17, 47, 87 |
| 16 | no (`synchronous_commit` off) | 3.7, 8.8, 25 | 6.9, 15, 30 |

So 64 is the default now. With it and 60,000 connected, 1,000 acts a second reach another in 24, 45 and 378 ms; the disk's worst moment in that run took 238 ms. What's left of the slow ones is the disk itself: one that confirms faster, or that has a battery and confirms from memory, takes them away. To repeat it: `examples/load.rs --people 20000 --rates 100,1000,2000` against `serve --act-connections …`, on a database of its own.

| connected | memory each, nothing open | with the four open | everyone opening them at once |
| --- | --- | --- | --- |
| 1,000 | 70 KB | 150 KB | 1.4 s |
| 20,000 | 32 KB | 73 KB | 38 s |
| 60,000 | 30 KB | 71 KB, 4.3 GB in all | 92 s |

60,000 is the most that was tried, not the most it holds. Opening is as fast as Postgres reads: about 2,000 to 2,900 views a second.

- One thing said to 10,000 people who have the same room open: the median has it after 19 ms, the last after 27.
- That room closed to all 10,000: the last is told after 131 ms.
- As many acts as it can, 200 people without a pause: 1,300 to 2,300 a second in different runs. That was with 16 `--act-connections`; in an earlier run 48 made it 2,300 instead of 1,450.

## What it doesn't do

- Limit how fast one person acts, beyond how many acts may wait.
- Delete the bytes of files that nothing points at any more.
- Say which database something is in. `AN307` is in the schema and nothing here uses it.
- Start for the first time while a transaction of somebody's is still open: Postgres only gives out its log once those that were there have ended. It gives up after 30 s. After that, a server goes on from where the last one was in the log, however it ended, and starts at once. For that Postgres has to keep the log until then, so it's only done where `max_slot_wal_keep_size` or `idle_replication_slot_timeout` puts an end to that, or `--keep-slot true` says so. A server that never comes back then leaves a slot, which another deletes after an hour; if there is none, `select pg_drop_replication_slot(slot_name) from pg_replication_slots` does.
