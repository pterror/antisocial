/**
 * A program that posts an announcement channel's published items into every channel that follows
 * it, as Discord's announcement follow does. It is a being like any other: it joins a node by an
 * invite the channel's admin made (granting it read and the broadcasting role on the channel), and
 * from then on acts only through the node's public HTTP API with a bearer token limited to its being.
 * Nothing about it is known to the node; any third party could run it.
 *
 * The parts it reads and makes, all ordinary items, relations and grants:
 *
 * - the channel names a container of follow records in its `followers` prop, whose `name` is how the
 *   channel is known to its followers ("pond people #announcements") and whose `icon`, where it has
 *   one, is the picture its copies are shown by (the source server's, which this being needn't read);
 * - an item is published when the channel relates to it by `publishes`, which only the channel's
 *   writers can do;
 * - a follow is a record in that container relating `into` a channel, made by whoever follows and
 *   read by those its maker names (Roomful: the channel's managers) and the broadcasting role, and
 *   that channel's grant of read and write to this program's being (read, since a replica judges a
 *   write only from the grants it holds);
 * - a copy is made with the same parts as a Forward (`share`: the text and attachments copied, the
 *   files attached again from the bytes this being may read, a provenance record its readers read),
 *   for items published after the follow, and its text follows the source's edits.
 *
 * Its state is the world's: which copies exist is read from the followed channels each pass.
 *
 * Trust: the node holds the being's key (custody); this program holds only a token. Whoever runs the
 * node can act as the being, and history shows the being, not "the being via this program", since
 * the core can't import a program's own key or grant a narrower one (CORE-FINDINGS 9, 10).
 */
import { presentProfile, profile } from "../inputs.ts";
import { declared, share, type ShareParts, type Sharing } from "../share.ts";
import type { Thing } from "../views.ts";
import { joinByInvite, runPasses } from "./client.ts";

export interface AnnouncerOptions {
  /** Where the node answers. */
  base: string;
  /** The node's origin as its pages name it, which a sign-in signs; the base, unless the node is behind another address. */
  origin?: string;
  /** An invite link that grants read and `role` on the announcement channel. */
  invite: string;
  /** The role on the channel naming those who post its copies. */
  role?: string;
  /** The device on the node that holds accounts' beings. */
  device?: string;
  /** Told of every act the core refused, with the place it was meant for. */
  refused?: (where: string, reason: string) => void;
}

export interface Announcer {
  being: string;
  channel: string;
  /** Every act the core refused, with the place it was meant for, oldest first. */
  refusals: { where: string; reason: string }[];
  /** Resolves once no pass is running or asked for. */
  idle: () => Promise<void>;
  stop: () => void;
}

/**
 * A copy's parts: Discord's crosspost carries the words and files and says where they came from to the
 * copy's readers; the byline already names the source, so the record says no word of its own.
 */
const PARTS: ShareParts = { copy: ["text", "attachments"], relate: [], provenance: ["read@{into}"], title: false, verb: "" };

/** How long a copy waits for its source's files to reach the node, in ms. */
const PATIENCE = 30_000;

/** The tag the being's profile shows by its name. */
const TAG = "SERVER";

export class AnnouncerError extends Error {}

