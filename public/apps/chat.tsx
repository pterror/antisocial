/** A chat app: a rail of servers and DMs, channels, a message pane, threads and a member list. */
import { useTitle } from "../title.ts";
import { go } from "../urls.ts";
import { useEffect, useRef, useState } from "preact/hooks";
import { mark, say } from "../../src/inputs.ts";
import { act, beingsIn, clock, marked, messages, mine, textOf, titleOf, useProjection, useThing, type Session, type Thing, when } from "../api.ts";
import { Avatar, Closed, href, owner, Show } from "../common.tsx";
import { Embed } from "./embed.tsx";

const REACTIONS = ["👍", "❤️", "😂", "🐸", "🎉"];

function Composer(props: { s: Session; into: string; openTo: string | null; placeholder: string }) {
  const [text, setText] = useState("");
  const send = async () => {
    if (text.trim() === "") return;
    const out = await act(props.s, say(props.into, text.trim(), props.openTo === null ? {} : { openTo: props.openTo }));
    if (out.ok) setText("");
  };
  return (
    <div class="chat-compose">
      <textarea
        class="chat-input"
        rows={1}
        placeholder={props.placeholder}
        value={text}
        onInput={(e) => {
          setText(e.currentTarget.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            void send();
          }
        }}
      />
    </div>
  );
}

function Reactions(props: { s: Session; t: Thing }) {
  const r = marked(props.t, "react");
  const my = mine(props.t, "react");
  const values = Object.entries(r.byValue).filter(([, n]) => n > 0);
  if (values.length === 0) return null;
  return (
    <div class="reactions">
      {values.map(([v, n]) => (
        <button key={v} class={my === v ? "reaction on" : "reaction"} onClick={() => void act(props.s, mark(props.t.id, "react", my === v ? "" : v))}>
          {v} {n}
        </button>
      ))}
    </div>
  );
}

