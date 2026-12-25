# The world as tables

What isn't obvious from the SQL. The SQL is in `migrations/`, the reads in `queries/` (each says what it takes), and `tests/` runs both on a real Postgres 18.

    db/pg start && eval "$(db/pg env)" && cd db && cargo test

`tests/together.rs` needs `wal_level = logical` and `max_prepared_transactions` above 0, which `pg` sets. To time it: `bench/generate.sql`, then `bench/run.sh` and `bench/writes.sh`.

## The shape

**A thing is a row in `thing`, and everything else is said about it in other tables.** A post is a thing with a row in `said`; give it a row in `poll` and it's a poll as well. A place is any thing with others placed in it. So a like, a rule or a price can be about anything, and there is one foreign key target. A like, a vote or a membership is a row and not a thing: it has no page of its own, no rules and no history.

**`id` is this database's number and `key` is the thing's name everywhere.** Clients make the key, so they can make things while disconnected and send them twice. It never changes, and what someone may not see is never pointed at by key or id. People are the exception: whoever said, did or was called to something one may see is named.

**Being somewhere is a row in `placed`.** `shares` says whether being there also opens the thing to whoever sees the place. A repost, a bookmark and a tag are placements that don't, and those of something the asker may not see are left out, except for whoever put them there. `pos` is when it arrived, by the clock of whoever decides for the place. It only goes up, and a transaction holds its place's lock until it ends, so nobody's read position can pass something that was still on its way. `made_at` and `dated` are what the author's side says, and order nothing.

**Who may do what is rows in `may`**: whoever *stands* so to something may, or may not, do an *act* to a thing, to what's inside it, or both. `can()` starts at the thing and goes up through the places that share it.

- The nearest place that says anything decides. Among one place's rules the heaviest (`weight`) decide, and among equals yes beats no. "Everyone may, but not the muted" is a no with more weight.
- What's said about one person by name comes before what's said about groups, at any height. A ban from a server reaches its channels.
- `refuses` comes first of all: what someone may not do to anything a person made, wherever it is. `shared` false lets them go on seeing it in places both are in. A block is between two people, so it says nothing about a place with members that the one who blocks happened to make, nor about its roles, labels and emoji (`kind.shared`). It isn't asked about in conversations of two, which nobody made: leave one or mute it.
- `allow` is the latest word: it takes the place of an earlier rule about the same act and the same people as far as its `reach` goes. "Nobody may notice me" is `allow` with `yes` false, and taking that back is `allow` with `yes` true.
- `through` says otherwise for one rule: true makes a rule about a group hold at any height, false makes one about a person give way to something nearer.
- Rules say `manage`, `enter` and `react`, and `implies` says what those include. `write` is not included in `manage`: running a place doesn't let you put words in someone's mouth.

`allowed()` is `can()` for many things at once. A test compares them on random worlds. Use it for lists, and in `from`, never in a select list, where Postgres may run it once per row.

**Kept answers.** Counts (`tally`), words, notices, scores and history are written by triggers in the transaction of the fact, so they're never behind it, except scores: those wait in `rank_due` for `rank_again()`. A count can have several rows, which readers add up, so that people liking the same post don't wait for each other.

What's in a place is kept by what it has as well: `has_in` has a row for each thing and each of link, image, poll and so on, so three photos among a million posts are found at once, and `amount_of` how many there are with exactly which. Both are for whoever sees everything there. `apart_in` has the few things that have rules of their own, or something in them that has, and `counted_in` asks about only those, so what somebody is told is a count of what they see. A thing that's only words has no row in any of them.

A deed is found from every place above where it was done (`deed_in`), written down as it's done, since a post can be gone by the time that somebody looks at what was removed from it.

A place's scores are kept by the rankings that whoever arranges it chose (`rank_by`), and by those that somebody asked for, until nobody has for a week (`rank_asked`, `ranks_unasked`). Those that are there when it begins are scored a portion at a time, the newest first.

**What's chosen, by whom.** Each is a row, and without one it's as in the last column.

