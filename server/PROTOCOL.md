# The protocol

What someone writing a client needs. `tests/common/model.rs` is a client's copy as code (150 lines), and `tests/converge.rs` checks that following these rules leaves every client with exactly what is so.

A client opens **views**, gets what's in them, and is then sent what changes in them. It does things by **acts**. Everything goes over one WebSocket for each person someone is at that moment, as JSON text messages. Beside it are a few plain requests, for signing in and for files.

Things are named by their **key**, a UUID, which never changes. Times are RFC 3339, except positions (`pos`) and `since`, `now`, which are microseconds since 1970.

## Signing in

| request | |
| --- | --- |
| `GET /sign-in` | `{"ways": [...]}`, the names of the ways there are, each with its routes under `/sign-in/<name>` |
| `POST /sign-out?everywhere=true` | ends this session, or all of the account's |
| `GET /me` | `null`, or `{"account", "people": [{"person", "name", "picture"}]}`: an account can be several people |
| `POST /people` `{"name", "handle"?, "key"}` | makes a person of the account. The client makes the key (UUIDv7), so asking twice makes one |

Every way ends in a session: a cookie (`HttpOnly`), or with `?token=true` a `token` to send as `Authorization: Bearer`. In debug builds started with `--dev-sign-in`, `POST /sign-in/dev` `{"account"?}` makes or takes any account.

What's refused in a plain request is `{"refused": {"code", "why"}}`.

## Connecting

`GET /live?as=<person>` as a WebSocket. `as` can be left out if the account is only one person. Someone who is two people at once has two connections. Without a session it's refused, unless the server was started with `--signed-out`; then there's a connection that can only look.

First comes

```json
{"hello": {"connection": "…", "person": "…", "now": 1798156498195132, "keep": 200, "max_rows": 1000, "max_message": 1048576,
  "max_views": null, "max_now": 4096, "max_file": null, "request_days": 90, "now_every": 33, "ping_every": 15000}}
```

These are this server's limits (`null` is none; the last two are milliseconds). Don't write any of them into the client.

`{"ping": anything}` is answered `{"pong": the same, "now": …}`, for finding out that a connection is dead sooner than the system does. WebSocket pings are answered by browsers by themselves; a client that answers none for twice `ping_every` is let go.

Something that can't be understood at all is answered `{"wrong": "why"}` and changes nothing. That's a bug in the client.

When the connection ends, connect again, waiting longer each time, by a random part of it. Code 1012 says that the server is stopping: connect again at once. Code 1008 says that the session is over or that the client didn't keep up: ask `/me`, and connect again if someone is still signed in.

## Acts

```json
{"act": "say", "args": {"place": "<key>", "text": "hello", "key": "<new UUIDv7>"}, "request": "<new UUID>"}
```

is answered, once it's safely written down, with one of

```json
{"done": "<request>", "thing": "<key>", "answer": …}
{"refused": "<request>", "code": "AN403", "why": "words for people"}
```

`thing` is there if the act made or found one; `answer` is what else it returned, if anything. After `done`, once everything that the act changed has been sent to this connection, comes `{"shown": "<request>"}`. **Until `shown`, keep showing what the act is expected to do on top of what the views say. Then drop it: the views have it.**

Acts and their arguments are rows in the table `act`, and more can be added while the server runs. The ones there are now are listed at the end.

### Offline, and sending again

- Give every act its `request` when the person does it, and write the act down before sending it. Take it off the queue at `done` or `refused`, unless it's `AN503`.
- After connecting again, send everything that's still in the queue, in order, with the same requests. What was done already is answered as it was the first time, and isn't done again; what was refused is tried again. This holds for `request_days`; the client shouldn't send anything older without asking the person.
- Acts of one connection are begun in the order they're sent, and one that may be about something waits for the one before. So a queue can make a channel, say something in it and reply to that, all under keys the client made itself (`key`). There's no need to wait for answers between them.
- If one is refused, those after it are still tried. One that was about something that never came to be is refused with `AN404`.

| code | | what to do |
| --- | --- | --- |
| `AN400` | the arguments make no sense | a bug, or show `why` |
| `AN403` | not allowed | show `why`, undo it |
| `AN404` | nothing there, or nothing this person may know of | the same |
| `AN409` | taken, or changed since | the same |
| `AN410` | over, used up | the same |
| `AN307` | another server decides this | not in use yet |
| `AN503` | it didn't work this time | keep it, try again later |

