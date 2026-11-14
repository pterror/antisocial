/**
 * Full-text search over what one device holds, as one reader may read it.
 *
 * STAND-IN. This index lives in the prototype, not the core, and stands in until the core has a
 * search index (CORE-FINDINGS 14 has the shape it needs). It is an inverted index of tokens to
 * scopes with secondary indexes by author, kind and container chain, kept per device and updated on
 * change by re-reading only scopes whose heads moved. Finding which scopes moved still walks every
 * held scope's heads, and container chains are re-derived when the set of held scopes changes: both
 * O(held) per change, which the core avoids by indexing ops as they arrive.
 *
 * Read rights are the core's: every hit is checked with `canRead` for the reader at query time, so a
 * revoked or expired grant drops a hit at once. Nothing here is ever sent to anyone but the reader.
 */
import type { Identity, State } from "./core.ts";
import type { Device } from "./device.ts";
import { presents, targets } from "./views.ts";
import { blockOf } from "./blocks.ts";

type Json = State["props"][string];

export type Has = "link" | "image" | "embed";
export type SearchSort = "relevance" | "newest" | "oldest" | "top";

export interface SearchFilters {
  /** Authors, by being id. */
  from?: string[];
  /** Containers a hit must be inside, at any depth (a channel, a server, a community, a vault). */
  in?: string[];
  has?: Has[];
  /** Beings mentioned by `@handle` in the text, by being id. */
  mentions?: string[];
  kinds?: string[];
  /** Kinds of the place a hit is directly in (a post in someone's `posts`, not a reply under it). */
  places?: string[];
  /** Made before / after, ms since the epoch. */
  before?: number;
  after?: number;
}

export interface SearchQuery {
  text: string;
  filters: SearchFilters;
  sort: SearchSort;
  n: number;
  /** Opaque: the `next` of the page before. */
  cursor?: string;
}

export interface SearchHit {
  id: string;
  kind: string;
  /** The containers it's in, nearest first, as far as this device holds them. */
  within: { id: string; kind: string }[];
  /** A line of its text around the first match. */
  snippet: string;
  score: number;
  at: number;
}

export interface SearchAnswer {
  hits: SearchHit[];
  next: string | null;
}

interface Doc {
  id: string;
  kind: string;
  owner: string;
  at: number;
  text: string;
  tokens: Map<string, number>;
  has: Set<Has>;
  mentions: Set<string>;
  heads: string;
}

