/**
 * The roles an invite to a space grants, and a removal from it (a kick) revokes: what its members
 * hold. *Provisional* (Round 12): read and write, as the demo's servers, chats, forums and vaults
 * give their members. A kick is no ban: it revokes without `deny`, so a new invite lets them back.
 */
export const MEMBERSHIP = ["read", "write"] as const;
