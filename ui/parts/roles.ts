/** The space's roles, and who is in it. */
import { createMemo, type Accessor } from "solid-js";
import type { Key, Row } from "../../client/index.ts";
import { shared } from "../compose.tsx";
import { called } from "../item.ts";
import { createView, type Live } from "../live.ts";

export interface Role {
  id: Key;
  name: string;
  /** Lowest is highest. */
  rank: number;
  color: string | null;
  /** Its members are listed under it. */
  apart: boolean;
  mentionable: boolean;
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

/** How many of a place's people, and of its things while looking for roles, are asked for: the server gives fewer if its own limit is lower. */
const MOST = 1000;

/** Things of the space itself, its roles among them: what a community has that isn't a channel's. */
export const thingsHere = shared((app): Live<Row> => createView<Row>(app.client, () => (app.space.item?.is?.community === undefined ? null : { view: "place", args: { place: app.space.thing, count: MOST } })));

export const rolesHere = shared((app, of): Accessor<readonly Role[]> => {
  const things = thingsHere(app, of);
  return createMemo(() => things.rows().flatMap((r): Role[] => {
    const role = r.item?.is?.role;
    return role === undefined ? [] : [{ id: r.thing, name: called(r.item), rank: Number(role.rank ?? 0), color: typeof role.color === "string" ? role.color : null, apart: role.apart === true, mentionable: role.mentionable === true }];
  }).sort((a, b) => a.rank - b.rank));
});

export const membersHere = shared((app): Live<Member> => createView<Member>(app.client, () => (app.space.item?.is?.community === undefined ? null : { view: "members", args: { place: app.space.thing, count: MOST } })));

/** The color a person's name has in the space, by their role. */
export const colorOf = shared((app, of) => {
  const members = membersHere(app, of);
  return (person: Key): string | null => members.row(person)?.color ?? null;
});
