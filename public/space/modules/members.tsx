/**
 * Who holds roles in a space, grouped by the roles listed apart (the space's own, as the wiring hands
 * them, then the options' names), each member once, under the first group they belong to. Opening a
 * member shows them. Where the wiring hands each person's status, the groups hold only those online,
 * and everyone else is under Online and Offline, each with its count.
 */
import { For, Show } from "solid-js";
import { beingsIn, type Thing } from "../../things.ts";
import { Avatar } from "../../common.tsx";
import { opt, options, type Obj } from "../options.ts";
import { fromEvent, type From } from "../surface.tsx";
import type { Picture } from "../../../src/kinds.ts";

export interface MembersOptions {
  roles: string[];
  /** The roles that make someone a member; someone holding only others (a named role kept after a kick) isn't listed. */
  membership: string[];
  /** Whose members: the space's, or the shown conversation's (a group DM's). */
  of: "space" | "shown";
}

export const membersOptions = options({
  roles: opt.texts([]),
  membership: opt.texts(["read", "write", "admin"]),
  of: opt.choice(["space", "shown"] as const, "space"),
});

export const decodeMembers = (o: Obj): MembersOptions => membersOptions.decode(o);

export interface MembersNeeds {
  space: () => Thing;
  shown: () => Thing | null;
  person: (id: string, from: From | null) => void;
  /** The name the space shows a person by: their own, or one they gave themselves there. */
  nameOf: (who: { id: string; name: string }) => string;
  /** A person's status (`online`, `idle`, `dnd`, `offline`), where the composition shows them. */
  presence: ((id: string) => string) | null;
  /** Where a person's picture is served as this space shows them, or null for none. */
  avatarOf: (who: { id: string; avatar?: Picture }) => string | null;
  /** The space's roles whose members are listed apart, highest first: the core's role name and what it's called. */
  listed: () => readonly { key: string; name: string }[];
  /** The colour a member's name is drawn in here, from the roles they hold, or null. */
  colourOf: (roles: readonly string[]) => string | null;
}

export function members(o: MembersOptions, n: MembersNeeds) {
  return { draw: () => <Members o={o} n={n} /> };
}

const LABELS: Readonly<Record<string, string>> = { mod: "Moderators", admin: "Admins", member: "Members", online: "Online", offline: "Offline" };

function Members(props: { o: MembersOptions; n: MembersNeeds }) {
  const { o, n } = props;
  const of = () => (o.of === "shown" ? n.shown() : n.space());
  const groups = () => {
    const t = of();
    if (t === null) return [];
    const holders = beingsIn(t).filter((h) => !h.name.includes("(not here)") && h.roles.some((r) => o.membership.includes(r)));
    const status = n.presence;
    const online = status === null ? holders : holders.filter((h) => status(h.id) !== "offline");
    const own = n.listed();
    const listed = [...own, ...o.roles.filter((r) => !own.some((l) => l.key === r)).map((r) => ({ key: r, name: LABELS[r] ?? r }))];
    const placed = new Set<string>();
    const take = (list: typeof holders) => {
      const fresh = list.filter((h) => !placed.has(h.id));
      for (const h of fresh) placed.add(h.id);
      return fresh;
    };
    const group = (key: string, label: string, list: typeof holders) => ({ key, label, list });
    return [
      ...listed.map((l) => group(l.key, l.name, take(online.filter((h) => h.roles.includes(l.key))))),
      ...(status === null ? [group("member", "Members", take(online))] : [group("online", "Online", take(online)), group("offline", "Offline", holders.filter((h) => status(h.id) === "offline"))]),
    ].filter((g) => g.list.length > 0);
  };
  return (
    <Show when={of() !== null}>
      <aside class="members" aria-label="Members">
        <For each={groups()}>
          {(g) => (
            <section class="members-group" data-role={g.key}>
              <h2 class="members-label">
                {g.label} <span class="members-count">— {g.list.length}</span>
              </h2>
              <ul>
                <For each={g.list}>
                  {(m) => (
                    <li>
                      <button type="button" class="member" data-member={m.name} data-presence={n.presence?.(m.id)} data-coloured={n.colourOf(m.roles) === null ? undefined : ""} style={{ "--role-colour": n.colourOf(m.roles) ?? undefined }} onClick={(e) => { n.person(m.id, fromEvent(e)); }}>
                        <Avatar id={m.id} name={m.name} size={32} src={n.avatarOf(m)} presence={n.presence?.(m.id) ?? null} />
                        <span class="member-name">{n.nameOf(m)}</span>
                      </button>
                    </li>
                  )}
                </For>
              </ul>
            </section>
          )}
        </For>
      </aside>
    </Show>
  );
}
