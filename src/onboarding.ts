/**
 * Onboarding as parts, read the same way by the page a newcomer answers in and by the program that
 * gives roles from answers (`src/programs/onboarder.ts`):
 *
 * - the space's onboarding: a thing of kind `onboarding` born in the space, made by one of its admins
 *   and written by them alone (`admin@<space>`), with its welcome, its rules, its questions (each
 *   option naming channels and roles, as Discord's do) and its default channels;
 * - a member's answers: a thing of kind `onboarding-answers` they make in the space, read by them and
 *   its admins, naming the onboarding, the options chosen and whether the rules were agreed to. Their
 *   latest counts.
 *
 * Which channels a member sees follows from their own answers (no one grants anything for it). The
 * roles their answers name need a grant, which only an admin may make; a member can't give them to
 * themselves, so a program holding an admin's being makes them, for answers whose options the
 * onboarding offers, and only roles the space shows as its own.
 */
import type { Json } from "./actions.ts";
import type { Thing } from "./views.ts";

export interface OnboardingOption {
  id: string;
  title: string;
  description: string;
  emoji: string;
  channels: string[];
  roles: string[];
}

export interface Prompt {
  id: string;
  title: string;
  /** One option at most, or any number. */
  single: boolean;
  /** Whether an answer is needed to go on. */
  required: boolean;
  /** Asked while joining; otherwise only on the Channels & Roles page. */
  inOnboarding: boolean;
  options: OnboardingOption[];
}

export interface Onboarding {
  id: string;
  enabled: boolean;
  welcome: string;
  rules: string[];
  prompts: Prompt[];
  /** Channels every member sees whatever they answer. */
  defaults: string[];
}

export interface Answers {
  id: string;
  by: string;
  onboarding: string;
  chosen: string[];
  agreed: boolean;
  at: number;
}

export const ONBOARDING = "onboarding";
export const ANSWERS = "onboarding-answers";

type Obj = Record<string, Json>;
const isObj = (v: Json | undefined): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: Json | undefined): string => (typeof v === "string" ? v : "");
const strs = (v: Json | undefined): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const list = <T>(v: Json | undefined, read: (o: Obj) => T | null): T[] => (Array.isArray(v) ? v.flatMap((x) => { const r = isObj(x) ? read(x) : null; return r === null ? [] : [r]; }) : []);

const option = (o: Obj): OnboardingOption | null => (typeof o.id === "string" && typeof o.title === "string" ? { id: o.id, title: o.title, description: str(o.description), emoji: str(o.emoji), channels: strs(o.channels), roles: strs(o.roles) } : null);
const prompt = (o: Obj): Prompt | null => (typeof o.id === "string" && typeof o.title === "string" ? { id: o.id, title: o.title, single: o.single === true, required: o.required === true, inOnboarding: o.inOnboarding !== false, options: list(o.options, option) } : null);

/** Whether `being` made `space` or holds its `admin` role. */
export function isAdmin(space: Thing, being: string | undefined): boolean {
  return being !== undefined && (space.owner?.id === being || (space.roles ?? []).some((r) => r.principal.id === being && r.roles.includes("admin")));
}

/** The space's onboarding among its items: the newest one an admin made. */
export function onboardingIn(items: readonly Thing[], space: Thing): Onboarding | null {
  const made = items.filter((t) => t.kind === ONBOARDING && t.props !== undefined && isAdmin(space, t.owner?.id)).sort((a, b) => (b.at ?? 0) - (a.at ?? 0))[0];
  const p = made?.props;
  if (made === undefined || p === undefined) return null;
  return { id: made.id, enabled: p.enabled === true, welcome: str(p.welcome), rules: strs(p.rules), prompts: list(p.prompts, prompt), defaults: strs(p.defaults) };
}

/** Each member's latest answers to `onboarding`, by member. */
export function answersIn(items: readonly Thing[], onboarding: string): Map<string, Answers> {
  const out = new Map<string, Answers>();
  for (const t of items) {
    const p = t.props;
    const by = t.owner?.id;
    if (t.kind !== ANSWERS || p === undefined || by === undefined || p.onboarding !== onboarding) continue;
    const a: Answers = { id: t.id, by, onboarding, chosen: strs(p.chosen), agreed: p.agreed === true, at: typeof p.at === "number" ? p.at : (t.at ?? 0) };
    const was = out.get(by);
    if (was === undefined || a.at >= was.at) out.set(by, a);
  }
  return out;
}

const chosenOptions = (o: Onboarding, a: Answers | null): OnboardingOption[] => o.prompts.flatMap((p) => p.options.filter((x) => a?.chosen.includes(x.id) === true));

/** The channels a member doesn't see: those some option offers that they didn't choose, and that aren't defaults. */
export function hiddenChannels(o: Onboarding, a: Answers | null): Set<string> {
  const seen = new Set([...o.defaults, ...chosenOptions(o, a).flatMap((x) => x.channels)]);
  return new Set(o.prompts.flatMap((p) => p.options.flatMap((x) => x.channels)).filter((c) => !seen.has(c)));
}

/** The roles a member's answers ask for, of those `known` (the space's own); none until they agree to the rules, where there are any. */
export function rolesFor(o: Onboarding, a: Answers, known: readonly string[]): string[] {
  if (!o.enabled || (o.rules.length > 0 && !a.agreed)) return [];
  return [...new Set(chosenOptions(o, a).flatMap((x) => x.roles))].filter((r) => known.includes(r) && r !== "admin" && r !== "read" && r !== "write");
}

/** The core role names the space shows as its own roles: the `role` of each thing of `kind` an admin made in it. */
export function roleKeysIn(items: readonly Thing[], space: Thing, kind = "role"): string[] {
  return items.flatMap((t) => (t.kind === kind && isAdmin(space, t.owner?.id) && typeof t.props?.role === "string" ? [t.props.role] : []));
}

/** The props of a member's answers, as they make them. */
export function answersProps(o: Onboarding, chosen: readonly string[], agreed: boolean, at: number): Obj {
  return { onboarding: o.id, chosen: [...chosen], agreed, at };
}
