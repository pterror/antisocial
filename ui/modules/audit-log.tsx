/**
 * What was done in a space by those who keep order in it, as a page of its settings: each deed worded
 * by the first of the composition's rules that fits it, and filtered by who did it and by what it is.
 * Deeds no rule fits aren't shown.
 */
import { createMemo, createSignal, For, Show } from "solid-js";
import type { Json, Key } from "../../client/index.ts";
import { Avatar, Ready, Time } from "../../public/common.tsx";
import { Bad, opt, options } from "../../public/space/options.ts";
import type { Loaded } from "../../public/space/read.ts";
import type { Shown } from "../people.ts";

/** Something that was done. */
export interface Deed {
  id: string;
  /** In ms. */
  at: number;
  by: Shown;
  /** What was done, as the server says it: `renamed`, `sent away`. */
  did: string;
  /** What it was done to, and what that's called now: empty for what's gone, and what has no name. */
  thing: Key | null;
  name: string;
  /** Whether it was removed by whoever had made it. */
  own: boolean;
  /** Whether it was done to the space itself, to something in it, or in one of its channels. */
  on: "space" | "thing" | "channel";
  /** The channel it was done in. */
  channel: string;
  /** What else is said of it, which goes by the deed: the name before, a reason. */
  why: string;
  /** What was done with it is called: the role that was given. */
  other: string;
}

/** In place of the name of what's gone. */
const GONE = "(deleted)";

/** How one kind of deed is worded; `{by}`, `{thing}`, `{other}`, `{channel}` and `{why}` stand for what the deed says. */
export interface Rule {
  /** What the filter knows it by, and what's merged. */
  action: string;
  label: string;
  /** The deeds it's about. */
  did: string[];
  on?: Deed["on"];
  /** Only what was done to somebody else's. */
  others?: boolean;
  /** Only where it was done with something called this: a role by its name. */
  other?: string;
  text: string;
  detail?: string;
}

const ON = ["space", "thing", "channel"] as const;

function rules(v: Json | undefined): Rule[] {
  if (!Array.isArray(v)) throw new Bad("rules must be a list");
  return v.map((r, i) => {
    if (typeof r !== "object" || r === null || Array.isArray(r) || typeof r.action !== "string" || !Array.isArray(r.did) || typeof r.text !== "string") throw new Bad(`rule ${String(i)} needs an action, the deeds it words and its text`);
    const on = ON.find((o) => o === r.on);
    if (r.on !== undefined && on === undefined) throw new Bad(`rule ${String(i)} is on one of ${ON.join(", ")}`);
    return { action: r.action, label: typeof r.label === "string" ? r.label : r.action, did: r.did.filter((d): d is string => typeof d === "string"), text: r.text, ...(on === undefined ? {} : { on }), ...(r.others === true ? { others: true } : {}), ...(typeof r.other === "string" ? { other: r.other } : {}), ...(typeof r.detail === "string" ? { detail: r.detail } : {}) };
  });
}

export const auditLogOptions = options({
  title: opt.text("Audit Log"),
  rules: opt.json<Rule[]>([], rules),
  byUser: opt.text("Filter by User"),
  byAction: opt.text("Filter by Action"),
  all: opt.text("All"),
  empty: opt.text("No logs yet."),
  /** How close together, in ms, deeds of one action by one person on one thing are shown as one. */
  merge: opt.int(5000),
});

export type AuditLogOptions = ReturnType<typeof auditLogOptions.decode>;

export interface AuditLogNeeds {
  /** Newest first. */
  deeds: () => Loaded<readonly Deed[]>;
}

export interface Entry {
  rule: Rule;
  deed: Deed;
}

/** The deeds that some rule words, each run of the same one as its newest. */
export function entriesOf(all: readonly Rule[], deeds: readonly Deed[], merge: number): Entry[] {
  const out: Entry[] = [];
  const last = new Map<string, number>();
  for (const deed of deeds) {
    const rule = all.find((r) => r.did.includes(deed.did) && (r.on === undefined || r.on === deed.on) && (r.other === undefined || r.other === deed.other) && !(r.others === true && deed.own));
    if (rule === undefined) continue;
    const same = JSON.stringify([rule.action, rule.detail, deed.by.id, deed.thing ?? deed.id, deed.channel]);
    const before = last.get(same);
    last.set(same, deed.at);
    if (before === undefined || before - deed.at > merge) out.push({ rule, deed });
  }
  return out;
}

/** A rule's words about a deed, with the names in it marked. */
export function wordsOf(template: string, d: Deed): { text: string; name: boolean }[] {
  const fill: Readonly<Record<string, { text: string; name: boolean }>> = { by: { text: d.by.name, name: true }, thing: { text: d.name === "" ? GONE : d.name, name: d.name !== "" }, channel: { text: d.channel, name: true }, other: { text: d.other === "" ? GONE : d.other, name: d.other !== "" }, why: { text: d.why, name: false } };
  return template.split(/(\{\w+\})/).filter((p) => p !== "").map((p) => fill[p.slice(1, -1)] ?? { text: p, name: false });
}

const Words = (props: { template: string; deed: Deed }) => <For each={wordsOf(props.template, props.deed)}>{(w) => (w.name ? <strong>{w.text}</strong> : w.text)}</For>;

export function AuditLogPage(props: { o: AuditLogOptions; n: AuditLogNeeds }) {
  const { o, n } = props;
  const entries = createMemo(() => { const d = n.deeds(); return d.state === "ready" ? entriesOf(o.rules, d.value, o.merge) : []; });
  const [who, setWho] = createSignal("");
  const [action, setAction] = createSignal("");
  const people = () => [...new Map(entries().map((e) => [e.deed.by.id, e.deed.by.name])).entries()];
  const actions = () => [...new Map(entries().map((e) => [e.rule.action, e.rule.label])).entries()];
  const shown = () => entries().filter((e) => (who() === "" || e.deed.by.id === who()) && (action() === "" || e.rule.action === action()));
  const Filter = (p: { label: string; value: string; set: (v: string) => void; choices: [string, string][] }) => (
    <label class="audit-log-filter">
      <span>{p.label}</span>
      <select value={p.value} onChange={(e) => { p.set(e.currentTarget.value); }}>
        <option value="">{o.all}</option>
        <For each={p.choices}>{([value, label]) => <option value={value}>{label}</option>}</For>
      </select>
    </label>
  );
  return (
    <div class="audit-log">
      <header class="audit-log-head">
        <h1>{o.title}</h1>
        <Filter label={o.byUser} value={who()} set={setWho} choices={people()} />
        <Filter label={o.byAction} value={action()} set={setAction} choices={actions()} />
      </header>
      <Ready load={n.deeds()}>
        {() => (
          <ol class="audit-log-list">
            <For each={shown()} fallback={<li class="audit-log-empty empty">{o.empty}</li>}>
              {({ rule, deed }) => (
                <li class="audit-log-entry" data-action={rule.action}>
                  <Avatar id={deed.by.id} name={deed.by.name} size={32} src={deed.by.picture} />
                  <div class="audit-log-words">
                    <p class="audit-log-text"><Words template={rule.text} deed={deed} /></p>
                    <Show when={rule.detail}>{(d) => <p class="audit-log-detail"><Words template={d()} deed={deed} /></p>}</Show>
                  </div>
                  <span class="audit-log-time">
                    <Time at={deed.at} as="day" />
                  </span>
                </li>
              )}
            </For>
          </ol>
        )}
      </Ready>
    </div>
  );
}
