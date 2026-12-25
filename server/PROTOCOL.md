# The protocol

What someone writing a client needs. `tests/common/model.rs` is a client's copy as code (150 lines), and `tests/converge.rs` checks that following these rules leaves every client with exactly what is so.

A client opens **views**, gets what's in them, and is then sent what changes in them. It does things by **acts**. Everything goes over one WebSocket for each person someone is at that moment, as JSON text messages. Beside it are a few plain requests, for signing in and for files.

Things are named by their **key**, a UUID, which never changes. Times are RFC 3339, except positions (`pos`) and `since`, `now`, which are microseconds since 1970.

## Signing in

| request | |
| --- | --- |
| `GET /sign-in` | `{"ways": ["passkey", "device-key", "recovery", "email", "oidc", …]}`, the ways this server has |
| `GET /me` | `null`, or `{"account", "people": [{"person", "name", "picture"}]}`: an account can be several people |
| `POST /people` `{"name", "handle"?, "key"}` | makes a person of the account. The client makes the key (UUIDv7), so asking twice makes one |

What's refused in these is `{"refused": {"code", "why"}}`. Everything else about accounts is under [Accounts](#accounts).

Every way ends in a session: a cookie (`HttpOnly`, `SameSite=Lax`), or, for programs, a token to send as `Authorization: Bearer`. A session lasts 30 days from signing in, unless the server is set otherwise.

## Connecting

`GET /live?as=<person>` as a WebSocket. `as` can be left out if the account is only one person. Someone who is two people at once has two connections.

Without `as` and without a session, the connection is a visitor's: it opens views and gets what the rules let anyone see, and every act is refused. `/media/<key>` answers visitors the same way. A server can be set to refuse visitors (`401`). With `as`, a session that's over is always `401`, so nobody is taken for a visitor without noticing.

First comes

```json
{"hello": {"connection": "…", "person": "…", "now": 1798156498195132, "keep": 200, "max_rows": 1000, "look_at": 5000, "max_message": 1048576,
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

- Give every act its `request` when the person does it, and write the act down before sending it. Take it off the queue at `refused`, unless it's `AN503`. At `done` it only means that the server has it: what it did is still on its way to the views, so a client that's closed in between would have neither the act nor what came of it. Take it off once `shown` has come for it (it says that every open view that shows the act has had it), or an answer to a view opened after `done`, and **what the views then say is written down on the device too**, in the same transaction or before.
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
   "sealed": {"<part>": {"epoch": …, "format": …, "cipher": "<base64>"}},
   "copied": {"by": "<key>", "at": "…"}}}
```

