import { realPath } from "../../public/urls.ts";
import { module } from "../compose.tsx";
import { called } from "../item.ts";
import { invite, inviteOptions } from "../modules/invite.tsx";
import { mayHere } from "../parts/may.ts";
import { opener, openFor } from "../parts/surfaces.ts";

const INVITE = "invite";
const DAY_MS = 86_400_000;

const LETTERS = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
/** What a link ends with: whoever has it comes in, so it can't be guessed (16 letters of 56, 92 bits). */
export const newCode = (): string => {
  let code = "";
  // Only as many values as go evenly into the letters, so all are as likely.
  while (code.length < 16) for (const b of crypto.getRandomValues(new Uint8Array(16))) if (b < 224 && code.length < 16) code += LETTERS[b % 56] ?? "";
  return code;
};

export default module({
  decode: inviteOptions.decode,
  about: { label: "Invite people", description: "Makes a link that lets someone into the space.", places: "layout", fields: inviteOptions.fields },
  lends: {
    invitePeople: (_o, app, of) => {
      const may = mayHere(app, of);
      return () => (may("invite") ? () => { opener(app, INVITE)(app.space.thing); } : null);
    },
  },
  make: (o, app) => invite(o, {
    make: async () => {
      const code = newCode();
      const to = app.links.invite?.(code);
      if (to === undefined) return { ok: false, reason: "Nobody can come in here by a link." };
      const out = await app.act("make_invite", { place: app.space.thing, code, until: new Date(Date.now() + o.days * DAY_MS).toISOString(), uses: o.uses });
      return out.ok ? { ok: true, link: new URL(realPath(to), location.origin).href } : out;
    },
    name: () => called(app.space.item),
    isOpen: () => openFor(app, INVITE) !== null,
    close: () => { app.open.set(null); },
    icon: app.icon,
  }),
});