/** Joins the node by the invite and starts posting copies; answers once the being and its profile exist. */
export async function startAnnouncer(o: AnnouncerOptions): Promise<Announcer> {
  const role = o.role ?? "broadcast";
  const refusals: { where: string; reason: string }[] = [];
  const refused = (where: string, reason: string): void => {
    refusals.push({ where, reason });
    o.refused?.(where, reason);
  };
  const { being, granted, api } = await joinByInvite({ base: o.base, ...(o.origin === undefined ? {} : { origin: o.origin }), invite: o.invite, name: null, ...(o.device === undefined ? {} : { device: o.device }), label: "announcements" });
  const channel = granted.find((g) => g.startsWith(`${role}@`))?.slice(role.length + 1);
  if (channel === undefined) throw new AnnouncerError(`the invite didn't grant ${role} on a channel`);
  const { view, items, act, must } = api;
  const sharing: Sharing = { act, bytes: api.blob, attach: api.attach };
  const blobOf = (t: Thing, prop: string): string | null => {
    const v = t.props?.[prop];
    return typeof v === "object" && v !== null && !Array.isArray(v) && typeof v.blob === "string" ? v.blob : null;
  };

  await must({ do: "fetch", scope: channel });
  const followersOf = async (): Promise<{ id: string; name: string; icon: string | null }> => {
    const c = await view(channel, 0);
    const id = c.props?.followers;
    if (typeof id !== "string") throw new AnnouncerError("the channel names no followers");
    await must({ do: "fetch", scope: id });
    const f = await view(id, 0);
    return { id, name: f.name ?? c.name ?? "", icon: blobOf(f, "icon") };
  };
  const followers = await followersOf();
  const me = await view(being, 0);
  let shown = me.profile?.id ?? null;
  if (me.profile?.name !== followers.name || me.profile.tag !== TAG) {
    shown = (await must(profile(being, being, { name: followers.name, tag: TAG }))) ?? null;
    if (shown !== null) await must(presentProfile(being, shown));
  }
  // The copies' picture is the source's, as Discord shows a followed channel's server icon on them.
  if (shown !== null && followers.icon !== null && me.profile?.avatar?.blob !== followers.icon) {
    const icon = await sharing.bytes(followers.id, "icon");
    if (icon !== null) {
      const set = await sharing.attach(shown, "avatar", icon);
      if (!set.ok) refused(shown, set.reason);
    }
  }

  /** Follow records whose places were fetched already: each new follow fetches its place once, after its grant. */
  const fetched = new Set<string>();
  /** Places this being can't read, and copies the core refused, by `item place`: each refused once, not tried again until another follow names the place. */
  const unreadable = new Set<string>();
  const failed = new Set<string>();

  const pass = async (): Promise<void> => {
    const source = await view(channel, 2);
    const published = (source.relations ?? []).filter((r) => r.rel === "publishes").map((r) => ({ id: r.to.id, at: r.at ?? 0 }));
    const since = new Map<string, number>();
    for (const f of await items(followers.id, 2)) {
      if (f.kind !== "follow") continue;
      for (const r of f.relations ?? []) {
        if (r.rel !== "into") continue;
        since.set(r.to.id, Math.min(since.get(r.to.id) ?? Infinity, f.at ?? 0));
        const key = `${f.id} ${r.to.id}`;
        if (!fetched.has(key)) {
          fetched.add(key);
          const got = await act({ do: "fetch", scope: r.to.id });
          if (got.ok) {
            unreadable.delete(r.to.id);
            for (const k of [...failed]) if (k.endsWith(` ${r.to.id}`)) failed.delete(k);
          } else {
            unreadable.add(r.to.id);
            refused(r.to.id, got.reason);
          }
        }
      }
    }
    for (const [into, from] of since) {
      if (unreadable.has(into)) continue;
      const copies = new Map<string, Thing>();
      for (const item of await items(into, 3)) {
        if (item.owner?.id !== being) continue;
        const record = (item.contains ?? []).find((c) => c.kind === "provenance");
        const src = record?.relations?.find((r) => r.rel === "source")?.to.id;
        if (src !== undefined) copies.set(src, item);
      }
      for (const p of published) {
        if (p.at < from) continue;
        const original = await view(p.id, 0);
        const text = original.typed?.kind === "message" ? original.typed.text : null;
        if (text === null) continue;
        const copy = copies.get(p.id);
        if (copy === undefined) {
          if (!failed.has(`${p.id} ${into}`) && !(await post(original, into))) failed.add(`${p.id} ${into}`);
        } else if (copy.typed?.kind === "message" && copy.typed.text !== text) {
          const edited = await act({ do: "set", scope: copy.id, prop: "text", value: text });
          if (!edited.ok) refused(into, edited.reason);
        }
      }
    }
  };

  /**
   * When a copy was first put off because a file of its source hadn't reached the node yet, by
   * `item place` (ms). This being reads the channel, so a file it can't read is one still on its way;
   * after `PATIENCE` the copy goes without it, and says so.
   */
  const waited = new Map<string, number>();
  /** Whether the copy was made, or put off until a file arrives; false when the core refused it. */
  const post = async (original: Thing, into: string): Promise<boolean> => {
    const read = new Map<string, Promise<Blob | null>>();
    const once: Sharing = { ...sharing, bytes: (scope, prop) => {
      const key = `${scope} ${prop}`;
      const got = read.get(key) ?? sharing.bytes(scope, prop);
      read.set(key, got);
      return got;
    } };
    const key = `${original.id} ${into}`;
    const missing = await Promise.all(declared(original.props?.attachments).map(async (a) => (await once.bytes(original.id, a.prop)) === null));
    const first = waited.get(key) ?? Date.now();
    if (missing.some(Boolean) && Date.now() - first < PATIENCE) {
      waited.set(key, first);
      await act({ do: "fetch", scope: original.id });
      setTimeout(() => { passes.ask(); }, 1000);
      return true;
    }
    const out = await share(PARTS, once, original, { id: channel, label: followers.name }, into, "", "");
    if (!out.ok) {
      refused(into, out.reason);
      return false;
    }
    for (const name of out.left) refused(into, `${name} couldn't be read, so the copy went without it`);
    return true;
  };

  const passes = runPasses(api, pass, (reason) => { refused(channel, reason); });

  return {
    being,
    channel,
    refusals,
    idle: passes.idle,
    stop: passes.stop,
  };
}

if (import.meta.main) {
  const [base, invite] = process.argv.slice(2);
  if (base === undefined || invite === undefined) {
    console.error("usage: announcer.ts <node origin> <invite link>");
    process.exit(64);
  }
  const a = await startAnnouncer({ base, invite, refused: (where, reason) => { console.warn(`refused in ${where}: ${reason}`); } });
  console.log(`announcing ${a.channel} as ${a.being}`);
}