- `is` has a row for each kind the thing is, by the kind's name, and a list of rows for each fact that goes along with things (`labeled`, `detail`, `pictured`, `field`, `label_limit`, `forwarded`, `published`, and any that somebody registers with `travels`). `said.edited_at` is there once it was edited. A kind this client doesn't know is still a thing with a name, words, an author and counts; show it as that. When a table is changed while people have its rows open (`holds_thing`, a column more or less), `is` comes again for what they have open, as the table is now.
- `has` says what's in it, to choose by: `link`, `file`, `image`, `video`, `sound`, `poll` and so on, as for `search`. It isn't there if it's only words, or if they may not see what's in it.
- `copied` is there when it was copied and still says what it did: `author` and `made_at` are then those of the words, `by` is who copied it and whose it is now. Once its words change, `copied` is gone and `author` is whoever copied it.
- `removed`, `{"by": "author" | "other", "at"}`, is there when it was removed and only its place is kept, because something of others' hangs from it: an answer, a thread, a comment. It has no words, no name and no author then. `place` and `from` have it only with `removed: true`; `replies` has it wherever there are answers under it; and `thing` has it for whoever asks by its key, such as the one an answer answers. It's gone once the last that hangs from it is.
- What's empty isn't there: no `counts` means none.
- What it points at (in `refers`, or an event's `place_in`) and they may not see is left out, or `null`. People are always named. Live, the item comes without it for everyone, and whoever may see it is told right after with `{"thing": key, "refers", "is"}`.
- What's only pointed at from a place (`"shares": false`) and they may not see isn't in the place's rows, unless they put it there themselves.
- `mine` also has `{"what": "kept", "place"}` for each place from which they point at it: their own page (a repost), a list of theirs.
- Without `item`, they may know that something is there and not what it is. `shares: false` says it's only pointed to, as in a repost: it's shown by its own rules.
- `parts` are what was said along with it (pictures, a quoted card), up to a number; `item` in them has no `parts` of its own. One with rules of its own is there for those who may see it, and nothing says to the others that there is one. Live, the item comes without it for everyone, and whoever may see it is told right after with `{"thing": key, "parts"?, "has"}`.
- `held` and `until` are there when something waits to be let in or is there only for a while.
- In a feed, a row also has `place`, and its id is `<place>/<thing>`.
- Newest first is by `pos` and then thing. Arranged ones go by `rank`, compared as bytes, then `pos`.

`people` says who those in the rows are: `[{"person", "name", "picture", "handle"?, "details"?, "place"?, "profile"?}]`, so that a list needs no request about each of them. `details` are what they say of themselves by headings, `[{"label": "pronouns", "value": "…"}]`: with `place`, what they say there (`set_detail_here`) over what they say everywhere. Of long ones only the first 1000 characters or so come; the view `person` has them all. A flair is a detail with a label that clients agree on. It comes again when any of this changes. With `place`, it's what they're called there; look for that first. `profile` is set when they appear as one. Keep them for all views together, and replace one when it comes again.

### What changes

These say what happened to a thing or a place, not in which view. **Apply each to every open view it fits.** Each comes once for a connection.

| message | |
| --- | --- |
| `{"in": place, "thing", "pos", …, "item", "people"?}` | It's now in this place, with this row; it may have been before. Put it in every view of the place: in `place` and `from` if `tail` is true or it's there already, in `arranged` if it has a `rank`, in `holds` if it's a place, and in a `feed` whose `places` has this one. In a view with `has`, only if `item.has` fits that, and with `item.removed`, only in one with `removed: true`. If it no longer fits a view that has it, take it out of that one |
| `{"out": place, "thing"}` | not there any more, or not for them |
| `{"gone": thing}` | nowhere any more. Take out every row of it |
| `{"thing": key, …}` | It's different. Wherever it's shown, also as a part of another: `is` has only the kinds that changed (`null`: it isn't one any more); `counts`, `refers`, `parts`, `has`, `sealed`, `author`, `made_at`, `copied`, `removed` replace what's there; one that is empty isn't there any more. Of these, `parts` and `has` are only for where it's a row itself |
| `{"mine": thing, "marks": […]}` | what they have said about it themselves; replaces `mine` |
| `{"people": […]}` | they're called something else now |
| `{"new": place, "thing", "pos", "actor", "quiet", "refers"?}` | for `unread`: there's something new |

`tail: true` says that the view is at the end of the place and gets what's new; a page from further back gets only changes to what it has.

A view only follows the newest `keep` rows of a place. What a client keeps beyond that it asks for again when it's shown.

### Searching

`words` are as people type them: `"in quotes"`, `-not`, `or`. The last word can be only the start of one, unless a space or a quote comes after it. `search_in` looks through everything in `places` at any depth: a community's channels and threads, a page's pages, comments. Where rows are asked for by words, each has `excerpt`: what it says around them, with U+0002 before and U+0003 after each word that was found. Of something longer than 500 characters `cut` is true, and `is.said.body` is only the excerpt. An excerpt has up to `excerpts` pieces, 2 unless asked otherwise, with ` … ` between them.

### Copying

`copy` copies anything with what's in it: a message, a page, a channel, a whole community. Nothing in it changes for others, and only what the copier may see comes along. Members, bans, likes, what somebody owns, invitations and automations stay behind. The copy belongs to whoever made it, and what others wrote goes on saying who wrote it and when.

`pick` is a list of what comes along. All of it does, but for what a pick with `"yes": false` takes out; **the last pick that fits decides**. In each, whatever is given has to fit:

| | |
| --- | --- |
| `yes` | whether it comes; true if it isn't there |
| `things` | these |
| `in` | these and all that's in them |
| `kinds` | is one of these kinds: `channel`, `role`, `emoji`, `label`, `said`, `media`, `kitchen.recipe` |
| `by` | written by one of these |
| `since`, `until` | written from then on, or before |
| `facts` | then it's not about the things but about these rows of them: `may` (who may what), `pinned`, `detail`, `labeled`, `pictured`, `part` (its layout), `sheet`, `welcome`, `guideline`, `asks`, `starts_with`, `filter`, `includes` (who is in a role), `ranks_by`, `keeping`, `field`, `label_limit`, `forwarded`, `published`, `refers`, `placed` (what's only pointed at), `said`, and those of others |
| `fits` | an object: only rows that have all of this, such as `{"style": "thread"}` with `"kinds": ["channel"]`, or `{"act": "see"}` with `"facts": ["may"]` |

```
[]                                                                    everything, with its history
[{"yes": false}, {"kinds": ["community", "channel", "role", "label", "emoji"]}]        an empty preset
[{"yes": false, "things": [channel]}, {"yes": false, "kinds": ["said"], "until": "2026-01-01T00:00:00Z"}]
```

Without `pick`, roles, rules about who may what, filters and `keeping` stay behind, as when one copies a page of one's own. What's in something that doesn't come doesn't come either.

Rules that name a person never come along; those that point at something in the copy point at the copies. A copy beside the original goes on using the roles and labels of the place they're both in. What needs something that isn't coming stays behind too. With `"ask": true` nothing is copied; the view `copying` says what that would be, and the same `key` can be used to go through with it.

A row of `copying` is `{key, what, place, at, found, made, lacks}`. `at` is `asking`, `asked`, `copying`, `stopping` or `done`, and `made` of `found` things are there. In `lacks`, each is `{fact, needs, opens, thing, n}`: `n` rows of `fact`, one of them about `thing`, need `needs`, which isn't coming (`null` if they may not see it, or if it's several). For `placed`, `thing` was asked for by name and is in `needs`. `opens` is true if the original kept people out of something and the copy wouldn't, since `may` isn't coming; say so before going on.

