/**
 * A space's audit log: its history read another way, never a log kept beside it. Each entry is an op
 * on the space or on a thing in it (src/views.ts `audit`), worded by the first rule that matches it
 * (the composition's: a platform's words for what happened), filtered by who did it and by action.
 * Ops no rule matches aren't shown. Rules are data: an op's verb, where it was (the space itself or
 * a thing in it, and its kind), and what it names (a prop, a role, a relation, a ban).
 *
 * Entries of one action by one person on one target close together are one entry, and an action
 * may cover others at the same moment (a ban covers the kick it's made with), as platforms merge
 * them. The space's settings draw it (`auditLogSection`).
 */
import { createMemo, createSignal, For, Show, type JSX } from "solid-js";
import type { Json } from "../../../src/actions.ts";
import type { AuditEntry } from "../../../src/views.ts";
import { Avatar, Time } from "../../common.tsx";
import { Bad, opt, options, type Obj } from "../options.ts";
import { createRead, readyValue } from "../read.ts";

type Match = string | string[];

/** How one kind of op is worded; `{by}`, `{target}` (whom or what it names), `{scope}` (what it was on), `{role}`, `{prop}`, `{value}`, `{from}`, `{name}`, `{time}` (the value as a time). */
export interface Rule {
  /** What the filter calls it, and what entries of it merge and cover by. */
  action: string;
  label: string;
  verb: string;
  /** Only ops on the space itself, or only on things in it. */
  on?: "space" | "thing";
  kind?: Match;
  prop?: Match;
  role?: Match;
  rel?: Match;
  deny?: boolean;
  text: string;
  detail?: string;
  /** Actions this one takes the place of when both come from one person on one target together. */
  covers?: string[];
}

const match = (v: Json | undefined): Match | undefined => (typeof v === "string" ? v : Array.isArray(v) && v.every((x) => typeof x === "string") ? v : undefined);

function rules(v: Json | undefined): Rule[] {
  if (!Array.isArray(v)) throw new Bad("rules must be a list");
  return v.map((r, i) => {
    if (typeof r !== "object" || r === null || Array.isArray(r) || typeof r.action !== "string" || typeof r.verb !== "string" || typeof r.text !== "string") throw new Bad(`rule ${String(i)} needs an action, a verb and its text`);
    const out: Rule = { action: r.action, label: typeof r.label === "string" ? r.label : r.action, verb: r.verb, text: r.text };
    if (r.on === "space" || r.on === "thing") out.on = r.on;
    for (const k of ["kind", "prop", "role", "rel"] as const) {
      const m = match(r[k]);
      if (m !== undefined) out[k] = m;
    }
    if (typeof r.deny === "boolean") out.deny = r.deny;
    if (typeof r.detail === "string") out.detail = r.detail;
    if (Array.isArray(r.covers)) out.covers = r.covers.filter((c): c is string => typeof c === "string");
    return out;
  });
}

const names = (v: Json | undefined): Record<string, string> => (typeof v === "object" && v !== null && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === "string")) : {});

export const auditLogOptions = options({
  title: opt.text("Audit Log"),
  rules: opt.json<Rule[]>([], rules),
  /** Role names as the space calls them. */
  roles: opt.json<Record<string, string>>({ mod: "Moderator" }, names),
  byUser: opt.text("Filter by User"),
  byAction: opt.text("Filter by Action"),
  all: opt.text("All"),
  empty: opt.text("No logs yet."),
  /** How close together, in ms, entries of one action by one person on one target are one entry. */
  merge: opt.int(5000),
  n: opt.int(200),
});

export type AuditLogOptions = ReturnType<typeof auditLogOptions.decode>;
export const decodeAuditLog = (o: Obj): AuditLogOptions => auditLogOptions.decode(o);

export interface AuditLogNeeds {
  changes: (listener: () => void) => () => void;
  /** The space's history, newest first, as the viewer may read it. */
  audit: (space: string, n: number) => Promise<AuditEntry[]>;
  space: () => string;
  icon: (meaning: string, label?: string) => JSX.Element;
}

const within = (m: Match | undefined, v: string | undefined) => m === undefined || (v !== undefined && (typeof m === "string" ? m === v : m.includes(v)));

export const ruleFor = (all: readonly Rule[], e: AuditEntry): Rule | undefined =>
  all.find((r) => r.verb === e.verb && (r.on === undefined || (r.on === "space") === e.scope.space) && within(r.kind, e.scope.kind) && within(r.prop, e.prop) && within(r.role, e.role) && within(r.rel, e.rel) && (r.deny === undefined || r.deny === (e.deny === true)));

export interface Row {
  rule: Rule;
  entry: AuditEntry;
}

const targetOf = (e: AuditEntry): string => e.principal?.id ?? e.to?.id ?? "";

