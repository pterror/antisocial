/** Roomful: servers with channels, and conversations. */
import type { Key } from "../../../client/index.ts";
import { styleOf } from "../../item.ts";
import { createView } from "../../live.ts";
import type { Links, Plan, Site } from "../../site.ts";
import { INNER, INVITED, SERVER, TALKS } from "./presets.ts";

const HOST = "roomful.chat";
const seg = encodeURIComponent;
const inServer = (server: Key, channel?: Key): string => `https://${HOST}/channels/${seg(server)}${channel === undefined ? "" : `/${seg(channel)}`}`;
const inTalk = (talk?: Key): string => `https://${HOST}/channels/@me${talk === undefined ? "" : `/${seg(talk)}`}`;

const withItem = (url: string, item: Key | undefined): string => (item === undefined ? url : `${url}?message=${seg(item)}`);

const page = (me: Key, sub: (id: Key) => string, up: string): Links => ({
  space: (id) => (id === me ? inTalk() : inServer(id)),
  sub,
  at: (space, sub, item) => withItem(space === me ? inTalk(sub) : inServer(space, sub), item),
  // A message is shown where it's said, by its key after the channel's.
  focus: (item) => withItem(up, item),
  up: () => up,
  person: () => null,
  invite: (code) => `https://${HOST}/invite/${seg(code)}`,
  named: (name) => (name === "home" ? inTalk() : null),
});

const site: Site = {
  host: HOST,
  name: "Roomful",
  mark: "roomful",
  rank: 2,
  at(url, me): Plan | null {
    const [first, space, sub, ...rest] = url.pathname.split("/").filter((p) => p !== "").map(decodeURIComponent);
    if (first === "invite" && space !== undefined && sub === undefined) {
      return { preset: "invite", composition: INVITED, space: "me", shown: null, focus: null, page: `invite/${space}`, links: page(me, inTalk, inTalk()), title: () => "You've been invited | Roomful" };
    }
    if (rest.length > 0 || (first !== undefined && first !== "channels")) return null;
    const shown = sub ?? null;
    const at = url.searchParams.get("message");
    if (space === undefined || space === "@me") {
      return { preset: "dms", composition: TALKS, space: "me", shown, focus: null, at, page: "home", links: page(me, inTalk, inTalk(shown ?? undefined)), title: () => "Direct messages | Roomful" };
    }
    return {
      preset: "server",
      composition: SERVER,
      space,
      shown,
      first: (server, { client }) => {
        const inside = createView<{ thing: Key }>(client, () => ({ view: "holds", args: { place: server } }));
        return () => (inside.ready() ? (inside.rows()[0]?.thing ?? null) : inside.refused() === null ? undefined : null);
      },
      inner: (c) => INNER[styleOf(c.item)] ?? null,
      focus: null,
      at,
      page: null,
      links: page(me, (id) => inServer(space, id), inServer(space, shown ?? undefined)),
      title: (server) => `${server} | Roomful`,
    };
  },
  shows: (chain) => {
    const server = chain.find((r) => r.item?.is?.community !== undefined)?.thing;
    const at = chain.findIndex((r) => r.item?.is?.channel !== undefined || r.item?.is?.between_us !== undefined);
    const channel = chain[at]?.thing;
    // What's in a server and in none of its channels isn't shown here.
    if (channel === undefined) return server === undefined || server !== chain[0]?.thing ? null : inServer(server);
    return withItem(server === undefined ? inTalk(channel) : inServer(server, channel), at === 0 ? undefined : chain[at - 1]?.thing);
  },
};

export default site;
