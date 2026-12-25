/**
 * What texts are about: their tags, their words that say something, and those next to each other.
 * It knows English only, has no stemming (`frog` and `frogs` are two terms) and no parts of speech,
 * so an adjective that two people share is a topic as a noun is.
 */
import type { Key } from "../../client/index.ts";

/** Lower-cased words of letters and digits. */
const tokens = (text: string): string[] => (text.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").match(/[\p{L}\p{N}_]+(?:[.'][\p{L}\p{N}_]+)*/gu) ?? []).map((t) => t.replace(/'/g, ""));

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

/** Its tags without their mark, its terms (words that aren't stopwords, numbers, links or mentions) and its phrases (two terms next to each other in one clause). */
function topicsOf(text: string): { tags: string[]; terms: string[]; phrases: string[] } {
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

/**
 * What several of these are about, by how many people wrote of it, then in how many. A tag counts as
 * soon as anyone uses it, a term or a phrase once more than one person wrote it. A phrase stands in
 * for its words where they were written nowhere else.
 */
export function trending(posts: readonly { by: Key; text: string }[]): Trend[] {
  const found = new Map<string, { by: Set<Key>; posts: number; kind: "tag" | "phrase" | "term" }>();
  for (const p of posts) {
    const t = topicsOf(p.text);
    const seen = [...t.tags.map((x) => [`#${x}`, "tag"] as const), ...t.phrases.map((x) => [x, "phrase"] as const), ...t.terms.map((x) => [x, "term"] as const)];
    for (const [key, kind] of seen) {
      const f = found.get(key) ?? { by: new Set<Key>(), posts: 0, kind };
      f.by.add(p.by);
      f.posts++;
      found.set(key, f);
    }
  }
  const kept = [...found].filter(([, f]) => f.kind === "tag" || f.by.size > 1);
  const phrases = kept.filter(([, f]) => f.kind === "phrase");
  const covered = (word: string, f: { by: Set<Key>; posts: number }) => phrases.some(([p, pf]) => p.split(" ").includes(word) && f.posts <= pf.posts && [...f.by].every((a) => pf.by.has(a)));
  return kept
    .filter(([key, f]) => f.kind !== "term" || !covered(key, f))
    .sort(([a, x], [b, y]) => y.by.size - x.by.size || y.posts - x.posts || (a < b ? -1 : 1))
    .map(([term, f]) => ({ term, posts: f.posts }));
}