function Message(props: { s: Session; t: Thing; grouped: boolean; onThread?: (id: string) => void; pinned: boolean }) {
  const { s, t } = props;
  const [picking, setPicking] = useState(false);
  const replies = messages(t);
  const embeds = (t.contains ?? []).filter((c) => c.typed?.kind !== "message" && c.typed?.kind !== "mark");
  return (
    <div class={props.grouped ? "msg grouped" : "msg"} data-id={t.id}>
      <div class="msg-gutter">{props.grouped ? <span class="msg-time-hover">{clock(when(t))}</span> : <Avatar id={owner(t).id} name={owner(t).name} />}</div>
      <div class="msg-body">
        {!props.grouped && (
          <div class="msg-head">
            <a class="name" href={href("profile", owner(t).id)}>
              {owner(t).name}
            </a>{" "}
            <span class="muted small">{clock(when(t))}</span>
            {props.pinned && <span class="pin small"> 📌 pinned</span>}
          </div>
        )}
        <div class="msg-text">{textOf(t)}</div>
        {embeds.map((e) => (
          <Embed key={e.id} s={s} t={e} />
        ))}
        <Reactions s={s} t={t} />
        {props.onThread !== undefined && replies.length > 0 && (
          <button class="thread-link" onClick={() => props.onThread?.(t.id)}>
            {replies.length} {replies.length === 1 ? "reply" : "replies"}
          </button>
        )}
      </div>
      <div class="msg-tools">
        <button title="Add reaction" onClick={() => { setPicking(!picking); }}>☺</button>
        {props.onThread !== undefined && <button title="Reply in thread" data-thread={t.id} onClick={() => props.onThread?.(t.id)}>💬</button>}
        {picking && (
          <div class="picker">
            {REACTIONS.map((r) => (
              <button key={r} onClick={() => { setPicking(false); void act(s, mark(t.id, "react", r)); }}>
                {r}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function MessageList(props: { s: Session; place: Thing; onThread?: (id: string) => void }) {
  const end = useRef<HTMLDivElement>(null);
  const list = messages(props.place);
  const pins = new Set((props.place.relations ?? []).filter((r) => r.rel === "pins").map((r) => r.to.id));
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [list.length]);
  return (
    <div class="msgs">
      {list.length === 0 && <div class="muted pad">No messages yet. Say hi.</div>}
      {list.map((m, i) => {
        const prev = list[i - 1];
        const grouped = prev !== undefined && owner(prev).id === owner(m).id && when(m) - when(prev) < 5 * 60 * 1000;
        return <Message key={m.id} s={props.s} t={m} grouped={grouped} onThread={props.onThread} pinned={pins.has(m.id)} />;
      })}
      <div ref={end} />
    </div>
  );
}

function ThreadPanel(props: { s: Session; id: string; openTo: string | null; onClose: () => void }) {
  const t = useThing(props.s, props.id, 2);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") props.onClose();
    };
    addEventListener("keydown", key);
    return () => {
      removeEventListener("keydown", key);
    };
  }, [props]);
  return (
    <aside class="thread-panel">
      <header class="pane-head">
        <b>Thread</b>
        <button class="x" title="Close (Esc)" onClick={props.onClose}>
          ✕
        </button>
      </header>
      <Show load={t}>
        {(root) => (
          <>
            <div class="thread-root">
              <Message s={props.s} t={root} grouped={false} pinned={false} />
            </div>
            <div class="muted small pad">{messages(root).length} replies</div>
            <MessageList s={props.s} place={root} />
            <Composer s={props.s} into={root.id} openTo={props.openTo} placeholder="Reply…" />
          </>
        )}
      </Show>
    </aside>
  );
}

function Members(props: { place: Thing; server: Thing | null }) {
  const holders = beingsIn(props.server ?? props.place);
  // In a server, moderators are those holding its `mod` role; a DM has no roles worth showing.
  const mods = new Set(props.server === null ? [] : holders.filter((h) => h.roles.includes("mod")).map((h) => h.id));
  const groups: [string, typeof holders][] = [
    ["Moderators", holders.filter((h) => mods.has(h.id))],
    ["Members", holders.filter((h) => !mods.has(h.id))],
  ];
  return (
    <aside class="members">
      {groups.map(([label, list]) =>
        list.length === 0 ? null : (
          <div key={label}>
            <div class="members-label">
              {label} — {list.length}
            </div>
            {list.map((m) => (
              <a key={m.id} class="member" href={href("profile", m.id)}>
                <Avatar id={m.id} name={m.name} size={28} />
                {m.name}
              </a>
            ))}
          </div>
        ),
      )}
    </aside>
  );
}

/** Who a DM is with, in words: everyone it's shared with but me. */
function dmName(t: Thing, me: string): string {
  const others = beingsIn(t).filter((b) => b.id !== me && !b.name.includes("(not here)"));
  return others.map((b) => b.name).join(", ") || "Just you";
}

export function Chat(props: { s: Session; server: string | null; channel: string | null }) {
  const { s } = props;
  const servers = useProjection(s, "held", { kind: "place.server" }, 0);
  const dms = useProjection(s, "held", { kind: "place.chat" }, 2);
  const server = useThing(s, props.server, 2);
  const [thread, setThread] = useState<string | null>(null);
  const channels = server.state === "ready" ? (server.value.contains ?? []).filter((c) => c.typed?.kind === "place" && c.typed.place === "place.channel") : [];
  const channelId = props.server === null ? props.channel : (props.channel ?? channels[0]?.id ?? null);
  const place = useThing(s, channelId, 3);
  const serverThing = server.state === "ready" ? server.value : null;
  const placeName = place.state === "ready" ? titleOf(place.value) : "";
  useTitle(props.server === null ? "Direct messages | porch" : `#${placeName} | ${serverThing ? titleOf(serverThing) : "porch"}`);
  useEffect(() => {
    setThread(null);
  }, [channelId]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown") || props.server === null) return;
      const i = channels.findIndex((c) => c.id === channelId);
      const next = channels[(i + (e.key === "ArrowDown" ? 1 : -1) + channels.length) % channels.length];
      if (next) go(href("chat", props.server, next.id));
    };
    addEventListener("keydown", key);
    return () => {
      removeEventListener("keydown", key);
    };
  }, [channels, channelId, props.server]);
  return (
    <div class="chat">
      <nav class="rail">
        <a class={props.server === null ? "rail-item on" : "rail-item"} href={href("chat", "dm")} title="Direct messages">
          ✉
        </a>
        <div class="rail-sep" />
        <Show load={servers}>
          {(v) => (
            <>
              {v.things.map((t) => (
                <a key={t.id} class={t.id === props.server ? "rail-item on" : "rail-item"} href={href("chat", t.id)} title={titleOf(t)}>
                  {(titleOf(t)[0] ?? "?").toUpperCase()}
                </a>
              ))}
            </>
          )}
        </Show>
      </nav>
      <nav class="channels">
        {props.server === null ? (
          <>
            <header class="pane-head">
              <b>Direct messages</b>
            </header>
            <Show load={dms}>
              {(v) => (
                <>
                  {v.things.map((t) => (
                    <a key={t.id} class={t.id === channelId ? "chan on" : "chan"} href={href("chat", "dm", t.id)} title={dmName(t, s.as)}>
                      <Avatar id={t.id} name={dmName(t, s.as)} size={24} /> {dmName(t, s.as)}
                    </a>
                  ))}
                </>
              )}
            </Show>
          </>
        ) : (
          <Show load={server}>
            {(sv) => (
              <>
                <header class="pane-head">
                  <b>{titleOf(sv)}</b>
                </header>
                <div class="chan-label">Text channels</div>
                {channels.map((c) => (
                  <a key={c.id} class={c.id === channelId ? "chan on" : "chan"} href={href("chat", sv.id, c.id)}>
                    <span class="hash">#</span> {titleOf(c)}
                  </a>
                ))}
              </>
            )}
          </Show>
        )}
      </nav>
      <main class="pane">
        {channelId === null ? (
          <div class="muted pad">Pick a conversation.</div>
        ) : (
          <Show load={place}>
            {(p) =>
              !p.held ? (
                <Closed what="conversation" />
              ) : (
                <>
                  <header class="pane-head">
                    {props.server === null ? <b>{dmName(p, s.as)}</b> : <b><span class="hash">#</span> {titleOf(p)}</b>}
                    {p.typed?.kind === "place" && p.typed.topic !== "" && <span class="muted topic">{p.typed.topic}</span>}
                  </header>
                  <div class="pane-row">
                    <div class="pane-col">
                      <MessageList s={s} place={p} onThread={setThread} />
                      <Composer s={s} into={p.id} openTo={props.server} placeholder={props.server === null ? `Message ${dmName(p, s.as)}` : `Message #${titleOf(p)}`} />
                    </div>
                    {thread !== null ? (
                      <ThreadPanel s={s} id={thread} openTo={props.server} onClose={() => { setThread(null); }} />
                    ) : (
                      <Members place={p} server={serverThing} />
                    )}
                  </div>
                </>
              )
            }
          </Show>
        )}
      </main>
    </div>
  );
}