/** The entries a rule words, newest first, merged and covered as the rules say. */
export function rowsOf(all: readonly Rule[], entries: readonly AuditEntry[], merge: number): Row[] {
  const worded = entries.flatMap((entry) => {
    const rule = ruleFor(all, entry);
    return rule === undefined ? [] : [{ rule, entry }];
  });
  const near = (a: Row, b: Row) => a.entry.by.id === b.entry.by.id && targetOf(a.entry) === targetOf(b.entry) && a.entry.scope.id === b.entry.scope.id && Math.abs(a.entry.at - b.entry.at) <= merge;
  const out: Row[] = [];
  for (const r of worded) {
    if (worded.some((o) => o !== r && (o.rule.covers ?? []).includes(r.rule.action) && near(o, r))) continue;
    if (out.some((o) => o.rule.action === r.rule.action && near(o, r))) continue;
    out.push(r);
  }
  return out;
}

const shown = (v: Json | undefined): string => (v === undefined || v === null ? "nothing" : typeof v === "string" ? (v === "" ? "nothing" : v) : JSON.stringify(v));

/** A template's words, with the names in it marked to be drawn bold. */
export function words(template: string, e: AuditEntry, roles: Readonly<Record<string, string>>): { text: string; name: boolean }[] {
  const fill: Record<string, () => { text: string; name: boolean }> = {
    by: () => ({ text: e.by.name, name: true }),
    target: () => ({ text: e.principal?.name ?? e.to?.name ?? "", name: true }),
    scope: () => ({ text: e.scope.name, name: true }),
    role: () => ({ text: e.role === undefined ? "" : (roles[e.role] ?? e.role), name: true }),
    prop: () => ({ text: e.prop ?? "", name: false }),
    value: () => ({ text: shown(e.value), name: false }),
    from: () => ({ text: shown(e.from), name: false }),
    name: () => ({ text: e.name ?? "", name: false }),
    time: () => ({ text: typeof e.value === "number" ? new Date(e.value).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : shown(e.value), name: false }),
  };
  return template.split(/(\{\w+\})/).filter((p) => p !== "").map((p) => fill[p.slice(1, -1)]?.() ?? { text: p, name: false });
}

/** Draws nothing of its own: its entry in a composition carries the options the space's settings draw it with. */
export function auditLog() {
  return {};
}

/** The space's audit log, as its settings draw it. */
export function auditLogSection(o: AuditLogOptions, n: AuditLogNeeds): () => JSX.Element {
  return () => <Log o={o} n={n} />;
}

function Log(props: { o: AuditLogOptions; n: AuditLogNeeds }) {
  const { o, n } = props;
  const loaded = createRead(n.changes, n.audit, () => [n.space(), o.n]);
  const rows = createMemo(() => rowsOf(o.rules, readyValue(loaded()) ?? [], o.merge));
  const [who, setWho] = createSignal("");
  const [action, setAction] = createSignal("");
  const people = () => [...new Map(rows().map((r) => [r.entry.by.id, r.entry.by.name])).entries()];
  const actions = () => [...new Map(rows().map((r) => [r.rule.action, r.rule.label])).entries()];
  const filtered = () => rows().filter((r) => (who() === "" || r.entry.by.id === who()) && (action() === "" || r.rule.action === action()));
  const Words = (p: { template: string; entry: AuditEntry }) => (
    <For each={words(p.template, p.entry, o.roles)}>{(w) => (w.name ? <strong>{w.text}</strong> : w.text)}</For>
  );
  return (
    <div class="audit-log">
      <header class="audit-log-head">
        <h1>{o.title}</h1>
        <label class="audit-log-filter">
          <span>{o.byUser}</span>
          <select value={who()} onChange={(e) => setWho(e.currentTarget.value)}>
            <option value="">{o.all}</option>
            <For each={people()}>{([id, name]) => <option value={id}>{name}</option>}</For>
          </select>
        </label>
        <label class="audit-log-filter">
          <span>{o.byAction}</span>
          <select value={action()} onChange={(e) => setAction(e.currentTarget.value)}>
            <option value="">{o.all}</option>
            <For each={actions()}>{([id, label]) => <option value={id}>{label}</option>}</For>
          </select>
        </label>
      </header>
      <Show when={readyValue(loaded()) !== null} fallback={<span class="loading" />}>
        <ol class="audit-log-list">
          <For each={filtered()} fallback={<li class="audit-log-empty empty">{o.empty}</li>}>
            {(r) => (
              <li class="audit-log-entry" data-action={r.rule.action}>
                <Avatar id={r.entry.by.id} name={r.entry.by.name} size={32} />
                <div class="audit-log-words">
                  <p class="audit-log-text">
                    <Words template={r.rule.text} entry={r.entry} />
                    <Show when={r.entry.via}>{(v) => <span class="audit-log-via"> (via {v().name})</span>}</Show>
                  </p>
                  <Show when={r.rule.detail}>{(d) => <p class="audit-log-detail"><Words template={d()} entry={r.entry} /></p>}</Show>
                </div>
                <span class="audit-log-time">
                  <Time at={r.entry.at} as="day" />
                </span>
              </li>
            )}
          </For>
        </ol>
      </Show>
    </div>
  );
}
