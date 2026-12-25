import { module } from "../compose.tsx";
import { acceptInvite, acceptInviteOptions } from "../modules/accept-invite.tsx";

/** The page a site names for an invitation's address, before its code. */
const PAGE = "invite/";

export default module({
  decode: acceptInviteOptions.decode,
  about: { label: "Accept an invite", description: "The page an invitation's link leads to.", places: "layout", fields: acceptInviteOptions.fields },
  make: (o, app) => acceptInvite(o, {
    code: () => (app.page?.startsWith(PAGE) === true ? app.page.slice(PAGE.length) : null),
    accept: (code) => app.act("use_invite", { code }),
    goTo: (space) => { app.go(app.links.space(space)); },
  }),
});
