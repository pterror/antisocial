/**
 * Where a search hit lives: the URL of the item on the site that shows its kind of place. Read from
 * the hit's kind and the kinds of the containers it's in, nearest first.
 */
import { toUrl } from "./urls.ts";

export interface Located {
  id: string;
  kind: string;
  within: readonly { id: string; kind: string }[];
}

const NOTES = new Set(["page", "journal", "database", "tag"]);

export function hitUrl(h: Located): string | null {
  const chain = [{ id: h.id, kind: h.kind }, ...h.within];
  const at = (kind: string) => chain.findIndex((c) => c.kind === kind);
  const below = (i: number) => chain[i - 1]?.id ?? h.id;
  switch (h.kind) {
    case "being":
      return toUrl({ app: "profile", id: h.id });
    case "place.server":
      return toUrl({ app: "chat", server: h.id, channel: null });
    case "community":
      return toUrl({ app: "forum", forum: h.id, post: null });
    case "vault":
      return toUrl({ app: "notes", page: null });
    default:
      break;
  }
  if (NOTES.has(h.kind)) return toUrl({ app: "notes", page: h.id });
  const posts = at("posts");
  if (posts > 0) return toUrl({ app: "post", id: below(posts) });
  const channel = at("place.channel");
  if (channel >= 0) {
    const server = chain[channel + 1];
    return toUrl({ app: "chat", server: server?.kind === "place.server" ? server.id : null, channel: chain[channel]?.id ?? null });
  }
  const server = at("place.server");
  if (server > 0) return toUrl({ app: "chat", server: chain[server]?.id ?? null, channel: null });
  const chat = at("place.chat");
  if (chat >= 0) return toUrl({ app: "chat", server: null, channel: chain[chat]?.id ?? null });
  const community = at("community");
  if (community > 0) return toUrl({ app: "forum", forum: chain[community]?.id ?? null, post: below(community) });
  if (at("gallery") >= 0 || at("stories") >= 0) return toUrl({ app: "photos", who: null });
  const page = chain.findIndex((c) => NOTES.has(c.kind));
  if (page >= 0) return toUrl({ app: "notes", page: chain[page]?.id ?? null });
  return null;
}
