/**
 * The viewer's friends, where no conversation is open. Friends are two who each let the other in;
 * one side alone is a request, which the other accepts or ignores and its maker can take back.
 */
import { createSignal, For, Show, type JSX } from "solid-js";
import type { Key } from "../../client/index.ts";
import { Avatar } from "../../public/common.tsx";
import { Failed, useFailure, type Answered } from "../../public/failure.tsx";
import { opt, options } from "../../public/space/options.ts";
import type { Shown } from "../people.ts";

export const friendsOptions = options({
  friends: opt.text("Friends"),
  all: opt.text("All"),
  pending: opt.text("Pending"),
  /** Over each tab's list, `{n}` for how many. */
  allHeading: opt.text("All friends — {n}"),
  pendingHeading: opt.text("Pending — {n}"),
  add: opt.text("Add Friend"),
  addNote: opt.text("You can add friends with their username."),
  send: opt.text("Send Friend Request"),
  sent: opt.text("Success! Your friend request to {name} was sent."),
  notFound: opt.text("Hm, didn't work. Double check that the username is correct."),
  incoming: opt.text("Incoming Friend Request"),
  outgoing: opt.text("Outgoing Friend Request"),
  accept: opt.text("Accept"),
  ignore: opt.text("Ignore"),
  cancelRequest: opt.text("Cancel"),
  message: opt.text("Message"),
  remove: opt.text("Remove Friend"),
});

export type FriendsOptions = ReturnType<typeof friendsOptions.decode>;

export interface FriendsNeeds {
  friends: () => readonly Key[];
  /** Who asked the viewer, and whom the viewer asked. */
  incoming: () => readonly Key[];
  outgoing: () => readonly Key[];
  who: (id: Key) => Shown;
  /** Without its sign; empty while it isn't known. */
  handle: (id: Key) => string;
  /** Whether a conversation is open, which this gives way to. */
  placeOpen: () => boolean;
  /** Asks somebody, or accepts what they asked. */
  add: (who: Key) => Promise<Answered>;
  ignore: (who: Key) => Promise<Answered>;
  cancel: (who: Key) => Promise<Answered>;
  remove: (who: Key) => Promise<Answered>;
  /** Goes to the conversation with them. */
  message: (who: Key) => Promise<Answered>;
  /** Whose handle this is; null for nobody's, or the viewer's own. */
  find: (handle: string) => Promise<{ id: Key; name: string } | null>;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function friends(o: FriendsOptions, n: FriendsNeeds) {
  return { draw: () => <Show when={!n.placeOpen()}><Friends o={o} n={n} /></Show> };
}

function Friends(props: { o: FriendsOptions; n: FriendsNeeds }) {
  const { o, n } = props;
  const [tab, setTab] = createSignal<"all" | "pending" | "add">("all");
  const acting = useFailure();
  const Row = (p: { id: Key; note: string; children: JSX.Element }) => (
    <li class="friend" data-who={p.id}>
      <Avatar id={p.id} name={n.who(p.id).name} size={32} src={n.who(p.id).picture} />
      <span class="friend-names">
        <span class="friend-name">{n.who(p.id).name}</span>
        <span class="friend-note">{p.note}</span>
      </span>
      <span class="friend-actions">{p.children}</span>
    </li>
  );
  const Do = (p: { what: string; label: string; icon: string; run: () => Promise<Answered> }) => (
    <button type="button" class={`friend-${p.what}`} aria-label={p.label} onClick={() => void acting.attempt(p.run())}>
      {n.icon(p.icon)}
    </button>
  );
  return (
    <section class="friends" aria-label={o.friends}>
      <header class="friends-head">
        <span class="friends-title">{n.icon("members")} {o.friends}</span>
        <div class="friends-tabs" role="tablist">
          <button type="button" role="tab" class="friends-tab" aria-selected={tab() === "all"} onClick={() => setTab("all")}>{o.all}</button>
          <button type="button" role="tab" class="friends-tab" aria-selected={tab() === "pending"} onClick={() => setTab("pending")}>
            {o.pending}
            <Show when={n.incoming().length > 0}><span class="friends-count">{n.incoming().length}</span></Show>
          </button>
          <button type="button" role="tab" class="friends-tab friends-add-tab" aria-selected={tab() === "add"} onClick={() => setTab("add")}>{o.add}</button>
        </div>
      </header>
      <Show when={tab() === "all"}>
        <h2 class="friends-heading">{o.allHeading.replaceAll("{n}", String(n.friends().length))}</h2>
        <ul class="friends-list">
          <For each={n.friends()}>
            {(id) => (
              <Row id={id} note={n.handle(id)}>
                <Do what="message" label={o.message} icon="messages" run={() => n.message(id)} />
                <Do what="remove" label={o.remove} icon="close" run={() => n.remove(id)} />
              </Row>
            )}
          </For>
        </ul>
      </Show>
      <Show when={tab() === "pending"}>
        <h2 class="friends-heading">{o.pendingHeading.replaceAll("{n}", String(n.incoming().length + n.outgoing().length))}</h2>
        <ul class="friends-list">
          <For each={n.incoming()}>
            {(id) => (
              <Row id={id} note={o.incoming}>
                <Do what="accept" label={o.accept} icon="check" run={() => n.add(id)} />
                <Do what="ignore" label={o.ignore} icon="close" run={() => n.ignore(id)} />
              </Row>
            )}
          </For>
          <For each={n.outgoing()}>
            {(id) => (
              <Row id={id} note={o.outgoing}>
                <Do what="cancel" label={o.cancelRequest} icon="close" run={() => n.cancel(id)} />
              </Row>
            )}
          </For>
        </ul>
      </Show>
      <Show when={tab() === "add"}>
        <AddFriend o={o} n={n} />
      </Show>
      <Failed reason={acting.failed()} />
    </section>
  );
}

function AddFriend(props: { o: FriendsOptions; n: FriendsNeeds }) {
  const { o, n } = props;
  const [text, setText] = createSignal("");
  const [said, setSaid] = createSignal<{ ok: boolean; text: string } | null>(null);
  const send = async () => {
    const who = await n.find(text().trim().replace(/^@/, "").toLowerCase());
    if (who === null) {
      setSaid({ ok: false, text: o.notFound });
      return;
    }
    const out = await n.add(who.id);
    setSaid(out.ok ? { ok: true, text: o.sent.replaceAll("{name}", who.name) } : { ok: false, text: out.reason });
  };
  return (
    <form class="friends-add" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <h2 class="friends-heading">{o.add}</h2>
      <p class="friends-add-note">{o.addNote}</p>
      <div class="friends-add-row" data-state={said() === null ? undefined : said()?.ok === true ? "ok" : "bad"}>
        <input type="text" aria-label={o.addNote} placeholder={o.addNote} value={text()} onInput={(e) => { setText(e.currentTarget.value); setSaid(null); }} />
        <button type="submit" class="primary" disabled={text().trim() === ""}>{o.send}</button>
      </div>
      <Show when={said()}>{(s) => <p class="friends-add-said" role="status" data-ok={s().ok ? "" : undefined}>{s().text}</p>}</Show>
    </form>
  );
}
