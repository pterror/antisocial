# Scale: targets and measurements

## Targets, with sources

Read on 2026-11-14. Pages marked "secondary" aren't the platform's own.

| What | Size | Source |
| --- | --- | --- |
| Biggest chat server (Midjourney's) | 18,203,255 members, 695,373 online | discord.com/servers/midjourney-662267976984297473 (its directory page) |
| Chat server member cap | 25M (raised from 2.5M) | discord.com/blog/discord-patch-notes-september-3-2025 |
| One server's concurrent users | over 1M online; largest servers "approaching two million" | discord.com/blog/maxjourney-pushing-discords-limits-with-a-million-plus-online-users-in-a-single-server |
| Messages stored | "trillions"; up to 3.2M messages/s during a migration | discord.com/blog/how-discord-stores-trillions-of-messages |
| One channel's messages per year | large public servers: millions; private text servers: 100k–1M | discord.com/blog/how-discord-stores-billions-of-messages (2017) |
| Biggest microblog account | 241.4M followers | en.wikipedia.org/wiki/List_of_most-followed_X_accounts (secondary) |
| Timeline fan-out | 300K timeline reads/s, ~6K writes/s, 5K–12K posts/s, home timeline capped at 800; fan-out to 1M followers p50 3.5 s | highscalability.com, 2013-07-08 (secondary summary of "Timelines at Scale", 2012) |
| Fan-out on a newer network | pages of 10,000 followers; over 1M timeline writes/s at peak | jazco.dev/2025/02/19/imperfection (an engineer at that network) |
| Biggest forum thread (link aggregator) | 9,274 comments | hn.algolia.com API, item 42057647 |
| Forum thread comments loaded at once | 500 before "load more" (1,500 for some accounts) | Daily Dot, via search only (secondary, not read) |
| Big AMA thread | 24,222 comments in two days | thenextweb.com/news/reddit-obama-ama-record-traffic-stats (secondary) |
| Notes: blocks on one platform | over 200B block rows (mid-2024) | notion.com/blog/building-and-scaling-notions-data-lake |
| Notes: one person's vault | 18,413 notes (startup under 15 s, graph ~4 min); 100k–130k-note vaults reported | forum.obsidian.md/t/how-many-notes-do-you-have/36987 (user reports) |
| Notes: links in one vault | ~1M fine, ~10M slow, ~100M crashes | forum.obsidian.md/t/…/88602 (user report) |
| Group chat caps | 200,000 members per group, channels unlimited; 1,024 per group | telegram.org/faq; faq.whatsapp.com/841426356990637 |
| One workplace channel | over 150,000 members; its member list reached 290 MB | slack.engineering/evolving-the-slack-api |
| Biggest photo account | ~686M followers | en.wikipedia.org/wiki/List_of_most-followed_Instagram_accounts (secondary) |

Not found: the largest single channel's message count on any chat platform, the most-commented thread on any platform, and the most-commented photo post.

## How it's measured

`scripts/load.ts` makes worlds as the generic actions do (same kinds, grants, `in`), with many authors on a loader replica, and pushes them to a real relay over the protocol in chunks. `scripts/bench.ts` then has a fresh device fetch them and times the HTTP API's answers, which are what the UI asks for. There's one process, one machine (Linux x64, Bun 1.4.4, the core's native backend) and one run per size. Numbers are wall time. Each size runs in its own process, under a 600 s timeout.

```sh
nix develop -c bun run bench                                  # every scenario at its default sizes
SCENARIOS=chat SIZES=1000000 nix develop -c bun run bench     # one scenario, one size
```

## Before and after

"Before" is the code at 7cdb52a with the same harness. "After" is this round.

### A channel (50 authors, public)

| step | 10k before | 10k after | 100k before | 100k after | 1M after |
| --- | --- | --- | --- | --- | --- |
| relay ingest, per op | 24.9 µs | 26.1 µs | 25.7 µs | 25.7 µs | 26.3 µs |
| relay memory (process RSS) | 232 MB | 234 MB | 1,323 MB | 1,316 MB | 12,929 MB |
| device fetch (newest 200, depth 2) | 70 ms | 62 ms | 68 ms | 57 ms | 56 ms |
| open the channel: a page of 50 at depth 2 | n/a | 14 ms, 43 KB | n/a | 13 ms, 43 KB | 14 ms, 43 KB |
| open the channel: everything the UI asked for before (items, depth 2) | 241 ms, 170 KB | 46 ms, 170 KB | 228 ms, 171 KB | 43 ms, 171 KB | 47 ms, 171 KB |
| the oldest page (cursor 50 from the end) | unreachable | 6 ms* | unreachable | 29 ms | 208 ms |

Before, a device could only ever hold a channel's newest 200 messages (`ITEMS_PER_FETCH`), and the relay served at most 500. Anything older was unreachable at any size, so the flat "before" times are a ceiling on what could be shown, not a speed. After, every message can be reached a page at a time. *At 10k, that row was measured before a fix: a jump to a cursor the device didn't hold gave an empty page. Fixed since, and measured again at 100k and 1M.

### A post with many likes

| step | 10k before | 10k after | 100k before | 100k after |
| --- | --- | --- | --- | --- |
| view the post (tally) | 426 ms | 69 ms | 410 ms | 68 ms |

**Not reached:** the count is wrong at both sizes, before and after. A device tallies only the marks it holds (the newest 200), so a post with 100,000 likes shows 200. See CORE-FINDINGS.

### A notes vault (each page links to the next three)

| step | 3k before | 3k after | 10k before | 10k after | 50k after |
| --- | --- | --- | --- | --- | --- |
| device fetch | 1,937 ms | 1,017 ms | 17,042 ms | 4,335 ms | 82,799 ms |
| page tree (every page, depth 0) | 90,713 ms | 477 ms | did not finish in 600 s | 1,570 ms | 7,562 ms, 19 MB |
| backlinks of one page | 125 ms | 0.6 ms | — | 0.7 ms | 1.3 ms |
| link graph | 31,386 ms | 234 ms | — | 245 ms | 235 ms |

**Not reached:** the graph and anything else built on `items()` list at most 1,000 things per container, so above 1,000 pages the graph shows only 1,000 of them, before and after. A device fetching a vault pulls each linked page in its own round trip, so 50k pages take 83 s. The page tree sends every page at once (19 MB at 50k); it needs a windowed tree, which this round didn't build.

### Fan-out: one post to every subscriber of a public container

| subscribers | before | after |
| --- | --- | --- |
| 1,000 | 61 ms (61 µs each) | 60 ms |
| 5,000 | 311 ms (62 µs each) | 295 ms (59 µs each) |
| 10,000 | 618 ms (62 µs each) | 594 ms (59 µs each) |

Each subscriber is its own WebSocket into one relay process. Most of the cost is the core serving the item again per subscriber (`serveSinceWire` with that subscriber's proof). At 59 µs each, one relay process could reach 1M followers in about a minute, and 241M in about four hours. Neither was measured. Unchanged this round; see CORE-FINDINGS.

## What wasn't reached, and why

- **Memory.** The relay keeps everything in memory, at about 13 KB per op (12.9 GB for 1M messages). Trillions of messages, or even one large server's history, can't fit; the core has no on-disk store. 1M was the largest size run. 10M would need about 130 GB. Since Round 17 the relay keeps its ops in the core's disk store: 248 MB at 200,000 messages against 1,256 MB before, though memory still grows with what it serves (DECISIONS-PROVISIONAL Round 17, CORE-FINDINGS 18). The tables above weren't run again.
- **Ranked orders** (hot, top) over a big container are still computed over what a device holds. Windowing them needs a server-side index by score, which doesn't exist. Only time order is windowed.
- **Counts** (likes, replies, followers) are wrong past one fetch (above).
- **Millions of subscribers, or concurrent users,** weren't run. 10,000 sockets in one process was the largest.
- **The windowed list in a browser at 100k+** wasn't run. The click-through drives it on the demo's small channels. The server side of each page was measured at 1M.
- **Deep pages cost O(offset)** in the core's listing: 9 ms to list 100k, 108 ms to list 1M. A cursor in the core would make that logarithmic.
