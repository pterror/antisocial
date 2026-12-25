/** The space's roles, and who is in it. */
import { createMemo, mapArray, type Accessor } from "solid-js";
import type { Key } from "../../client/index.ts";
import { shared, type App, type Of } from "../compose.tsx";
import { createView, type Live } from "../live.ts";

/** As `roles` has it, highest first. */
export interface Role {
  role: Key;
  name: string;
  /** Lowest is highest. */
  rank: number;
  color: string | null;
  /** Its members are listed under it. */
  apart: boolean;
  mentionable: boolean;
  /** How many have it by name. */
  people: number;
  /** Whether the viewer has it. */
  mine: boolean;
  /** What it lets its members do in the space. */
  acts: readonly string[];
}

/** As `members` has it: the role is the highest they have. */
export interface Member {
  person: Key;
  name: string;
  since: string;
  role: Key | null;
  rank: number | null;
  color: string | null;
  doing: string | null;
}

/** How many of a place's people are asked for: the server gives fewer if its own limit is lower. */
const MOST = 1000;

export const rolesHere = shared((app): Live<Role> => createView<Role>(app.client, () => (app.space.item?.is?.community === undefined ? null : { view: "roles", args: { place: app.space.thing } })));

export const membersHere = shared((app): Live<Member> => createView<Member>(app.client, () => (app.space.item?.is?.community === undefined ? null : { view: "members", args: { place: app.space.thing, count: MOST } })));

/** The color a person's name has in the space, by their role. */
export const colorOf = shared((app, of) => {
  const members = membersHere(app, of);
  return (person: Key): string | null => members.row(person)?.color ?? null;
});

/** Who has a role by name. */
export function createHolders(app: App, role: () => Key): Accessor<readonly Key[]> {
  const live = createView<{ person: Key }>(app.client, () => ({ view: "facts", args: { thing: role(), fact: "member", count: MOST } }));
  return createMemo(() => live.rows().map((r) => r.person));
}

/** The space's roles that somebody has, highest first. No view says that, so each role is asked who has it. */
export function createRolesOf(app: App, of: Of, person: () => Key): Accessor<readonly Role[]> {
  const roles = rolesHere(app, of);
  const each = mapArray(() => roles.rows().map((r) => r.role), (role) => {
    const holders = createHolders(app, () => role);
    return () => (holders().includes(person()) ? roles.row(role) : undefined);
  });
  return createMemo(() => each().flatMap((r) => r() ?? []));
}
