/**
 * Verifying a minisign signature (https://jedisct1.github.io/minisign/, "Signature format").
 *
 *   public key: base64( "Ed" | key id (8) | Ed25519 key (32) )
 *   signature file:
 *     untrusted comment: …
 *     base64( "ED" | key id (8) | Ed25519 signature over BLAKE2b-512(file) (64) )   ("Ed": over the file itself)
 *     trusted comment: …
 *     base64( Ed25519 signature over (the 64 signature bytes | the trusted comment text) )
 */
import { createHash, createPublicKey, verify } from "node:crypto";

export class MinisignError extends Error {}

const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

interface PublicKey {
  id: string;
  key: ReturnType<typeof createPublicKey>;
}

export function parsePublicKey(text: string): PublicKey {
  const line = text.trim().split("\n").filter((l) => !l.startsWith("untrusted comment:")).join("").trim();
  const raw = Buffer.from(line, "base64");
  if (raw.length !== 42 || raw.subarray(0, 2).toString("latin1") !== "Ed") throw new MinisignError("not a minisign public key");
  return {
    id: raw.subarray(2, 10).toString("hex"),
    key: createPublicKey({ key: Buffer.concat([ED25519_SPKI_PREFIX, raw.subarray(10)]), format: "der", type: "spki" }),
  };
}

/** The trusted comment, if `signature` is a valid signature of `message` by one of `keys`. Throws otherwise. */
export function verifyMinisign(message: Uint8Array, signature: string, keys: readonly string[]): string {
  const lines = signature.trim().split("\n");
  const [, sigLine, trustedLine, globalLine] = lines;
  if (sigLine === undefined || trustedLine === undefined || globalLine === undefined || !trustedLine.startsWith("trusted comment: ")) throw new MinisignError("malformed signature file");
  const sig = Buffer.from(sigLine.trim(), "base64");
  if (sig.length !== 74) throw new MinisignError("malformed signature");
  const alg = sig.subarray(0, 2).toString("latin1");
  const id = sig.subarray(2, 10).toString("hex");
  const pk = keys.map(parsePublicKey).find((k) => k.id === id);
  if (!pk) throw new MinisignError(`signed by key ${id}, which isn't trusted`);
  let signed: Uint8Array;
  if (alg === "ED") signed = createHash("blake2b512").update(message).digest();
  else if (alg === "Ed") signed = message;
  else throw new MinisignError(`unknown signature algorithm ${alg}`);
  if (!verify(null, signed, pk.key, sig.subarray(10))) throw new MinisignError("signature doesn't match");
  const trusted = trustedLine.slice("trusted comment: ".length);
  const global = Buffer.from(globalLine.trim(), "base64");
  if (!verify(null, Buffer.concat([sig.subarray(10), Buffer.from(trusted, "utf8")]), pk.key, global)) throw new MinisignError("trusted comment's signature doesn't match");
  return trusted;
}
