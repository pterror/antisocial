/**
 * Who is in a space, grouped by the roles listed apart, each once, under the highest they have.
 * Opening a member shows them. Where their statuses are shown, the groups hold only those online,
 * and everyone else is under Online and Offline, each with its count.
 */
import { createMemo, For, Show } from "solid-js";
import type { Key } from "../../client/index.ts";
import { Avatar } from "../../public/common.tsx";
import { opt, options } from "../../public/space/options.ts";
import { fromEvent, type From } from "../../public/space/surface.tsx";

export const membersOptions = options({
  /** Whose members: the space's, or the shown conversation's (a group DM's). */
  of: opt.choice(["space", "shown"] as const, "space"),
});

export type MembersOptions = ReturnType<typeof membersOptions.decode>;

export interface Listed {
  id: Key;
  name: string;
  picture: string | null;
  role: Key | null;
  color: string | null;
}

export interface MembersNeeds {
  /** By name; null where there's nobody to list. */
  members: () => readonly Listed[] | null;
  person: (id: Key, from: From | null) => void;
  /** A person's status (`online`, `idle`, `dnd`, `offline`), where the composition shows them. */
  presence: ((id: Key) => string) | null;
  /** The space's roles whose members are listed apart, highest first. */
  apart: () => readonly { id: Key; name: string }[];
}

export function members(_o: MembersOptions, n: MembersNeeds) {
  return { draw: () => <Members n={n} /> };
}

function Members(props: { n: MembersNeeds }) {
  const { n } = props;
  const status = n.presence;
  const groups = createMemo(() => {
    const all = n.members() ?? [];
    const apart = n.apart();
    const here = (m: Listed) => status === null || status(m.id) !== "offline";
    const roleOf = (m: Listed) => (apart.some((r) => r.id === m.role) ? m.role : null);
    const online = all.filter(here);
    return [
      ...apart.map((r) => ({ key: r.id, label: r.name, list: online.filter((m) => roleOf(m) === r.id) })),
      { key: "online", label: status === null ? "Members" : "Online", list: online.filter((m) => roleOf(m) === null) },
      { key: "offline", label: "Offline", list: all.filter((m) => !here(m)) },
    ].filter((g) => g.list.length > 0);
  });
  const keys = createMemo(() => groups().map((g) => g.key), [], { equals: (a, b) => a.join() === b.join() });
  return (
    <Show when={n.members() !== null}>
      <aside class="members" aria-label="Members">
        <For each={keys()}>
          {(key) => {
            const g = () => groups().find((x) => x.key === key);
            return (
              <section class="members-group" data-role={key}>
                <h2 class="members-label">
                  {g()?.label} <span class="members-count">— {g()?.list.length}</span>
                </h2>
                <ul>
                  <For each={g()?.list ?? []}>
                    {(m) => (
                      <li>
                        <button type="button" class="member" data-member={m.name} data-presence={status?.(m.id)} data-coloured={m.color === null ? undefined : ""} style={{ "--role-colour": m.color ?? undefined }} onClick={(e) => { n.person(m.id, fromEvent(e)); }}>
                          <Avatar id={m.id} name={m.name} size={32} src={m.picture} presence={status?.(m.id) ?? null} />
                          <span class="member-name">{m.name}</span>
                        </button>
                      </li>
                    )}
                  </For>
                </ul>
              </section>
            );
          }}
        </For>
      </aside>
    </Show>
  );
}