## Views

```json
{"open": 7, "view": "place", "args": {"place": "<key>", "count": 50}, "have": {"<row id>": "<version>"}}
{"close": 7}
```

The client picks the number. Opening a number that's in use puts the new one in its place. The answer:

```json
{"view": 7, "whole": true, "tail": true, "rows": [["<row id>", "<version>", {…}], …], "gone": ["<row id>"], "order": ["<row id>", …], "people": […]}
{"view": 7, "refused": {"code": "AN404", "why": "there is nothing here"}}
```

To take an answer:

1. `refused`: forget everything of the view, including what's kept on disk. It's closed. This also comes later, when someone loses the right to it.
2. `whole`: forget its rows and their versions first. Otherwise this is a difference from what the client has.
3. Put in `rows`, each with its version. Take out `gone`.
4. `order` is the order of all its rows, sent when it isn't the one the client has. Without it, the order is that of `rows` if `whole`, or as before.

A view may be answered again at any time, whole or as a difference. That happens when it's shorter to work out the view again than to say what changed, or when what they may see changed.

**Catching up.** Keep rows with their versions. When opening a view again after being away, send as `have` the ids and versions of the rows that are kept. Only what's different comes back. A version is only that of the row as an answer gave it: **once a message changes a row, drop its version**, and leave that row out of `have` next time; it's then sent again if it's still there. (Rows left out of `have` have to be dropped by the client when it opens the view, since nothing will say that they're gone.) `have` can hold rows of other pages of the same place; those not in the answer come back as `gone`, which here means *not in this answer*, so give only those of the page that's asked for.

**Messages sent before the view's first answer** are about a time before it. Ignore them for that view.

### What's in a place

Rows of `place`, `from`, `arranged`, `holds` and `feed`:

```json
{"thing": "<key>", "pos": 1798156498195132, "rank": null, "actor": "<who put it there>", "shares": true, "quiet": false,
 "item": {
   "author": "<key>", "made_at": "…", "dated": "…",
   "is": {"said": {"body": "hello"}, "named": {"name": "…"}, "media": {"width": 20, "type": "image/png", "size": 300, "arrived": 300}, "kitchen.recipe": {…}},
   "counts": {"liked": 3, "reaction +": 1, "refers reply": 2},
   "mine": [{"what": "liked", "at": "…"}],
   "refers": [{"how": "reply", "to": "<key>"}, {"how": "mention", "to": "<key>"}],
   "parts": [{"thing": "<key>", "pos": …, "rank": null, "item": {…}}],
   "sealed": {"<part>": {"epoch": …, "format": …, "cipher": "<base64>"}}}}
```