/** Lower-cased words of letters and digits; `@handle` and `#tag` count as words without their mark. */
export function tokens(text: string): string[] {
  return (text.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").match(/[\p{L}\p{N}_]+(?:[.'][\p{L}\p{N}_]+)*/gu) ?? []).map((t) => t.replace(/'/g, ""));
}

const str = (v: Json | undefined): string => (typeof v === "string" ? v : "");

/** Every text field a kind is found by; a block by its words, whatever its type. */
function textOf(s: State): string {
  const p = s.props;
  return [str(p.name), str(p.title), s.kind === "block" ? blockOf(p).text : str(p.text), str(p.topic), str(p.bio), str(p.handle), str(p.body)].filter((x) => x !== "").join("\n");
}

const LINK = /https?:\/\/|\]\(/;

class Index {
  private docs = new Map<string, Doc>();
  private postings = new Map<string, Set<string>>();
  private byOwner = new Map<string, Set<string>>();
  private byKind = new Map<string, Set<string>>();
  private byHas = new Map<Has, Set<string>>();
  /** Sorted vocabulary, for the last word typed as a prefix; rebuilt lazily after words are added. */
  private vocab: string[] | null = null;
  /** Each scope's container, from items born in it or placed in it. */
  private parent = new Map<string, string>();
  private children = new Map<string, Set<string>>();
  private heldCount = -1;
  private handles = new Map<string, string>();
  private handleOf = new Map<string, string>();
  private dirty = true;

  constructor(private readonly device: Device) {
    device.onChange(() => {
      this.dirty = true;
    });
  }

  private add<K>(m: Map<K, Set<string>>, k: K, id: string): void {
    let set = m.get(k);
    if (!set) m.set(k, (set = new Set()));
    set.add(id);
  }

  private remove(id: string): void {
    const d = this.docs.get(id);
    if (!d) return;
    for (const t of d.tokens.keys()) this.postings.get(t)?.delete(id);
    this.byOwner.get(d.owner)?.delete(id);
    this.byKind.get(d.kind)?.delete(id);
    for (const h of d.has) this.byHas.get(h)?.delete(id);
    this.docs.delete(id);
  }

  /** A being is found by the profiles it presents for everywhere, so their heads are part of its own. */
  private shownBy(s: State): State[] {
    if (s.kind !== "being") return [];
    return targets(this.device, s.id, "presents").flatMap((id) => {
      const p = this.device.world.state(id);
      return p?.kind === "profile" && p.ready && typeof p.props.for !== "string" && presents(this.device, s.id, id) ? [p] : [];
    });
  }

  private put(s: State, heads: string): void {
    this.remove(s.id);
    const shown = this.shownBy(s);
    const text = [textOf(s), ...shown.map(textOf)].join("\n");
    const counts = new Map<string, number>();
    for (const t of tokens(text)) counts.set(t, (counts.get(t) ?? 0) + 1);
    const has = new Set<Has>();
    if (LINK.test(text)) has.add("link");
    if (s.props.image !== undefined) has.add("image");
    if (s.relations.some((r) => r.rel === "contains")) has.add("embed");
    const mentions = new Set(mentionWords(text));
    const doc: Doc = { id: s.id, kind: s.kind, owner: s.owner, at: s.history[0]?.at ?? 0, text, tokens: counts, has, mentions, heads };
    this.docs.set(s.id, doc);
    for (const t of counts.keys()) {
      if (!this.postings.has(t)) this.vocab = null;
      this.add(this.postings, t, s.id);
    }
    this.add(this.byOwner, s.owner, s.id);
    this.add(this.byKind, s.kind, s.id);
    for (const h of has) this.add(this.byHas, h, s.id);
    const handle = shown.map((p) => p.props.handle).find((h): h is string => typeof h === "string" && h !== "");
    if (handle !== undefined) {
      this.handles.set(handle.toLowerCase(), s.id);
      this.handleOf.set(s.id, handle.toLowerCase());
    }
  }

  /** Brings the index up to what the device holds now. */
  refresh(): void {
    if (!this.dirty) return;
    this.dirty = false;
    const world = this.device.world;
    const held = world.heldScopes();
    const live = new Set<string>();
    for (const id of held) {
      if (this.device.refusedHere.has(id)) continue;
      const s = world.state(id);
      if (!s?.ready || s.kind === "mark" || s.kind === "profile") continue;
      live.add(id);
      const heads = [id, ...this.shownBy(s).map((p) => p.id)].map((x) => world.heads(x).join(",")).join(";");
      if (this.docs.get(id)?.heads !== heads) this.put(s, heads);
    }
    for (const id of [...this.docs.keys()]) if (!live.has(id)) this.remove(id);
    if (held.length !== this.heldCount) {
      this.heldCount = held.length;
      this.parent.clear();
      this.children.clear();
      for (const c of held) {
        const s = world.state(c);
        if (!s) continue;
        const inside = [...world.newestIn(c, 1000), ...s.relations.filter((r) => r.rel === "contains").map((r) => r.to)];
        for (const i of inside) {
          if (i === c || this.parent.has(i)) continue;
          this.parent.set(i, c);
          this.add(this.children, c, i);
        }
      }
    }
  }

  private within(id: string): string[] {
    const out: string[] = [];
    for (let at = this.parent.get(id); at !== undefined && !out.includes(at); at = this.parent.get(at)) out.push(at);
    return out;
  }

  /** Everything inside `root` at any depth. */
  private inside(root: string): Set<string> {
    const out = new Set<string>();
    const queue = [root];
    for (let c = queue.pop(); c !== undefined; c = queue.pop()) {
      for (const k of this.children.get(c) ?? []) {
        if (out.has(k)) continue;
        out.add(k);
        queue.push(k);
      }
    }
    return out;
  }

  private withPrefix(p: string): Set<string> {
    this.vocab ??= [...this.postings.keys()].sort();
    const v = this.vocab;
    let lo = 0;
    let hi = v.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((v[mid] ?? "") < p) lo = mid + 1;
      else hi = mid;
    }
    const out = new Set<string>();
    for (let i = lo; i < v.length && (v[i] ?? "").startsWith(p); i++) for (const id of this.postings.get(v[i] ?? "") ?? []) out.add(id);
    return out;
  }

  /** What `owner` made, of what the index holds (not marks or profiles). */
  ownedBy(owner: string): string[] {
    this.refresh();
    return [...(this.byOwner.get(owner) ?? [])];
  }

  /** Everything that mentions anything (`@word`), with the words, lower-cased; the reader's rights are the caller's to check. */
  mentioning(): { id: string; words: string[] }[] {
    this.refresh();
    return [...this.docs.values()].filter((d) => d.mentions.size > 0).map((d) => ({ id: d.id, words: [...d.mentions] }));
  }

  /** The containers an item is in, nearest first, as far as this device holds them. */
  chain(id: string): string[] {
    this.refresh();
    return this.within(id);
  }

  search(reader: Identity, q: SearchQuery, score: (id: string) => number): SearchAnswer {
    this.refresh();
    const words = tokens(q.text);
    const sets: Set<string>[] = [];
    words.forEach((w, i) => {
      // The last word may still be being typed.
      sets.push(i === words.length - 1 && !/\s$/.test(q.text) ? this.withPrefix(w) : (this.postings.get(w) ?? new Set()));
    });
    const f = q.filters;
    const union = (lists: (Set<string> | undefined)[]) => {
      const out = new Set<string>();
      for (const l of lists) for (const id of l ?? []) out.add(id);
      return out;
    };
    if (f.from !== undefined) sets.push(union(f.from.map((b) => this.byOwner.get(b))));
    if (f.kinds !== undefined) sets.push(union(f.kinds.map((k) => this.byKind.get(k))));
    for (const h of f.has ?? []) sets.push(this.byHas.get(h) ?? new Set());
    if (f.in !== undefined) sets.push(union(f.in.map((c) => this.inside(c))));
    if (f.mentions !== undefined) sets.push(union(f.mentions.map((b) => this.postings.get(this.handleOf.get(b) ?? ""))));
    if (sets.length === 0) return { hits: [], next: null };
    sets.sort((a, b) => a.size - b.size);
    const [first, ...rest] = sets;
    const mentioned = f.mentions === undefined ? null : new Set(f.mentions);
    const proof = this.device.world.proveSession(reader.key);
    const hits: SearchHit[] = [];
    for (const id of first ?? []) {
      if (!rest.every((s) => s.has(id))) continue;
      const d = this.docs.get(id);
      if (!d) continue;
      if (f.has !== undefined && !f.has.every((h) => d.has.has(h))) continue;
      if (f.places !== undefined && !f.places.includes(this.device.world.state(this.parent.get(id) ?? "")?.kind ?? "")) continue;
      if (f.before !== undefined && d.at >= f.before) continue;
      if (f.after !== undefined && d.at <= f.after) continue;
      if (mentioned !== null && ![...d.mentions].some((h) => mentioned.has(this.handles.get(h) ?? ""))) continue;
      if (!this.device.world.canRead(id, proof) || this.device.world.belongsIn(id) === false) continue;
      const tf = words.reduce((n, w) => n + (d.tokens.get(w) ?? 1), 0);
      const days = Math.max(0, (Date.now() - d.at) / 86_400_000);
      const rank = q.sort === "top" ? score(id) : q.sort === "relevance" ? tf / (1 + Math.log1p(d.tokens.size)) + 1 / (1 + days) : d.at;
      hits.push({ id, kind: d.kind, within: this.within(id).map((c) => ({ id: c, kind: this.device.world.state(c)?.kind ?? "" })), snippet: snippet(d.text, words), score: rank, at: d.at });
    }
    const dir = q.sort === "oldest" ? 1 : -1;
    hits.sort((a, b) => (a.score - b.score) * dir || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const after = q.cursor === undefined ? null : decodeCursor(q.cursor);
    const start = after === null ? 0 : hits.findIndex((h) => (h.score - after.score) * dir > 0 || (h.score === after.score && h.id > after.id));
    const page = start < 0 ? [] : hits.slice(start, start + q.n);
    const last = page[page.length - 1];
    const more = start >= 0 && start + q.n < hits.length;
    return { hits: page, next: more && last ? encodeCursor(last) : null };
  }

  /**
   * What many people are writing about lately, as `reader` reads it: the topics (`topicsOf`) of
   * posts made since `since` (ms). A tag is a topic as soon as anyone uses it; a term or a phrase
   * only once more than one author wrote it. A phrase stands in for its words where they were written
   * nowhere else. Ranked by how many authors, then how many posts.
   */
  trends(reader: Identity, since: number, n: number): Trend[] {
    this.refresh();
    const proof = this.device.world.proveSession(reader.key);
    const found = new Map<string, { authors: Set<string>; posts: number; kind: "tag" | "phrase" | "term" }>();
    for (const d of this.byKind.get("message") ?? []) {
      const doc = this.docs.get(d);
      if (doc === undefined || doc.at < since) continue;
      if (!this.device.world.canRead(d, proof) || this.device.world.belongsIn(d) === false) continue;
      const t = topicsOf(doc.text);
      const seen = [...t.tags.map((x) => [`#${x}`, "tag"] as const), ...t.phrases.map((x) => [x, "phrase"] as const), ...t.terms.map((x) => [x, "term"] as const)];
      for (const [key, kind] of seen) {
        const f = found.get(key) ?? { authors: new Set<string>(), posts: 0, kind };
        f.authors.add(doc.owner);
        f.posts++;
        found.set(key, f);
      }
    }
    const kept = [...found].filter(([, f]) => f.kind === "tag" || f.authors.size > 1);
    const phrases = kept.filter(([, f]) => f.kind === "phrase");
    const covered = (word: string, f: { authors: Set<string>; posts: number }) => phrases.some(([p, pf]) => p.split(" ").includes(word) && f.posts <= pf.posts && [...f.authors].every((a) => pf.authors.has(a)));
    return kept
      .filter(([key, f]) => f.kind !== "term" || !covered(key, f))
      .sort(([a, x], [b, y]) => y.authors.size - x.authors.size || y.posts - x.posts || (a < b ? -1 : 1))
      .slice(0, n)
      .map(([term, f]) => ({ term, posts: f.posts }));
  }
}

function snippet(text: string, words: string[]): string {
  const line = text.split("\n").find((l) => words.some((w) => l.toLowerCase().includes(w))) ?? text.split("\n")[0] ?? "";
  const lower = line.toLowerCase();
  const at = Math.max(0, Math.min(...words.map((w) => lower.indexOf(w)).filter((i) => i >= 0), line.length));
  const from = Math.max(0, at - 60);
  const cut = line.slice(from, from + 180);
  return `${from > 0 ? "…" : ""}${cut}${from + 180 < line.length ? "…" : ""}`;
}

const encodeCursor = (h: SearchHit): string => btoa(JSON.stringify([h.score, h.id]));

function decodeCursor(c: string): { score: number; id: string } | null {
  try {
    const v: unknown = JSON.parse(atob(c));
    if (Array.isArray(v) && typeof v[0] === "number" && typeof v[1] === "string") return { score: v[0], id: v[1] };
  } catch {
    // an unreadable cursor reads as the first page
  }
  return null;
}

const indexes = new WeakMap<Device, Index>();

/**
 * Words that never make a topic on their own, as `tokens` writes them (lower case, apostrophes
 * dropped): the Snowball English stopword list (snowballstem.org/algorithms/english/stop.txt) with
 * its contractions, less those that are words of their own once their apostrophe goes (he'd, she'll,
 * I'll), then number words, then the commonest verbs, hedges, intensifiers and chat
 * fillers, which carry how something is said and not what it's about.
 */
const STOPWORDS = new Set(
  [
    "i me my myself we our ours ourselves you your yours yourself yourselves he him his himself she her hers herself it its itself they them their theirs themselves",
    "what which who whom this that these those am is are was were be been being have has had having do does did doing would should could ought",
    "im youre hes shes its were theyre ive youve weve theyve youd theyd youll well theyll",
    "isnt arent wasnt werent hasnt havent hadnt doesnt dont didnt wont wouldnt shant shouldnt cant cannot couldnt mustnt",
    "lets thats whos whats heres theres whens wheres whys hows",
    "a an the and but if or because as until while of at by for with about against between into through during before after above below to from up down in out on off over under",
    "again further then once here there when where why how all any both each few more most other some such no nor not only own same so than too very",
    "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty thirty forty fifty hundred thousand million first second third",
    "can could will shall may might must ask asks asked asking put puts move moves moved call calls called stay stays stayed bring brings brought",
    "get got gets getting go goes going went gone make makes made making know knows knew think thinks thought see sees saw seen say says said want wants wanted come came take took give gave look looks tell told feel felt let use used try tried need needs keep kept",
    "just also really actually basically literally genuinely honestly seriously totally definitely probably maybe perhaps quite pretty rather still even ever never always already almost enough much many lot lots",
    "thing things stuff something anything nothing everything someone anyone everyone way ways bit kind sort",
    "yes yeah yep nope no ok okay oh ah um uh lol lmao omg haha anyway anyways like gonna wanna gotta kinda sorta",
    "now today tonight tomorrow yesterday soon later time times new old good great nice bad best better",
  ].flatMap((line) => line.split(" ")),
);

/** Shorter words are too ambiguous to be a topic by themselves; a tag of any length still is. */
const SHORTEST = 3;

const CLAUSE = /[.!?,;:()[\]{}"“”…\n—–]+|\s-\s/u;
const URL_OR_MENTION = /https?:\/\/\S+|@[\w.]+|#[\p{L}\p{N}_]+/gu;

/**
 * The topics a piece of text is about, as the trends stand-in sees them: its tags (`#word`, without
 * the mark), its terms (words that aren't stopwords, numbers, links or mentions) and its phrases
 * (two terms written next to each other in one clause, a stopword or punctuation breaking them).
 *
 * STAND-IN, with the rest of this file, until the core's index (CF14) can answer topics: it knows
 * English only, has no stemming (`frog` and `frogs` are two terms) and no parts of speech, so an
 * adjective that two people share is a topic as a noun is.
 */
export function topicsOf(text: string): { tags: string[]; terms: string[]; phrases: string[] } {
  const tags = [...new Set((text.match(/#[\p{L}\p{N}_]+/gu) ?? []).map((t) => t.slice(1).toLowerCase()))];
  const terms = new Set<string>();
  const phrases = new Set<string>();
  for (const clause of text.replace(URL_OR_MENTION, " | ").split(CLAUSE)) {
    for (const part of clause.split("|")) {
      let before: string | null = null;
      for (const w of tokens(part)) {
        const topical = w.length >= SHORTEST && !STOPWORDS.has(w) && /\p{L}/u.test(w);
        if (!topical) {
          before = null;
          continue;
        }
        terms.add(w);
        if (before !== null) phrases.add(`${before} ${w}`);
        before = w;
      }
    }
  }
  return { tags, terms: [...terms], phrases: [...phrases] };
}

export interface Trend {
  term: string;
  posts: number;
}

function indexOf(device: Device): Index {
  let index = indexes.get(device);
  if (!index) indexes.set(device, (index = new Index(device)));
  return index;
}

/** What many people are writing about since `since`, as `reader` reads it. */
export function trends(device: Device, reader: Identity, since: number, n: number): Trend[] {
  return indexOf(device).trends(reader, since, n);
}

/** The stand-in index's answers the notifications stand-in reads (src/notifications.ts): what a being made, what mentions given words, and an item's containers. */
/** The words a text mentions (`@word`), lower-cased, without their `@`. */
export const mentionWords = (text: string): string[] => (text.match(/@([\w.]+)/g) ?? []).map((m) => m.slice(1).toLowerCase());

export function indexed(device: Device): { ownedBy: (owner: string) => string[]; mentioning: () => { id: string; words: string[] }[]; chain: (id: string) => string[] } {
  const index = indexOf(device);
  return { ownedBy: (o) => index.ownedBy(o), mentioning: () => index.mentioning(), chain: (id) => index.chain(id) };
}

/** Searches what `device` holds, as `reader`. `score` gives an item's tally for the `top` sort. */
export function search(device: Device, reader: Identity, q: SearchQuery, score: (id: string) => number): SearchAnswer {
  let index = indexes.get(device);
  if (!index) indexes.set(device, (index = new Index(device)));
  return index.search(reader, q, score);
}