| choice | whose | act | otherwise |
| --- | --- | --- | --- |
| how long old versions and removed things are kept | each place, for what's in it | `keep_for` | until erased |
| whether a block hides me in places we share | whoever blocks | `block`, `shared` | it does |
| whether running a place includes seeing its private parts | the place | `oversee` | its owner does, others who run it don't |
| whether my words stay when I go | me | `delete_me`, `words_stay` | they stay, with no name |
| who runs a group chat | its people | `start_group`, `run_by`, then `allow` and `no_rule` | everyone in it |

`remove_mine` erases what I wrote, in one place or everywhere, without my leaving. A post that others' replies hang from keeps its place, empty as below, and a place with others in it stays. With `delete_me` nobody is there under that name any more, and nobody can act as them, once it returns. Either does its first portion then, and `run_later` the rest. It goes before a place's `keep_for`: a place can't hold on to what its author erased.

Whoever runs a place can change its rules, so `oversee` with no keeps out only an owner who agrees to it. Changing it is in `deeds`.

**Removing** (`remove`). What's removed goes with what's only its author's in it. What somebody else said in it, in a thread about it or in answer to it stays, wherever it hangs. Then only the place is kept: no words, name or author, `until` is `-infinity`, so that no list has it but those that ask for it (`place` and `from`, and `replies`, which is a tree), and what's in it is under the same rules as before. It can be answered, and not put anywhere else, copied or said more with. `gone` has everything that was removed, by whom, and there until the last that hangs from it goes too (`goes_too`). So a thing is there, removed, or gone for good, and whether its place is kept is only a matter of what hangs from it. `keeps_place` has which ways of pointing at something count as hanging: an answer does, a quote doesn't, and that's a row. A picture or a poll's answers go with what they were said with, unless somebody commented on them.

A place, such as a channel, goes with everything in it, whoever wrote it: outside of it those words would be under no rules but their authors'. Likes, votes and reactions are about the thing, and stay or go with it. A thread that's elsewhere too is only no longer `under` a channel that goes.

**What an act may not be done with** (`allow_with`): votes against, one emoji, polls with ten answers. `may` says who may do an act, and `may_with` what it may not be done with, as a jsonpath on the act's arguments: `vote`, `$.value < 0`. Each place says it for all that's in it, for everyone or for some, and `yes` spares some of what the same place refuses. Unlike with `may`, nothing nearer loosens it, or an author could for their own post. It's looked at in `perform_as`, so it holds for whatever is asked by name, and not for what a maker's function calls directly.

**A part of a layout is known by its `key`**, so people can change a page that has no rows here since its site draws it (`my_part` with `place`, `layout` and `key`). Whoever draws it puts the changes over what it has.

**Filters** (`add_filter`) refuse, hold or tell of words in a place, at any depth and of any kind, edits and names included. A place without any above it does nothing for those elsewhere: `attended` has the places that have or had a filter, a rule or a time to keep things, and whoever acts looks up from where they are. The world is a place too, and a filter there is everyone's. **"When this happens, do that"** (`when_then`) waits for a row of any registered fact to come or go, and does any act, as the person whose rule it is and with their rights at that moment. It happens in `run_later`, so whoever set it off doesn't wait. **A profile** (`create_profile`, `appear_as`) is a thing whose members can appear as it, in one place or everywhere. It doesn't hide who wrote what: `author` is still the person. With `share_profile` somebody's own page becomes one too: those they ask can appear as it, say things there and change how it looks, and it stays theirs. Whoever leaves doesn't appear as it any more.

**What the apps do** is in `0017_what_apps_do.sql`, and `select name, fn from act` lists every act with its arguments. The less obvious parts:

- **Pictures.** `add_media` makes a thing of a file, and `set_picture` shows something with it (`avatar`, `banner`, `icon`, an event's `cover`). Whoever may see the thing may look at its pictures, wherever those are: ask `may_look`, not `can`, before giving out a file.
- **`detail`** holds whatever is said about something under a heading: pronouns, flair and its colors, a poll answer's emoji, a table's values. `set_detail_here` and `be_known_as` say it for one place.
- **What goes along with a thing.** `rows_of` gives a thing's kinds, and `facts_of` the facts registered with `travels`: labels, details, where it was forwarded from. Those it has as copied go with a `copy`, and any kind that isn't in it. `needs` is what one must be allowed for that, and `inside` says that a row means nothing without what it points at in the same copy.
- **Copying** (`copy`) is one act for a page and for a whole community. `pick` says what comes along, and an empty preset is a pick like any other. It's done in portions (`copying`, `copying_of`): find the things, make them, copy what they are, copy what's said about them, put them in their places, and only then put the whole where it goes. So a reference to something made later has a number to point at, and nobody sees half of it. Rights go by `thing.author`, who is the copier; `copied` says who wrote the words, until they change. `copied_as` decides what something that pointed at one thing points at in the copy, and `copying_lacks` has what stayed behind for want of it. About 1.5 ms a thing.
- **Threads** are channels that whoever writes in them joins. Closing one lasts until something is said in it. `is_closed` works that out, also after `idle`, so nothing has to run for it.
- **`hear`** says what reaches someone: from a place, a thing, a group (`call`), or by a person. The nearest one decides. `mute` of a person or place comes before all of them. Of a community it covers the channels, and the threads they're in; `hear(me, 'in')` stands for all of one's conversations and groups.
- **Ranks.** Nobody does anything to a role at or above their own highest one, or to a person or their rules if they stand as high, in the place or anything in it. A role stays in the place it was made in.
- **What a message has** (`words.has`: a link, pictures, a poll, anything of a maker's kind) is kept with its words, so a search can ask for it by index.
- **A hidden poll** (`open_poll` with `hidden`) says how it stands to those who voted, and to everyone once it's over. Until then its votes are counted in `tally_hidden`, which nothing that goes to everyone reads.
- **Pages in pages.** `inner_place` has which places are in which, at any depth (`within`, `queries/pages.sql`), and a search in places goes through all that's inside.
- **Letting somebody follow** a private page is `approve` with `friend` false. Without it, one also asks them to be friends.
- **`change` with `mentions`** says all whom it mentions from now on; without, they stay as they are.
- **`restrict`** holds back what someone puts in my things, for me to let stay, without telling them. `ignore` hides a request.
- **Announcements that others' channels take over** are `publish`, and `when_then` on `published` doing `forward`. **What an answer gives a newcomer** is `include(role, answer, 'chose')`.
- **Events** repeat by an RRULE of RFC 5545, which clients work out. The database only knows when the last is over.
- **Layouts** are rows, one a part. `set_layout` says a whole one at once and keeps the parts given with their id, so that people's own changes to those stay.

**Errors.** `AN400` bad arguments, `AN403` not allowed, `AN404` nothing there (or nothing you may know of), `AN307` decided elsewhere, `AN409` taken or changed since, `AN410` over.

## Adding a kind, a fact, a rule

`add_maker` gives a person a database role and a schema. They create tables there and register them:

| call | what the table gets |
| --- | --- |
| `add_kind` | permission, places, feeds, unread, search by its words, comments, likes, a card |
| `add_fact` | deleted with what it's about, shown on the card as what I said |
| `counts`, `tells`, `remembers` | counts, notices, history |
| `add_standing` | rules can say "whoever has cooked this may comment" |
| `holds_thing` | a column that holds a thing, or a list of them, is known to |
| `shared_kind` | a block doesn't hide it in a place with others in it |
| `add_act`, `add_ranking` | something people can do by name, an order places can keep. `gives_` says whether the number an act answers with is a thing |
| `add_read` | something people can ask by name, with `read_as` |
| `add_column`, `drop_column`, `add_index`, `add_check`, `drop_table` | changes after it's registered |

All of this can be done, and any table altered, while servers run and people have its rows open. What a table is stands in Postgres's own catalogs, which no log has, so every transaction that changes them or a registration leaves a row in `shaped`, which is in the log in its place among the rows around it. Columns can have any name: whatever puts queries together says `x.*` for a row and never `x`, which would be the column of that name.

The tables in `migrations/0006_social.sql` are registered by the same calls. `examples/kitchen.sql` and `examples/board.sql` are two that aren't ours, run by such roles in the tests while the world is up.

**A maker can't read or change other people's private rows, of their own kind either.** Registering a table hands it to the role `keeper`, so nobody can switch off what guards it. After that:

- On their own connection a maker has the rows about things they made, and reads what anyone may see.
- An act of theirs, run by someone, has the things in its arguments, what's inside those, and what it makes. Not everything that person may see. So whoever runs an act on a private thing shows that thing to its maker's code, and to nothing else.
- A read of theirs sees all that person may, and can write nothing down.
- What an act may do in that person's name is still the acts it listed, on anything they could do them to.
- Their code runs as them wherever it runs. A function of theirs is made `security definer` whether they say so or not.
- Dropping a column with something in it leaves it there, no longer required. Dropping a table with rows about others' things is refused.

**Limits are rows in `bound`**, for everyone or for one person: seconds, disk, tables, connections, rules, runs an hour, steps in a chain, seconds a portion. `delete from bound` and there are none. Out of room means a maker's tables take no new rows; people can still read and delete.

## What the server has to do

- Log in as a role in `world_server`, not as a superuser, and act only through `perform_as(person, act, args, request)`. A request sent twice is done once, also when both arrive at the same moment: the second waits for the first's answer.
- That role needs two things of its own, since neither comes with being in another: `create role world_login login replication in role world_server`. And its connections begin with `set role world_server`, so that whatever they make belongs to the server and not to one login.
- Read `holds_things` for which columns hold things, and `act.gives` for whether an act's number is one (null: its maker didn't say).
- Set `enable_seqscan` off on the connections that ask the queries. A connection keeps the plans it made, also those from when a table was nearly empty and reading all of it was quickest. `can`, `allowed` and `perform_as` see to that themselves.
- Follow the publication `world` for changes. Each transaction arrives whole and in order, tables added later included.
- Run `run_later()` when the earliest row in `later` is due, and again until it returns 0. Run `rank_again()` every so often, until it returns 0 too, and delete old rows from `done`.
- Run `forget_old()` until it returns true, every so often. It is what makes `keep_for` happen: until then, old rows are still there.
- **Each call of those in a transaction of its own.** One does a portion (0.05 s, a limit in `bound`) and goes a little over it, by the last thing it did. What it has locked is free again once it commits. Several connections may call them at once, and take different work.
- Run `mind_makers()` every second or so and `measure_makers()` every minute or so, each on a connection of its own. `measure_makers()` does a portion too, the makers not measured for longest first. Without the first, makers' code has no time limit; without the second, no disk limit.
- Ask makers' reads with `read_as` in a transaction of their own, and roll it back.
- Keep `connection` and `here` for the connections it holds, and clear its own at start. They're unlogged, so not in the publication: it announces presence itself. Cursors and typing go between connections and never reach a table.
- Store file bytes by hash.
- Merge text written together. Postgres has no merging text type, so `said_edit` keeps the edits as bytes, the server merges them with a library, and `take_edit` takes one as it is, whatever the text is long. `text_due` says whose words are behind. For those, `settle_text` writes down what they say by now, and may put one edit in place of many, if nobody was first (`AN409`: again). In a place with filters, `take_edit` wants the words at once. This is the one place where the schema departs from "a column whose type merges". An extension type could later replace it without other tables noticing.
- Plan the two searches for their values each time (`plan_cache_mode = force_custom_plan`, or an unnamed statement).

## How fast

Measured with `bench/`, on 10 million things (posts, messages, comments), 200,000 people, 2,000 servers with 20,000 channels, 20 million likes, 10 million follows: 17 GB. Ryzen 9 9900X, 60 GB of memory, NVMe, 8 GB of shared buffers, and other programs keeping the machine fully loaded (load 40 on 24 threads). One client, on the same machine, caches warm, 100 runs. The data is random, so real skew will differ. The plans are in `bench/plans/`.

The *busiest* person follows 2,040 and is in 100 servers with 1,000 channels. The *usual* one follows 50.

| read | busiest: median, 99% ms | usual: median, 99% ms |
| --- | --- | --- |
| feed, 50 | 22, 35 | 4.6, 5.0 |
| unread, one server's channels | 4.2, 5.5 (1,500 unread) | 42, 88 (11,000 unread) |
| unread, every channel, counting all | 66, 139 (20,000 unread) | 65, 120 (17,000 unread) |
| the same, stopping at 100 each | 56, 122 | 14, 23 |
| notices, 30 | 1.5, 2.4 | 1.3, 1.9 |
| a server's channels | 0.9, 4.6 | 0.9, 1.0 |
| search everywhere, rare word | 21, 25 | 20, 29 |
| search everywhere, common word | 16, 19 | 7, 8 |
| search in all my channels, two common words | 274, 428 | 28, 30 |

| read | median, 99% ms |
| --- | --- |
| a channel of 260,000 messages, newest 50 | 1.6, 2.6 |
| the same, 50 from its middle | 1.6, 3.0 |
| those 50 rows with no checks and no cards | 0.04, 0.8 |
| a forum by score, 50 | 6.3, 9.0 |
| 20 best of 7,796 replies | 28, 59 |
| may I: one message | 0.18, 1.9 |
| may I: 1,000 messages, together | 13, 17 |
| may I: 1,000 messages, one by one | 120, 177 |

A feed costs about 5 µs for each place followed, plus the page. Unread costs about 2 to 4 µs for each unread message. A permission check costs about 0.1 ms alone and 0.01 ms in a list.

| act | 16 at once, a second | the same, not waiting for the disk |
| --- | --- | --- |
| say something on one's own page | 1,480 | 8,080 |
| say something, all in one channel | 190 | 470 |
| the same, 20 to a transaction | 640 | 1,540 |
| like or unlike, all the same thing | 2,300 | 11,570 |

One post is about 0.7 ms of work, and the rest is the disk. **One place takes one transaction at a time**, so posting into a single channel is as fast as the disk confirms: put several posts in one transaction when a channel is that busy.

These were measured before migrations 0012 to 0014. Measured since on the same data, taking turns between the old and the new permission functions, with the new `card` in both: no median moved by more than about 5%, with two exceptions. `unread` in every channel swings by more than that from run to run, and a forum by score went from 3.83 to 4.53 ms. The list of who is in a place of 21,000 went from 152 to 164 ms. After migration 0015, on 2 million things, the medians of feeds, unread and search are 4 to 16% higher than before it (six rounds, taking turns), which is less than they swing by. They read as many pages as before.

**You pay for what's above you.** A post, a like or an edit looks up for filters, rules and times to keep things from where it is, about 7 µs a look, however many there are in the world. Processor time for one act in a place without any, before and after migration 0015 (`bench/elsewhere.sql`, 2 million things, median µs):

| filters and rules elsewhere | post, before | after | like, before | after | edit, before | after |
| --- | --- | --- | --- | --- | --- | --- |
| none | 759 | 794 | 661 | 693 | 647 | 707 |
| in one place | 1,173 | 720 | 758 | 602 | 837 | 685 |
| in 100,000 places | 11,891 | 491 | 12,647 | 444 | 4,677 | 542 |

The machine was busy with other programs, so the same thing measured twice differs by up to a third: read a column for whether it goes up. In a channel with filters and rules of its own, a post takes 0.7 to 1 ms more, with one of each or with 100. With 1,000 of each it takes 4 ms more.

**What takes long is done in portions** of about 0.05 s, so nobody waits for it. `bench/meanwhile.sh`: eight others post beside, like and answer the same person's posts while it runs, not waiting for the disk.

| while this runs | before: took, longest anyone waited | after: took, longest portion, longest anyone waited |
| --- | --- | --- |
| `remove_mine`, 200,000 posts | 89 s, 80 s | 397 s, 0.24 s, 0.19 s |
| `delete_me` with the words, 200,000 posts | 64 s, 56 s | 142 s, 0.24 s, 0.24 s |
| `forget_old`, 3.3 million rows of history, 180,000 due in one server | 812 s, 0.5 s | 49 s, 0.15 s, 0.11 s |
| `forget_old` with nothing due | all of it again | 4 ms |
| 10,000 people's rules about one post | 141 s in one transaction | 11.5 s, 0.07 s |

Others' median stayed where it was, 0.5 to 1.2 ms. A removal takes longer from start to end than it did, and the person doesn't wait for it.

**`card` has to keep to few joins.** With more tables in a query than `join_collapse_limit` (8), Postgres stops looking for the order that starts with the few rows wanted. Two more joins in `card` took a search from 0.3 to 12 seconds.

Added kinds don't slow what's there: with 300 more kinds and 300 more facts, a permission check costs the same, and a card 0.10 ms instead of 0.06.


## Many machines

Nothing here is distributed yet. This says what the shape allows. The tests cover two parts: a place someone else decides for (one database), and an exchange between two databases on one Postgres server. Copying rows between machines, and moving a place, are not written.

**A place lives with what's in it.** Its placements, rules, members, roles, replies, counts, words and positions are on one machine: the one that decides for it. What's private to a person (settings, mutes, notices, who they follow) is on theirs. Another machine that needs to point at a thing has a row in `thing` with the same `key` and nothing else, so foreign keys stay local and need no answer from elsewhere. What a person costs is their own rows and their part of the places they're in.

| stays on one machine | where |
| --- | --- |
| order of arrival, unread positions | the place |
| one vote, one like, so many answers per person | the thing it's about |
| whether someone may, if they're a member or have a role there | the place |
| one holder of a thing; an amount not below its floor | the holder's book |
| a name taken once | what it's a name within |
| an offer taken only so many times | the offer |

| crosses | how |
| --- | --- |
| buying from someone kept elsewhere | Each side runs `pass()` against a stand-in for the other machine, and both commit by `PREPARE TRANSACTION`. If the coordinator dies between, both sides' rows stay locked until it's back. |
| a feed | Ask each machine for its newest from the places followed there, and merge by `pos`. Or have places push to followers' machines. Both read the same rows; which is cheaper depends on how many follow. |
| friendship | Two rows, one per person, so each machine needs a copy of the other's. |
| a block | `refuses` is on the machine of who blocks, and needed wherever their things are. It arrives late there. |
| handles for the whole world | One namespace is one place. Divide it by name, or have a namespace per site, which `handle.within` allows. |
| search everywhere | Every machine, or an index kept apart. |

One place can't be divided: its order is one machine's, at the rates above. A conversation of millions writing at once has to be several places shown as one.

**A kind added on one machine isn't known on others.** Its things still travel as things with a name, text and a place. The table has to be created there to hold more, and nothing sends it yet.

## Sealed, and decided by someone else

Neither is ruled out, and each is chosen per thing.

**Sealed.** `sealed` holds ciphertext for a part of a thing, and `epoch_key` the place's key wrapped to each reader. Placement, order, unread, replies, likes, rules and files work as for anything. Search, mentions, rankings by content and name previews can't, since the server can't read it: those move to the reader's device. The server still sees who wrote where, when and how much. Deleting an epoch's keys erases what it sealed only if no reader kept a copy. The cryptography isn't here: the tests store bytes.

**Decided by another.** A row in `decided` names who decides for a thing and what's inside. This server then refuses acts there with `AN307`, takes the decider's `pos` as given, and keeps `proposal` for acts on their way. How a decider's word is checked is code for each `how`, and none is written. What the schema can't give is several deciders with no agreement between them: one vote each, one holder and a balance above nothing need somebody to say which came first. Merging without that works for sets and text, which is what `said_edit` and the keyed rows are for.

## The 28 mistakes

From the survey. *Gone* means the schema can't have it. *Server* or *app* means the tables allow the right thing and the work is still to do there.

| | | |
| --- | --- | --- |
| 1 | everything is the same heavy unit | Gone. A like is a row of about 100 bytes with its index. Address, permission and history each come separately. |
| 2 | where it was born decides everything | Gone. In, reply to, quoted and shown on are separate rows. A thing can be in many places and move. |
| 3 | read, write or admin on a whole thing | Gone per act and per thing. Not per field: a part readable by fewer people is a thing of its own, placed inside. `may.sql` answers what I may do, but not why not. |
| 4 | exists means this device holds it | Gone on the server. The app's local copy has to say when it's partial. |
| 5 | "something changed" | Server. The publication says which rows changed; matching them to open views is to be written. |
| 6 | a list of what kinds there are | Gone. |
| 7 | taking away is hiding | Gone. `take_out`, `remove` and `forget` are three acts. |
| 8 | one change to one thing at a time | Gone within a machine. Between machines, for exchanges only. |
| 9 | the author's clock | Gone. Deadlines use the database's clock. |
| 10 | counting by scanning | Gone for counts, words, notices and rankings. A kind of kept answer that isn't one of those is a trigger its maker writes. |
| 11 | relations belong to one side and say nothing | Gone. A relation is a table with its own columns and rules. |
| 12 | a person with fixed pockets | Gone. `setting` is a row per person, thing and key. |
| 13 | one opinion per name | Gone. Each fact's primary key says what may coexist. |
| 14 | a file belongs to one property | Gone. `media` is a thing; several can share a `file`. |
| 15 | one fixed kind of now | Partly. Presence ends with the connection. The pace of cursors is the server's. |
| 16 | limits on reading only | Gone. `until` and `ends` are checked by reads and acts, `later` does things at a time. Nobody is told at the moment something ends unless the server watches for it. |
| 17 | automation needs an account with full keys | Gone. `includes` and rules replace the plainest bots, `later` replaces timers, and a maker's act is held to its list. "When this happens, do that" is a row. |
| 18 | blocking goes by a list of places | Gone. |
| 19 | the core's log as history | Gone. `deed` is what people did, `history` what rows were. |
| 20 | text in two forms | Gone for reading: always `said.body`. Writing together adds `said_edit`. |
| 21 | fixed numbers | Gone. Limits are arguments or rows. One is left: 4,096 locks shared by all places, which costs waiting and never refuses. |
| 22 | where things run | Server and app. |
| 23 | addresses are keys, names loose text | Gone. `handle` is unique within something, old names still lead there, and a mention points at the thing. |
| 24 | a conversation belongs to its starter | Gone. `between_us` is one row for the same people. A group chat belongs to nobody, and its people run it. |
| 25 | joining goes through the node | Gone. `invited`, `asked`, `invite`, `member`. |
| 26 | inner states show through | Gone here: six codes. |
| 27 | layouts saved whole | Gone. A part is a row, and mine are changes over it. |
| 28 | game rules in the core | Gone. See `examples/board.sql`. |

## The gaps AG-1 to AG-22

| | | |
| --- | --- | --- |
| 1 | closed kinds | Closed. Drawing a new kind is the app's; the server gives its rows as JSON (`rows_of`). |
| 2 | rights per prop | Closed by acts: `style`, `roles`, `arrange`, `edit` are separate, and a maker adds more. |
| 3 | overwrites, hierarchy | Closed. A channel's rules come before its server's, `weight` orders everyone, roles and exceptions within one, `implies` has what depends on what, and role ranks limit who manages whom. "Synced with the category" is having no rules of its own. Not checked against Discord's behavior case by case. |
| 4 | moving | Closed. |
| 5 | deletion, erasure | Closed for this database, backups aside. `forget` leaves the fact that something was removed. Someone who goes chooses whether their words stay. Other machines can be asked, not made to. |
| 6 | nothing acts on its own | Closed: `later` for things at a time, `when_then` for things that follow from others. Bots are people with an account a program uses. |
| 7 | calls, video | Not here, and doesn't belong in tables. A call is a place people are `here` in, with rules. Sound and pictures need a media server. |
| 8 | visibility per field | Open as columns, closed as things: put the field in a thing of its own with its own rules. |
| 9 | counts, views | Closed. `viewed` is a row per person and thing, which is a lot of rows for popular things. |
| 10 | entitlements | Closed where the option is an act: a rule can say "whoever holds this". An option that's a number (upload size) is read by the server from what they hold, and no table says so yet. |
| 11 | others' code | Closed for data and rules. Their interface needs a sandbox in the app. |
| 12 | feed sources | Closed. A list, a tag and a person's page are places. A source that's a computation is a function its maker writes. |
| 13 | unique names | Closed, per namespace. |
| 14 | bans across scopes | Closed: a rule about one person reaches everything inside, and `refuses` reaches all of someone's things. Servers can share a ban list by refusing its members with some weight, but unlike a ban by name, a channel's own rules come before that. |
| 15 | anonymity | Partly. A post with no author, or by a second person of the same account, tells readers nothing. Whoever runs the server can tell. |
| 16 | metadata | Open. The server sees who, where, when and how much. A relational server can't avoid it for places it decides; places decided elsewhere can. |
| 17 | rules over content | Closed for words: a place's filters are rows. Pictures would need something that looks at them. |
| 18 | notifications | Closed up to delivery. Push is the server's. |
| 19 | taking back a public reader | Closed for people who are signed in, with `drop_follower` and `refuses`. Signed out, or as somebody else, they see what's public. |
| 20 | a person per site | Closed: `known_as`, and an account can have many people. Several people can present one `profile`. |
| 21 | symmetric relations | Closed. Friends is two `approved` rows. |
| 22 | including someone else's thing | Closed. Place it with `shares` if its author lets you, and without it otherwise: then only who may see the original sees it. |

## What doesn't fit, or worries me

**Trust and safety**

- The makers' sandbox has tests for the ways out I thought of, and no review by anyone else. Three are left. Memory isn't limited: their code can set `work_mem` high. What their code writes through the acts (posts, notices) isn't counted as their disk. And code that is shown a private thing can leak it slowly, by how long it takes or by errors.
- Limits hold as often as the server checks them. A maker can go past one for as long as that takes.
- Blocking and private accounts hold on every read in `queries/`. A new query has to call `can`, `allowed`, `shown` or `contents` itself: the server's role isn't held back by row security.
- `forget`, `remove_mine` and `delete_me` erase rows here. Someone's bare number can stay where they reposted or changed others' things, with nothing to say whose it was.
- A filter's `pattern` can be slow on purpose. Only the server's own `statement_timeout` limits that.
- Backups and the write-ahead log keep them until they're rotated.

**Growth**

- Every fact table has foreign keys to `thing`, so deleting a thing looks in every table there is, and adding a table takes a short lock on `thing`. That is the one cost I know of that still grows with the world and not with what is touched: about 25 to 40 µs a table for each thing deleted, 24 ms with 600 tables added. Only whoever deletes pays. Keeping a list of which tables have something about which thing would end it, but then triggers would have to promise what foreign keys do now.
- Registering a fact or a standing writes `stands`, `marks_of` and `marks` again, which takes longer the more there are, and every connection reads them again once.
- 4,096 locks are shared by all places, so two busy places can share one and wait for each other. More of them would let a big import fill the lock table.
- The person in the largest measured case has 1,000 channels with 20,000 unread, and counting them takes 66 ms. Do it once when they connect, and then add what the publication brings.
- `history` keeps every edit and removal unless a place says otherwise, and `notice` never shrinks. `said_edit` isn't shortened by `keep_for`, since the merging library needs it whole.
- Erasing 200,000 posts takes minutes, a portion at a time. Until it's through, the last of them can still be read, though the person is gone. A person's removal goes on in one connection at a time.
- Words are matched as written, without stems, and languages that don't put spaces between words need another Postgres parser.

**Things people do that the rules don't have a good answer for yet**

- Restricting someone (their comments are seen by them alone until I agree) is two rules about them, `add` no and `suggest` yes. There's no single act for it.
- Muting words is not here. It's a setting the app applies.
- A person's money and things go with them. `delete_me` doesn't ask who should have them.

