/**
 * Who holds roles in a space, grouped by the named roles. Opening a member shows them. Where the
 * wiring hands each person's status, the named roles hold only those online, and everyone else is
 * under Online and Offline, each with its count.
 */
import { For, Show } from "solid-js";
import { beingsIn, type Thing } from "../../things.ts";
import { Avatar } from "../../common.tsx";
import { opt, options, type Obj } from "../options.ts";
import { fromEvent, type From } from "../surface.tsx";
import type { Picture } from "../../../src/kinds.ts";

export interface MembersOptions {
  roles: string[];
  /** Whose members: the space's, or the shown conversation's (a group DM's). */
  of: "space" | "shown";
}

export const membersOptions = options({
  roles: opt.texts([]),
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
    const holders = beingsIn(t).filter((h) => !h.name.includes("(not here)"));
    const status = n.presence;
    const online = status === null ? holders : holders.filter((h) => status(h.id) !== "offline");
    const rest = online.filter((h) => !h.roles.some((r) => o.roles.includes(r)));
    return [
      ...o.roles.map((r): [string, typeof holders] => [r, online.filter((h) => h.roles.includes(r))]),
      ...(status === null ? [["member", rest] as [string, typeof holders]] : [["online", rest] as [string, typeof holders], ["offline", holders.filter((h) => status(h.id) === "offline")] as [string, typeof holders]]),
    ].filter(([, list]) => list.length > 0);
  };
  return (
    <Show when={of() !== null}>
      <aside class="members" aria-label="Members">
        <For each={groups()}>
          {([role, list]) => (
            <section class="members-group" data-role={role}>
              <h2 class="members-label">
                {LABELS[role] ?? role} <span class="members-count">— {list.length}</span>
              </h2>
              <ul>
                <For each={list}>
                  {(m) => (
                    <li>
                      <button type="button" class="member" data-member={m.name} data-presence={n.presence?.(m.id)} onClick={(e) => { n.person(m.id, fromEvent(e)); }}>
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