A copy that isn't small is made a portion at a time, and the act is answered after the first. Something of up to about 200 things, such as a page, is all there when the act is answered, however busy the machine is. Of a larger one the thing itself can be there without what it says, points at or was copied from: until its row in `copying` says `done`, don't write in it. Others find it, and it's in its place or among `my_places`, only once all of it is there. Asking again with the same `key` is `AN409`. `stop_copying` with the `key` gives it up and removes what was made. If it couldn't be done, or couldn't be put where it should go, a notice says `not done: copy: …`; `about` is then the person.

### The views there are

`count` is up to `max_rows`, 50 if not given. Arguments marked `?` can be left out.

| view | arguments | |
| --- | --- | --- |
| `place` | `place, before?, count?, has?, removed?` | newest first: a channel, a thread, someone's page, a list. `before` is a `pos`. `has` is as for `search`: only what has all of this, found without looking through the rest. With `removed: true`, also what was removed and keeps its place (`item.removed`): what a list of comments wants, and a feed or a chat doesn't |
| `from` | `place, from, count?, removed?` | from a `pos` on, oldest first: from the first unread, a link, a date |
| `arranged` | `place, after?, count?` | by rank: pinned things, a page's blocks |
| `holds` | `place` | the places in a place: a community's channels |
| `counts` | `places, among?` | how much is in each of these places for them: rows `{place, n, of, about}`. `n` leaves out what was put there quietly. `of` says how many there are that have exactly this, `[[["file", "image"], 12], [["link"], 3]]`: for all with a picture, add up those with `image`. It's exact and takes no longer in a large place; only if there are more than `among` that not everybody sees, those are guessed and `about` is true. It follows along |
| `feed` | `before?, before_thing?, count?, has?` | what's new in everything they follow. The answer has `places`: whose arrivals belong in it |
| `unread` | `places, stop?` | rows `{place, n, mentions, first, last}`. After the answer the client counts itself: `new`, or `in` where the place is open as well, adds one if its `pos` is after `last`, which is then that `pos`, isn't `quiet` and isn't by them, and `refers` says whom it mentions, which can be a group or role they're in. The row comes again when they've read (`read_to`, on any screen), mute somebody, or whenever that wouldn't come out right: something is taken out, can be seen now that couldn't, or arrived out of order. Nothing that a row has already counted is told as `new` |
| `here` | `place, be?, tell?` | who is there; see below |
| `people` | `people` | which of these are around; see below |
| `pages` | `place, styles?, after?, count?, pointed?` | the places in a place at any depth, by when they were made: a notebook's pages, a server's channels and threads. `place` in a row is what each is directly in; `styles` is a list, for only those; `after` is the last one there is, for more. With `pointed: true` also those from elsewhere that something in here only points at, at any depth: each row then has `pointed`, a list of `{place, rank, pos, actor}` that says from where, and `place` is null if it's in none of them. What's in such a page isn't among them; ask for its own `pages`. It follows along |
| `text` | `thing` or `page`, `after?` | edits of a text written together; see below |
| `thing` | `things` | these, as items |
| `notices` | `before?, count?` | what concerns them; `place` is where it was, `page` whether that's somebody's page, `within` what it's in. `why` is `reply`, `mention`, `liked`, `follow` and so on, `repost` when somebody has it on their own page, `let_in` when somebody lets them follow a private page, `removed` when somebody else removed something of theirs: `about` is where it was, `name` what it was called, and `item` is there while its place is kept. What the reason was isn't told, since that's written for those who keep order |
| `my_places` | | the communities, groups and conversations they're in, with their `style` and `pictures` |
| `members` | `place, after?, after_person?, count?` | with `handle` and `details` as in `people`, their highest `role` that's shown apart, and whether each `moderates` there, by whatever rule |
| `person` | `person, place?` | the page above someone's posts. `posts` is how many are on it, `joined` when they came. `private`: what's on it is only for those they let in, and `i_let_in` says whether one did that. `approved_me` and `i_approved` are about being friends |
| `replies` | `thing, each, deep` | a tree: the best `each` under each, `deep` deep |
| `ranked` | `place, ranking, after?, after_thing?, count?, since?, among?` | by any ranking there is: `top`, `hot`, `liked`, or one somebody added. Of a place that nobody has asked this about, the first answer is by the newest `among`; from then on its scores are kept, and it follows along. `rank_by` keeps them for good |
| `backlinks` | `thing, before?, count?` | what refers to it |
| `poll` | `poll` | a row for each answer, with how many chose it. `hidden`: `chosen` is null until one has voted, or the poll is over |
| `events` | `places, from, count?` | |
| `layout` | `place` | the place's parts with one's own changes over them, each with its `key`. Then one's changes to parts that the place has no rows for, with `id` and `module` null: they go over what the site itself draws. `inside` and `after` are the keys of the part it's in for them and of the one before it, `""` for the outermost and for the first; `hidden` that they took it out; and an option that's null in `options` is taken away |
| `may` | `thing, acts` | which of these acts they may do with it, to show only those. `vote {"value": -1}`, an act and what it would be done with, asks only whether that's ruled out there (`allow_with`); ask for `react` beside it |
| `have` | | things and amounts that are theirs |
| `held` | `place` | waiting to be let in |
| `copying` | `count?` | their own copies that are being made, only asked about, or done in the last day; see [Copying](#copying) |
| `requests` | | who waits for an answer from them. To let somebody follow, `approve` with `"friend": false`; without that, one also asks them to be friends |
| `stories` | | |
| `deeds` | `place, before?, count?` | what was done by those who keep order, in its channels too: `place` is where, at any depth, `other` what it was done with (a role given), and of what's gone `thing_name` and `whose` |
| `filters` | `place` | |
| `whenevers` | `place?` | "when this happens, do that" |
| `versions` | `thing` | what it was before. Of what was removed, only for whoever wrote it and those who may remove things there |
| `who` | `thing, fact, count?` | who said this about it: `liked`, `reaction`, `kitchen.cooked`; `chose` about one answer of a poll. Nobody is told that of a secret poll, and of a hidden one only those who voted |
| `facts` | `thing, fact, count?` | rows of a fact that isn't anybody's |
| `mine` | `of` | their own rows of `setting`, `mute`, `hears`, `seen`, `follow`, `approved`, `approved_me`, `refuses`, `member`, `invited`, `asked`, `known_as`, `known_detail`, `ignored`, `later`, `part_mine`, `amount` |
| `made` | `after?, count?` | everything they made, for taking it with them |
| `trends` | `place, since, count?` | tags and communities used most in a place, as of when it's asked |
| `trending` | `since, count?, among?` | words that more people say since then than before, in all that the asker may read: `{word, people, n}`; the same. `among` is how many of the newest things are looked at, up to `look_at` in `hello` |
| `whom_to_follow` | `count?, among?` | people, as items: first whom most of those they follow do (`known`, and some of them in `followed_by`), then whom most came to follow lately; the same |
| `search` | `words?, by?, kind?, before?, count?, has?, mentions?, since?, until?, best?, among?, excerpts?` | the same. `has` is a list, and all of it has to be there: `link`, `file`, `image`, `video`, `sound`, `poll`, `event`, `person`, or any other kind. `best` puts the best first by a ranking of the server's, such as `popular`, `liked`, `top`, `hot`, or `followed` for people, out of the newest `among` that were found; for more, ask for a larger `count`. `{"has": ["person"], "best": "followed"}` finds people. In `has`, `"image\|video"` is either. `quiet` in a row says that it was put quietly wherever they may see it, as a story is, and `until` when it ends |
| `search_in` | `places, words?, by?, before?, count?, has?, mentions?, since?, until?, best?, among?, excerpts?` | the same; `place` and `pos` say where it was found, to open `from` there. The dates are when it was put there. It follows along: what's said there comes by itself, also when the words of a text written together have been written down |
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
| `feed_of` | `list, before?, before_thing?, count?, has?` | as `feed`, of everyone and everything on a list, and as live |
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
2. Open `text` with the thing. Rows are `{version, actor, format, edit}`; apply every `edit`, in any order. Later, `{"text": thing, "version", "edit"}` comes with each new one. A row can stand for all before it, whose versions are gone then.
3. Send what they write as `{"act": "merge", "args": {"thing", "edit"}, "request"}`. The edits go through the queue as other acts do, also when they were made offline.

To catch up, open `text` with `after`, the last version there is without a gap. What a `change` did to the words arrives as an edit too. Cursors in the text go by `now`.

An edit costs what it's long, however long the text is. In other views and in search, `is.said.body` follows about a second after an edit, and later the longer the text is. Its earlier versions (`versions`) are kept when about as much was written since the last as it's long, and at least once an hour while somebody writes. A client can be away for any time and still merge what it wrote. `copy` takes along everything the edits say.

A page whose words are a thing of their own points at it (`refer_to` with `how: "text"`). For the words of a page, open `text` with `page` in place of `thing`, at the same time as the page itself. The answer says which thing they are, as `text`. If several were begun at once, it's the oldest. `AN404` means that there are none yet.

## Files

1. Work out the file's SHA-256, and `POST /files` `{"hash": "<hex>", "size", "type"}`. The answer is `{"size", "arrived"}`: how many bytes the server has already, which can be all.
2. Send the rest with `PATCH /files/<hash>`, in pieces of any size, each with `Upload-Offset`. The answer has the new `Upload-Offset`. `409` says that it's another one: go on from there.
3. The act `add_media` `{file: "<hash>", width?, height?, seconds?, key?, name?, alt?, poster?, waveform?}` makes a thing of it, to go `with` something said. It can come before the bytes have. `is.media.arrived` says how far they are.

`GET /media/<thing>` gives the bytes to whoever may see the thing, or something it's the picture of (`set_picture`), also in ranges.

## What links lead to

`GET /preview?url=<address>` fetches a page and answers `{"url", "title", "description", "site", "picture"}`; if `picture` is true, `GET /preview/picture?url=<the same address>` gives it. So a reader's browser never contacts the site. It's for whoever is signed in, and only gets what's on the public internet, on the usual ports. `422` says why there's nothing to show. A server started with `--previews false` has none.

## The pages

Started with `--pages <directory>`, the server also gives out the pages people see: `index.html`, built, for `/`, for every path that is an address (`/https/…`, `/about:…`; `public/real-paths.ts` says which) and for `/account` and what's under it, and any other file by its path. A name with a hash in it, like `app.1x5h2k9.js`, is kept by browsers for good, and everything else is asked for again each time. A file with `.br` or `.gz` after its name is sent in place of the one without. The account's pages come with `Cache-Control: no-store`, `X-Frame-Options: DENY`, `Content-Security-Policy: frame-ancestors 'none'` and `Referrer-Policy: no-referrer`.

## Accounts

For the pages under `/account`, which somebody else serves (see [The pages](#the-pages)). An account is known by the ways to sign in to it; the people it can act as are its beings.

### Requests

Everything is `POST /account/api/<path>` with a JSON body (`{}` if it has nothing to say) and `Content-Type: application/json`, apart from `GET /account/api/me`. Answers are `{"ok": true, …}`, or `{"ok": false, "reason": "words for people"}` with status 400, 401 (nobody is signed in), 403, 404, 429, 502 or 503. What's refused before it's looked at is `{"error"}`: 403 if it isn't JSON or comes from another site, 404 for a path there isn't, 405 for another method, 429 with `Retry-After`.

A request with the cookie needs an `Origin` header that is this server's, which browsers send by themselves. One with a token needs none. A client (an address, or a /64 of IPv6) may ask 30 times at once and then once every 2 seconds.

Times are milliseconds since 1970, and lengths of time milliseconds.

`GET /account/api/me` says what the pages need, without a session too:

```
{"signedIn", "signups": "open"|"invite", "mail": whether links can be sent, "providers": [{"id", "name"}],
 // and when signed in:
 "owner", "admin", "mayInvite", "beings": [key], "names": [text, in the same order],
 "methods": [{"id", "kind", "added", …}], "session": {"method": id or null, "expires"}}
```

`methods` are the ways into the account, each with more by its `kind`: `passkey` has `backedUp`, `email` has `address`, `oidc` has `issuer`, `recovery` has `left`, `device-key` nothing. A token that's only for some beings gets none.

### Coming in

Whatever the way, the request that proves it takes `signup?`: `{"name", "invite"?, "setup"?}`, for making an account if the way belongs to none; `link?`: true, to add the way to the account that's signed in; and `bearer?`: true, for a `token` in the answer and no cookie. It answers

```
{"ok", "being": key, "owner": bool, "granted": ["member@<place>", "<role>@<place>"], "refused": [likewise], "existing"?: true, "token"?}
```

or just `{"ok": true}` for `link`. `granted` and `refused` are what an invite did. A way nobody knows, without `signup`, is `not recognized`. Without an invite where one is needed: `this node signs up by invite only`.

| path | body | |
| --- | --- | --- |
| `passkey/register-options` | `name?` | what to give `navigator.credentials.create`, as `PublicKeyCredentialCreationOptionsJSON` |
| `passkey/register` | `response`, and `signup` or `link` | `response` is the credential's `toJSON()` |
| `passkey/options` | | for `navigator.credentials.get` |
| `passkey` | `response` | signs in |
| `device-key/challenge` | | a `challenge`, for 5 minutes and once |
| `device-key` | `publicKey`, `challenge`, `signature`, and `signup` or `link` | an ECDSA key on P-256 as a JWK. It signs, with SHA-256, `antisocial device key v1\n<origin>\n<challenge>`; `signature` is what Web Crypto gives, as base64url |
| `magic/request` | `address`, `link?` | sends a link. Always the same answer, `{"ok", "said"}`, for any address; if no mail can be sent at all, `{"ok": false, "reason", "fix": "email"}` with 503 |
| `magic/use` | `token`, `signup?` | the link is `<origin>/account/magic#<token>`, good once and for 10 minutes. One asked for with `link` only works for the account that asked |
| `recovery/codes` | | ten new `codes`, in place of any before. This is the only time they're shown |
| `recovery` | `code` | signs in, once for each code. 5 tries, then one a minute |
| `unlink` | `method` | removes a way in and ends the sessions it began. The last one stays |
| `sign-out` | | ends this session |
| `sign-out-everywhere` | | ends all of the account's, its programs' and what apps were given |

Adding or removing a way needs a sign-in no longer than 10 minutes ago; otherwise it's 403, `sign in again to change how you sign in`.

**With another provider** the browser goes there: `GET /account/oidc/start/<id>?name=…&invite=…&setup=…`, or `?link=1` from a page of this server. It comes back to `/account#signed-in`, `/account#linked` or `/account#error=<words>`. What to register at the provider as the redirect URI is `<origin>/account/oidc/callback/<id>`.

In debug builds started with `--dev-sign-in`, `POST /sign-in/dev` `{"account"?}` makes or takes any account; with `?token=true` it answers with a `token`.

### Invites

| path | body | |
| --- | --- | --- |
| `invite` | `as`, `maxUses?` (1), `lasts?` (7 days), `grants?`: `[{"scope": place, "role"?, "until"?}]` | `{"token", "link", "id"}`; the link is `<origin>/account#invite=<token>` |
| `invite/about` | `token` | `{"live", "to": names of the places or null}`, without using it |
| `invite/accept` | `token`, `as?` | for an account that's already here: `{"granted", "refused"}` |
| `invite/revoke` | `token` | by whoever made it |
| `place/invites` | `place` | `{"invites": […], "paused": until or null}` |
| `place/invite/revoke` | `place`, `id` | |
| `place/invites/pause` | `place`, `until` or null | nobody comes into the place by any invite until then |

An invite with `grants` brings whoever uses it into those places, as if whoever made it let them in at that moment: what they may no longer do by then is in `refused`. Making one needs `invite` in the place, and `roles` for a role. One without `grants` only lets somebody have an account, and who may make those is a setting. The three for a place need `expel` there.

A listed invite is `{"id", "by", "made", "expires", "uses", "maxUses", "to", "state": "live"|"used up"|"expired"|"revoked"}`.

### Tokens for programs

| path | body | |
| --- | --- | --- |
| `tokens` | | `{"tokens": [{"id", "label", "admin", "created", "expires", "beings": [key] or null for all}]}` |
| `tokens/make` | `label?`, `beings?`, `lasts?` (90 days, at most a year), `admin?` | `{"token", "id", "expires"}`; the token is shown only now |
| `tokens/revoke` | `id` | |

A token can't do more than what it was made with. Only with `admin` has it the account's say over the server. One for some beings can't change anything about the account.

### Who runs the server

For the owner and the admins they name, except where it says otherwise.

| path | body | |
| --- | --- | --- |
| `node/settings` | | `{"settings", "origin", "version", "update": null}` |
| `node/change` | `change` | one of those below |
| `node/smtp/test` | `to` | sends a message; 502 and why, if it couldn't |
| `node/provider/test` | `id` | whether the provider can be found |
| `node/invites`, `node/invite/revoke` | `id` | every invite |
| `node/members` | | `{"members": [{"id", "names", "role": "owner"\|"admin"\|"member", "joined", "you"}]}` |
| `node/remove` | `account` | removes it, and takes its people out of the places that invites brought them into: `{"revoked": [{"role", "scope", "name"}], "refused": [the same with "reason"]}`. An admin only by the owner |
| `node/admin` | `account`, `admin` | only by the owner |
| `node/hand-over` | `account` | only by the owner, signed in no longer than 10 minutes ago. The owner becomes an admin and that account the owner |
| `node/suspend` | `account`, `yes?` (true), `until?`, `why?` | ends what's signed in to it, and nobody signs in to it until then, or until `"yes": false`. `why` is told to whoever tries. Its people and what they said stay |
| `node/end-sessions` | `account` | ends what's signed in to it |
| `node/log` | `before?` (an `id`), `count?` (100) | what was done to the server, newest first: `{"log": [{"id", "at", "by": key, "byName", "did", "account": the names of whom it was done to, "why"}]}` |

In `node/members`, one that's suspended has `"suspended": {"until", "why"}`; otherwise that's null.

All of this but the lists, the tests and adding a client can be done over the connection too, as acts: once, however often they're sent, and as far as the session has the account's say over the server. Accounts are given by the `id` that `node/members` has.

```
change_server(change)                      a change as below; adding a client is refused
make_admin(account, yes?)   hand_over(account)   suspend(account, yes?, until?, why?)   end_sessions(account)
remove_account(account, why?)              answers {"revoked", "refused"}
revoke_server_invite(invite)
```

`settings` is

```
{"signups": F, "invites": F, "smtp": {"host": F, "port": F, "tls": F, "user": F, "password": F of whether there is one, "from": F},
 "providers": [{"id", "name", "issuer", "clientId", "scopes", "insecure", "secret": bool, "env"}],
 "clients": [{"id", "name", "redirectUris", "confidential", "env"}]}
```

where `F` is `{"value", "env"}`. `env` is the variable that sets it, or null. What has one can't be changed here. A `change` is one of

```
{"set": "signups", "value": "open"|"invite"}              {"set": "invites", "value": "members"|"admins"|"owner"}
{"set": "smtp", "value": {any of the fields}}             {"set": "provider", "value": {"id", "name", "issuer", "clientId", "clientSecret"?, "scopes"?}}
{"remove": "provider"|"client", "id"}                     {"add": "client", "value": {"name", "redirectUris", "confidential"}}
```

A password or secret that's left out stays as it was, and an empty one is taken away. Adding a client answers `{"id", "secret"?}`, and the secret is shown only then.

### For other apps

The server is an OpenID provider: `GET /.well-known/openid-configuration` says where everything is. Authorization code only, with PKCE (`S256`) for everyone; scope `openid`; ID tokens signed with ES256; answers to the app carry `iss` (RFC 9207); `/oauth/revoke` is RFC 7009. `sub` is another one for each app, and nothing else is told of whoever signs in. An access token lasts 10 minutes and only opens `/oauth/userinfo`.

`GET /oauth/authorize` asks on a page of its own. If nobody is signed in, it goes to `<origin>/account?next=<path>`; that page should go to `next`, if it begins with `/oauth/authorize?`, once they are.

### The pages

This server has only what's above. `/account`, `/account/magic`, `/account/node` and what's under it are for whoever serves the pages, at the same origin. Send them with `Cache-Control: no-store`, `X-Frame-Options: DENY`, `Content-Security-Policy: frame-ancestors 'none'` and `Referrer-Policy: no-referrer`, since what comes after `#` there is as good as a password. Links into them are `/account#invite=…`, `/account#setup=…`, `/account/magic#<token>`, `/account#signed-in`, `/account#linked`, `/account#error=…` and `/account?next=…`.

What differs from the pages' old server: `me` has no `custody` and no `session.idleUntil`; `invite` grants name places and roles by key; what's granted reads `member@<place>`; `not recognized` is spelled so; and some refusals that came with status 200 have one that says so now.

## Acts there are now

Things are given by key; `?` can be left out. `key` is the new thing's. `remove_mine`, `delete_me` and `copy` are answered when a first portion is done, and what remains goes soon after, a portion at a time.

- `remove` takes along what's only its author's in it. What others said about it, in it or in answer to it stays, and then its place is kept (`item.removed`). What was removed can be answered, and not put anywhere else, copied or changed (`AN409`).
- `allow_with` says what an act may not be done with in a place and everything in it: `{"thing": <a community>, "act": "vote", "given": "$.value < 0"}` is no votes against. `given` is a jsonpath on the act's arguments, with things by their keys. It's for `anyone` unless `stand` says otherwise, and `yes: true` spares some of what the same place refuses. Doing it anyway is refused with `AN403`.
- A part in `set_layout` can have a `key`, by which it's the same part when the layout is set again. `my_part` changes one by that, also where the place has no rows.

```
add_block(place thing, text? text, type? text, checked? boolean, rank? text, key? uuid)
add_emoji(place thing, name text, picture thing)
add_filter(place thing, what text, does? text, how? text, why? text, spares? text)
add_label(place thing, name text, emoji? text, background? text, color? text, rank? text, key? uuid)
add_media(file text, width? number, height? number, seconds? number, key? uuid, name? text, alt? text, poster? thing, waveform? number[])
add_part(place thing, module text, within? number, rank? text, options? json, layout? text, mine? boolean, key? text)
agree(place thing)
allow(thing thing, act text, stand text, who? thing, yes? boolean, reach? text, until? time, weight? number)
allow_with(thing thing, act text, given text, stand? text, who? thing, yes? boolean, reach? text, until? time, weight? number)
appear_as(profile thing, place? thing)
approve(person thing, yes? boolean, friend? boolean)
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
copy(thing thing, place? thing, name? text, rank? text, key? uuid, pick? json, ask? boolean)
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
my_part(part? number, hidden? boolean, within? number, rank? text, options? json, place? thing, key? text, layout? text, inside? text, after? text)
no_filter(id number)
no_rule(thing thing, act text, stand text, who? thing, reach? text)
no_rule_with(thing thing, act text, given text, stand? text, who? thing, reach? text)
no_when(id number)
open_poll(place thing, question text, options text[], answers? number, ends? time, secret? boolean, key? uuid, text? text, emojis? text[], reply_to? thing, quotes? thing, mentions? things, with? things, dated? time, hidden? boolean)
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
share_profile(people? things, yes? boolean)
start_group(name text, people things, key? uuid, run_by? things)
stop_copying(key uuid)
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
