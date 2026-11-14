/** Writes sessions into an account store at `argv[2]` until killed, printing each key once its write is acknowledged. */
import { openStore } from "../src/accounts/store.ts";

const dir = process.argv[2];
if (dir === undefined) throw new Error("usage: store-writer DIR");
const store = await openStore(dir);
for (let i = 0; ; i++) {
  const key = `session-${String(i)}`;
  await store.putSession(key, { account: "a", method: "m", created: 0, authAt: 0, expires: Date.now() + 3_600_000, idleUntil: Date.now() + 3_600_000, epoch: 0 });
  process.stdout.write(`${key}\n`);
}