- `is` has a row for each kind the thing is, by the kind's name, and a list of rows for each fact that goes along with things (`labeled`, `detail`, `pictured`, `field`, `label_limit`, `forwarded`, `published`, and any that somebody registers with `travels`). `said.edited_at` is there once it was edited. A kind this client doesn't know is still a thing with a name, words, an author and counts; show it as that.
- What's empty isn't there: no `counts` means none.
- What it points at (in `refers`, or an event's `place_in`) and they may not see is left out, or `null`. People are always named. Live, the item comes without it for everyone, and whoever may see it is told right after with `{"thing": key, "refers", "is"}`.
- What's only pointed at from a place (`"shares": false`) and they may not see isn't in the place's rows, unless they put it there themselves.
- `mine` also has `{"what": "kept", "place"}` for each place from which they point at it: their own page (a repost), a list of theirs.
- Without `item`, they may know that something is there and not what it is. `shares: false` says it's only pointed to, as in a repost: it's shown by its own rules.
- `parts` are what was said along with it (pictures, a quoted card), up to a number; `item` in them has no `parts` of its own.
- `held` and `until` are there when something waits to be let in or is there only for a while.
- In a feed, a row also has `place`, and its id is `<place>/<thing>`.
- Newest first is by `pos` and then thing. Arranged ones go by `rank`, compared as bytes, then `pos`.

`people` says who those in the rows are: `[{"person", "name", "picture", "place"?, "profile"?}]`. With `place`, it's what they're called there; look for that first. `profile` is set when they appear as one. Keep them for all views together, and replace one when it comes again.

### What changes

These say what happened to a thing or a place, not in which view. **Apply each to every open view it fits.** Each comes once for a connection.

| message | |
| --- | --- |
| `{"in": place, "thing", "pos", …, "item", "people"?}` | It's now in this place, with this row; it may have been before. Put it in every view of the place: in `place` and `from` if `tail` is true or it's there already, in `arranged` if it has a `rank`, in `holds` if it's a place, and in a `feed` whose `places` has this one |
| `{"out": place, "thing"}` | not there any more, or not for them |
| `{"gone": thing}` | nowhere any more. Take out every row of it |
| `{"thing": key, …}` | It's different. Wherever it's shown, also as a part of another: `is` has only the kinds that changed (`null`: it isn't one any more); `counts`, `refers`, `parts`, `sealed`, `author` replace what's there. Of these, `parts` is only for where it's a row itself |
| `{"mine": thing, "marks": […]}` | what they have said about it themselves; replaces `mine` |
| `{"people": […]}` | they're called something else now |
| `{"new": place, "thing", "pos", "actor", "quiet", "refers"?}` | for `unread`: there's something new |

`tail: true` says that the view is at the end of the place and gets what's new; a page from further back gets only changes to what it has.

A view only follows the newest `keep` rows of a place. What a client keeps beyond that it asks for again when it's shown.

### The views there are

`count` is up to `max_rows`, 50 if not given. Arguments marked `?` can be left out.

| view | arguments | |
| --- | --- | --- |
| `place` | `place, before?, count?` | newest first: a channel, a thread, someone's page, a list. `before` is a `pos` |
| `from` | `place, from, count?` | from a `pos` on, oldest first: from the first unread, a link, a date |
| `arranged` | `place, after?, count?` | by rank: pinned things, a page's blocks |
| `holds` | `place` | the places in a place: a community's channels |
| `feed` | `before?, before_thing?, count?` | what's new in everything they follow. The answer has `places`: whose arrivals belong in it |
| `unread` | `places, stop?` | rows `{place, n, mentions, first, last}`. After the answer the client counts itself: `new` adds one if its `pos` is after `last`, isn't `quiet` and isn't by them, and `refers` says whom it mentions, which can be a group or role they're in. The row comes again when they've read (`read_to`, on any screen), mute somebody, or something is taken out |
| `here` | `place, be?, tell?` | who is there; see below |
| `people` | `people` | which of these are around; see below |
| `text` | `thing, after?` | edits of a text written together; see below |
| `thing` | `things` | these, as items |
| `notices` | `before?, count?` | what concerns them; `place` is where it was, `within` what that is in |
| `my_places` | | the communities, groups and conversations they're in, with their `style` and `pictures` |
| `members` | `place, after?, after_person?, count?` | |
| `person` | `person, place?` | the page above someone's posts |
| `replies` | `thing, each, deep` | a tree: the best `each` under each, `deep` deep |
| `ranked` | `place, ranking, after?, after_thing?, count?, since?` | by a ranking the place keeps |
| `backlinks` | `thing, before?, count?` | what refers to it |
| `poll` | `poll` | |
| `events` | `places, from, count?` | |
| `layout` | `place` | |
| `may` | `thing, acts` | which of these acts they may do with it, to show only those |
| `have` | | things and amounts that are theirs |
| `held` | `place` | waiting to be let in |
| `requests` | | who waits for an answer from them |
| `stories` | | |
| `deeds` | `place, before?, count?` | what was done by those who keep order, in its channels too: `place` is where, `other` what it was done with (a role given), and of what's gone `thing_name` and `whose` |
| `filters` | `place` | |
| `whenevers` | `place?` | "when this happens, do that" |
| `versions` | `thing` | what it was before |
| `who` | `thing, fact, count?` | who said this about it: `liked`, `reaction`, `kitchen.cooked` |
| `facts` | `thing, fact, count?` | rows of a fact that isn't anybody's |
| `mine` | `of` | their own rows of `setting`, `mute`, `hears`, `seen`, `follow`, `approved`, `approved_me`, `refuses`, `member`, `invited`, `asked`, `known_as`, `known_detail`, `ignored`, `later`, `part_mine`, `amount` |
| `made` | `after?, count?` | everything they made, for taking it with them |
| `trends` | `place, since, count?` | as of when it's asked |
| `search` | `words?, by?, kind?, before?, count?, has?, mentions?, since?, until?` | the same. `has` is a list, and all of it has to be there: `link`, `file`, `image`, `video`, `sound`, `poll`, `event`, or any other kind |
| `search_in` | `places, words?, by?, before?, count?, has?, mentions?, since?, until?` | the same; `place` and `pos` say where it was found, to open `from` there. The dates are when it was put there |
| `find` | `start, count?` | names being typed; the same |
| `pins` | `place` | pinned things, as items |
| `threads` | `place, closed?, count?` | side conversations in a place or about something said in it; without `closed: false`, the closed ones too. `under` is the place, `on` what it's about, `said` how much was said, `newest` the last of it |
| `labels` | `place` | the labels it offers |
| `labeled` | `place, label, before?, count?` | what has one |
| `emojis` | `places` | their own emoji; the picture is `GET /media/<emoji>` |
| `roles` | `place` | |
| `roles_of` | `place, person` | someone's roles there, from the top |
| `invites` | `place` | |
| `invite` | `code` | where an invitation leads, for whoever has the code: one row, or none. Its pictures are `GET /media/<picture>?invite=<code>` |
| `banned` | `place` | who is kept out, or quiet for a while |
| `welcome` | `place` | one row: what it says to newcomers and asks them |
| `lists` | `person, thing?` | the lists someone keeps; `has` says whether the thing is on it |
| `feed_of` | `list, before?, before_thing?, count?` | as `feed`, of everyone and everything on a list |
| `follows` | `person, they?, before?, count?` | whom they follow, or with `"they": false` who follows them |
| `epochs` | `place` | the keys of sealed content, wrapped to them |
| any other name | its own | a read somebody added (`add_read`) |

Columns of the rows are those of the query of that name in `db/queries`, with keys where it has numbers of things. Those that aren't things stay numbers: `id` in `filters`, `whenevers`, `deeds`, `layout` and in `mine` of `later`; they go back into acts as they are (`no_filter`, `cancel_later`, `my_part`). "The same" means that what's found doesn't grow by itself; what's in it is kept up to date.

## Who is here

`{"open": 3, "view": "here", "args": {"place": "<key>"}}` says that they're there, and asks who else is. With `"be": false` they only look, with `"tell": false` they only are, and still get what passes. Keep it open while the place is on the screen.

```json
{"here": place, "whole": true, "join": [{"person", "name", "picture", "doing": "here", "since": …}]}
{"here": place, "join": […], "left": ["<person>"]}
```

`whole` is everybody. After that, `join` has those who came *or are different*, and `left` those who went. A person is there once, however many screens they have. Many coming at once are told of together.

`{"open": 4, "view": "people", "args": {"people": […]}}` is for a list of friends or members: `{"around": [the same as in join]}` and `{"away": ["<person>"]}`.

`{"doing": "away"}` says what this connection is doing. Any word will do; `here` is the first, and wins if they have several screens. Someone who isn't to be told of (`notice` not allowed) is just not there.

## Typing, cursors, and anything else that passes

```json
{"now": place, "what": "typing", "value": true}
```

goes to everyone who has `here` open for that place, if this connection is there itself. `what` and `value` are the client's own business. They get

```json
{"now": place, "says": [["<person>", "<connection>", "typing", true], …]}
```

at most every `now_every`. Of what one connection says under one `what`, only the last counts, so values have to say how things are and not what changed: a position, not a movement. Nothing of it is kept. Someone who comes later doesn't hear it, so say it again every few seconds as long as it's true, and let what others said end after a few more, or when they leave. A connection that's behind misses some. These messages aren't in any order with the ones about views.

## Text written together

The words of a thing can be a [Yjs](https://github.com/yjs/yjs) document, with the text under the name `body`. Its edits are Yjs updates (version 1) in base64.

1. Send the act `merge` with only `thing`, so that there are edits to start from. It needs the right to `write`. Who only reads opens the view, and while that's empty the words are `is.said.body`.
2. Open `text` with the thing. Rows are `{version, actor, format, edit}`; apply every `edit`, in any order. Later, `{"text": thing, "version", "edit"}` comes with each new one.
3. Send what they write as `{"act": "merge", "args": {"thing", "edit"}, "request"}`. The edits go through the queue as other acts do, also when they were made offline.

To catch up, open `text` with `after`, the last version there is without a gap. What a `change` did to the words arrives as an edit too. In other views, `is.said.body` follows along, not on every key. Cursors in the text go by `now`.

## Files

1. Work out the file's SHA-256, and `POST /files` `{"hash": "<hex>", "size", "type"}`. The answer is `{"size", "arrived"}`: how many bytes the server has already, which can be all.
2. Send the rest with `PATCH /files/<hash>`, in pieces of any size, each with `Upload-Offset`. The answer has the new `Upload-Offset`. `409` says that it's another one: go on from there.
3. The act `add_media` `{file: "<hash>", width?, height?, seconds?, key?, name?, alt?, poster?, waveform?}` makes a thing of it, to go `with` something said. It can come before the bytes have. `is.media.arrived` says how far they are.

`GET /media/<thing>` gives the bytes to whoever may see the thing, or something it's the picture of (`set_picture`), also in ranges.

## What links lead to

`GET /preview?url=<address>` fetches a page and answers `{"url", "title", "description", "site", "picture"}`; if `picture` is true, `GET /preview/picture?url=<the same address>` gives it. So a reader's browser never contacts the site. It's for whoever is signed in, and only gets what's on the public internet, on the usual ports. `422` says why there's nothing to show. A server started with `--previews false` has none.

## The pages

Started with `--pages <directory>`, the server also gives out the pages people see: `index.html`, built, for `/`, for every path that is an address (`/https/…`, `/about:…`; `public/real-paths.ts` says which) and for `/account` and what's under it, and any other file by its path. A name with a hash in it, like `app.1x5h2k9.js`, is kept by browsers for good, and everything else is asked for again each time. A file with `.br` or `.gz` after its name is sent in place of the one without. The account's pages come with `Cache-Control: no-store`, `X-Frame-Options: DENY`, `Content-Security-Policy: frame-ancestors 'none'` and `Referrer-Policy: no-referrer`.

## Acts there are now

Things are given by key; `?` can be left out. `key` is the new thing's. `remove_mine` and `delete_me` are answered when a first portion is done, and what remains goes soon after, a portion at a time.

```
add_block(place thing, text? text, type? text, checked? boolean, rank? text, key? uuid)
add_emoji(place thing, name text, picture thing)
add_filter(place thing, what text, does? text, how? text, why? text, spares? text)
add_label(place thing, name text, emoji? text, background? text, color? text, rank? text, key? uuid)
add_media(file text, width? number, height? number, seconds? number, key? uuid, name? text, alt? text, poster? thing, waveform? number[])
add_part(place thing, module text, within? number, rank? text, options? json, layout? text, mine? boolean)
agree(place thing)
allow(thing thing, act text, stand text, who? thing, yes? boolean, reach? text, until? time, weight? number)
appear_as(profile thing, place? thing)
approve(person thing, yes? boolean)
ask_in(place thing, words? text)
ask_newcomers(place thing, poll thing, required? boolean, first? boolean, rank? text, yes? boolean)
be_known_as(place thing, name? text, picture? thing, about? text, person? thing)
block(who thing, yes? boolean, acts? text[], until? time, shared? boolean)
buy(offer thing, times? number)
call_here(thing thing)
cancel_event(event thing, yes? boolean)
cancel_later(id number)
change(thing thing, text text, mentions? things, tell? boolean)
change_block(block thing, type? text, checked? boolean)
change_event(event thing, starts time, ends? time, place_name? text, place_in? thing, zone? text, repeats? text, last? time)
change_label(label thing, name text, emoji? text, background? text, color? text)
change_part(part number, module? text, within? number, rank? text, options? json, out? boolean)
change_role(role thing, name? text, color? text, apart? boolean, mentionable? boolean, rank? number)
choose(poll thing, answers things)
close_channel(channel thing, yes? boolean)
converse(with things, key? uuid)
copy(thing thing, place thing, name? text, rank? text, key? uuid)
create_channel(place thing, name text, topic? text, only? thing, style? text, rank? text, key? uuid, seen? boolean)
create_community(name text, about? text, open? boolean, channels? text[], key? uuid)
create_event(place thing, name text, starts time, ends? time, text? text, place_name? text, place_in? thing, picture? thing, zone? text, repeats? text, last? time, key? uuid)
create_list(name text, about? text, open? boolean, style? text, place? thing, key? uuid)
create_profile(name text, about? text, people? things, key? uuid)
create_role(place thing, name text, rank number, acts? text[], color? text, key? uuid)
delete_me(words_stay? boolean)
describe(place thing, about? text, style? text)
describe_media(thing thing, alt text)
do_later(at time, act text, args? json)
drop_epoch(place thing, epoch number)
drop_follower(person thing)
emoji(thing thing, emoji text, yes? boolean)
end_invite(code text)
end_poll(poll thing)
follow(place thing, yes? boolean)
forget(thing thing)
forward(thing thing, place thing, named? boolean, key? uuid)
give_it(unit thing, to thing, n? number, why? text)
give_role(role thing, person thing, yes? boolean, until? time)
go_private(yes? boolean)
hear(place thing, why text, yes? boolean, until? time, followed? boolean)   why "in" of a community is all of its channels, and of oneself all of one's conversations
ignore(who thing, yes? boolean)
include(group thing, who thing, stand? text, yes? boolean)
issue_it(unit thing, to thing, n number)
join_in(place thing)
keep_for(place thing, what text, lasts? interval)
label_it(thing thing, labels things)
leave(place thing)
let_back(place thing, person thing)
let_in(place thing, person thing)
let_stay(thing thing, place thing)
like(thing thing, yes? boolean)
limit_labels(place thing, most? number)
make_exist(thing thing)
make_invite(place thing, code text, until? time, uses? number, roles? things)
mint(name text, key? uuid)
move(thing thing, from thing, to thing, rank? text)
mute(who thing, yes? boolean, until? time)
my_part(part number, hidden? boolean, within? number, rank? text, options? json)
no_filter(id number)
no_rule(thing thing, act text, stand text, who? thing, reach? text)
no_when(id number)
open_poll(place thing, question text, options text[], answers? number, ends? time, secret? boolean, key? uuid, text? text, emojis? text[], reply_to? thing, quotes? thing, mentions? things, with? things)
oversee(place thing, yes boolean)
pause_invites(place thing, yes? boolean, until? time)
pin(place thing, thing thing, yes? boolean, rank? text)
publish(thing thing)
put(thing thing, place thing, shares? boolean, rank? text, quiet? boolean, until? time)
quiet_down(place thing, person thing, until time, why? text)
rank_by(place thing, ranking text, yes? boolean)
read_to(place thing, pos number)
refer_to(thing thing, target thing, how? text, yes? boolean)
remove(thing thing, why? text)
remove_mine(place? thing, up_to? number)
remove_part(part number)
rename(thing thing, name text)
rename_emoji(emoji thing, name text)
reset_layout(place thing, layout? text)
restrict(who thing, yes? boolean, until? time)
rsvp(event thing, answer text)
say(place thing, text? text, name? text, reply_to? thing, quotes? thing, mentions? things, with? things, quiet? boolean, until? time, dated? time, rank? text, key? uuid, here? boolean, tell? boolean)
say_sealed(place thing, epoch number, format text, cipher text, reply_to? thing, with? things, until? time, key? uuid)
seal(thing thing, epoch number, format text, cipher text, part? text)
sell(place thing, gives thing, wants thing, wants_n number, gives_n? number, times? number, text? text, ends? time, key? uuid)
send_away(place thing, person thing, ban? boolean, until? time, sweep? interval, why? text)
set_detail(thing thing, label text, value? text, rank? text)
set_detail_here(place thing, label text, value? text, rank? text, person? thing)
set_field(place thing, name text, type? text, rank? text, yes? boolean)
set_layout(place thing, parts json, layout? text, mine? boolean)
set_mine(key text, value json, about? thing)
set_picture(thing thing, use text, picture? thing)
set_sheet(place thing, css? text, name? text)
set_welcome(place thing, words? text, given? boolean, guidelines? text[], channels? things)
share_epoch(place thing, epoch number, wrapped json)
start_group(name text, people things, key? uuid, run_by? things)
start_thread(on thing, name text, text? text, idle? interval, style? text, key? uuid)
take_edit(thing thing, version number, format text, edit bytea, body text)
take_handle(name text, thing thing, within? thing)
take_out(thing thing, place thing, why? text)
use_invite(code text)
view(thing thing)
vote(thing thing, value number)
when_then(place thing, what text, act text, args? json, fits? json, words? text, at_least? json, once? boolean, ends? boolean)
merge(thing thing, edit? base64)
```
