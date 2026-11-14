/**
 * A program that gives members the roles their onboarding answers name, as Discord's server does when
 * a newcomer picks an option. It is a being like any other: it joins a node by an invite a space's
 * admin made (granting it `read` and `admin` on the space, since only an admin may grant a role), and
 * from then on acts only through the node's public HTTP API with a bearer token limited to its being.
 *
 * What it reads and does (src/onboarding.ts has the parts):
 *
 * - the space's onboarding, the newest an admin made;
 * - each member's latest answers, found through the space's `answered` relations and read as an admin
 *   of the space (the answers' readers are the member and the space's admins);
 * - for answers agreeing to the rules where there are some, it grants the member every role their
 *   chosen options name that the space shows as its own role and they don't hold yet. It takes none
 *   away: a role given by hand looks the same as one given from an answer.
 *
 * Trust: as the announcement program's. The node holds the being's key and this program a token, so
 * whoever runs the node can act as it; and it holds `admin`, the only role that may grant, with no way
 * to hold less (HIER, CF10).
 */
import { presentProfile, profile } from "../inputs.ts";
import { answersIn, onboardingIn, roleKeysIn, rolesFor } from "../onboarding.ts";
import { joinByInvite, runPasses } from "./client.ts";

export interface OnboarderOptions {
  /** Where the node answers. */
  base: string;
  /** The node's origin as its pages name it, which a sign-in signs; the base, unless the node is behind another address. */
  origin?: string;
  /** An invite link that grants read and admin on the space. */
  invite: string;
  /** The relation from the space to a member's answers. */
  rel?: string;
  /** The device on the node that holds accounts' beings. */
  device?: string;
  /** Told of every act the core refused, with the place it was meant for. */
  refused?: (where: string, reason: string) => void;
}

export interface Onboarder {
  being: string;
  space: string;
  refusals: { where: string; reason: string }[];
  /** Resolves once no pass is running or asked for. */
  idle: () => Promise<void>;
  stop: () => void;
}

export class OnboarderError extends Error {}

/** The tag its profile shows by its name, as a chat platform marks an app's account. */
const TAG = "APP";

/** Joins the node by the invite and starts giving roles from answers; answers once it has joined. */
export async function startOnboarder(o: OnboarderOptions): Promise<Onboarder> {
  const rel = o.rel ?? "answered";
  const refusals: { where: string; reason: string }[] = [];
  const refused = (where: string, reason: string): void => {
    refusals.push({ where, reason });
    o.refused?.(where, reason);
  };
  const { being, granted, api } = await joinByInvite({ base: o.base, ...(o.origin === undefined ? {} : { origin: o.origin }), invite: o.invite, name: "onboarding", ...(o.device === undefined ? {} : { device: o.device }), label: "onboarding" });
  const space = granted.find((g) => g.startsWith("admin@"))?.slice("admin@".length);
  if (space === undefined) throw new OnboarderError("the invite didn't grant admin on a space");
  const { view, items, things, act, must } = api;
  await must({ do: "fetch", scope: space });
  const me = await view(being, 0);
  if (me.profile?.tag !== TAG) {
    const shown = await must(profile(being, being, { name: "onboarding", tag: TAG }));
    if (shown !== undefined) await must(presentProfile(being, shown));
  }
  /** Answers fetched already; one the relay wouldn't serve yet is asked for again next pass. */
  const held = new Set<string>();

  const pass = async (): Promise<void> => {
    const s = await view(space, 2);
    const its = await items(space, 0);
    const ob = onboardingIn(its, s);
    if (ob?.enabled !== true) return;
    const ids = [...new Set((s.relations ?? []).filter((r) => r.rel === rel).map((r) => r.to.id))];
    for (const id of ids) {
      if (held.has(id)) continue;
      const got = await act({ do: "fetch", scope: id });
      if (got.ok) held.add(id);
      else refused(id, got.reason);
    }
    if (ids.length === 0) return;
    const answers = answersIn(await things(ids, 0), ob.id);
    const known = roleKeysIn(its, s);
    const holds = (who: string) => (s.roles ?? []).find((r) => r.principal.id === who)?.roles ?? [];
    for (const a of answers.values()) {
      for (const role of rolesFor(ob, a, known).filter((r) => !holds(a.by).includes(r))) {
        const out = await act({ do: "grant", scope: space, principal: a.by, role, until: null });
        if (!out.ok) refused(space, out.reason);
      }
    }
  };

  const passes = runPasses(api, pass, (reason) => { refused(space, reason); });

  return {
    being,
    space,
    refusals,
    idle: passes.idle,
    stop: passes.stop,
  };
}

if (import.meta.main) {
  const [base, invite] = process.argv.slice(2);
  if (base === undefined || invite === undefined) {
    console.error("usage: onboarder.ts <node origin> <invite link>");
    process.exit(64);
  }
  const p = await startOnboarder({ base, invite, refused: (where, reason) => { console.warn(`refused in ${where}: ${reason}`); } });
  console.log(`onboarding ${p.space} as ${p.being}`);
}
