/** The plain requests beside the connection: who is signed in, and which people they are. */
import type { Key } from "./protocol.ts";

export interface Account {
  account: string;
  people: { person: Key; name: string; picture: Key | null }[];
}

export type Ask = (path: string, init?: RequestInit) => Promise<Response>;

const refused = async (r: Response): Promise<Error> => {
  const b = (await r.json().catch(() => null)) as { refused?: { why?: string } } | null;
  return new Error(b?.refused?.why ?? `The server answered ${String(r.status)}.`);
};

/** The signed-in account, or null. */
export async function me(ask: Ask): Promise<Account | null> {
  const r = await ask("/me");
  if (!r.ok) throw await refused(r);
  return (await r.json()) as Account | null;
}

export async function ways(ask: Ask): Promise<string[]> {
  const r = await ask("/sign-in");
  if (!r.ok) throw await refused(r);
  return ((await r.json()) as { ways: string[] }).ways;
}

/** Makes a person of the account. Asking again with the same key makes no other. */
export async function makePerson(ask: Ask, p: { name: string; handle?: string; key: Key }): Promise<void> {
  const r = await ask("/people", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(p) });
  if (!r.ok) throw await refused(r);
}

export async function signOut(ask: Ask, everywhere = false): Promise<void> {
  const r = await ask(`/sign-out${everywhere ? "?everywhere=true" : ""}`, { method: "POST" });
  if (!r.ok) throw await refused(r);
}

/** For development: takes an account by its name, or makes one. Only there when the server allows it. */
export async function devSignIn(ask: Ask, o: { account?: string; token?: boolean } = {}): Promise<{ account: string; token?: string }> {
  const r = await ask(`/sign-in/dev${o.token === true ? "?token=true" : ""}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(o.account === undefined ? {} : { account: o.account }) });
  if (!r.ok) throw await refused(r);
  return (await r.json()) as { account: string; token?: string };
}
