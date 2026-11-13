/** Who holds roles in the space, grouped by the named roles. */
import { beingsIn, type Thing } from "../../things.ts";
import { Avatar, href } from "../../common.tsx";
import { get, type Obj } from "../options.ts";

export interface MembersOptions {
  roles: string[];
}

export const decodeMembers = (o: Obj): MembersOptions => ({ roles: get.strs(o, "roles", []) });

export interface MembersNeeds {
  space: () => Thing;
}

export function members(o: MembersOptions, n: MembersNeeds) {
  return { space: [{ region: "aside" as const, draw: () => <Members o={o} n={n} /> }] };
}

function Members(props: { o: MembersOptions; n: MembersNeeds }) {
  const holders = beingsIn(props.n.space());
  const roles = props.o.roles;
  const groups: [string, typeof holders][] = [
    ...roles.map((r): [string, typeof holders] => [r, holders.filter((h) => h.roles.includes(r))]),
    ["member", holders.filter((h) => !h.roles.some((r) => roles.includes(r)))],
  ];
  return (
    <aside class="members" aria-label="Members">
      {groups.map(([role, list]) =>
        list.length === 0 ? null : (
          <section key={role} class="members-group" data-role={role}>
            <h2 class="members-label">
              {role === "mod" ? "Moderators" : role === "member" ? "Members" : role} <span class="members-count">{list.length}</span>
            </h2>
            <ul>
              {list.map((m) => (
                <li key={m.id}>
                  <a class="member" href={href("profile", m.id)}>
                    <Avatar id={m.id} name={m.name} size={28} />
                    <span class="member-name">{m.name}</span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ),
      )}
    </aside>
  );
}
