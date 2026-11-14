/**
 * This browser's key for the node: an ECDSA P-256 key pair made by WebCrypto with its private half
 * not extractable, kept in IndexedDB. Only its public half and signatures leave the page. It signs
 * `antisocial device key v1\n<origin>\n<challenge>` (src/accounts/device-key.ts).
 */
import { post, value, type Answer } from "./api.ts";

function idb<T>(run: (store: IDBObjectStore) => IDBRequest<T>, mode: IDBTransactionMode): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("antisocial-account", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("keys");
    open.onerror = () => {
      reject(open.error ?? new Error("This browser wouldn't open its storage for the key."));
    };
    open.onsuccess = () => {
      const req = run(open.result.transaction("keys", mode).objectStore("keys"));
      req.onsuccess = () => {
        resolve(req.result);
      };
      req.onerror = () => {
        reject(req.error ?? new Error("This browser wouldn't keep the key."));
      };
    };
  });
}

async function deviceKey(make: boolean): Promise<CryptoKeyPair | null> {
  const held = (await idb((s) => s.get("device"), "readonly")) as CryptoKeyPair | undefined;
  if (held) return held;
  if (!make) return null;
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
  await idb((s) => s.put(pair, "device"), "readwrite");
  return pair;
}

/** Proves this browser's key to the node with `extra` (a signup, or `link`); `make` makes a key if there's none. */
export async function withDeviceKey(make: boolean, extra: object): Promise<Answer> {
  const pair = await deviceKey(make);
  if (!pair) return { ok: false, reason: "This browser has no key for this node. Sign in another way, then add this browser's key." };
  const asked = await value("device-key/challenge");
  if (!asked.ok) return asked;
  const challenge = String(asked.value.challenge);
  const text = `antisocial device key v1\n${location.origin}\n${challenge}`;
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, new TextEncoder().encode(text)));
  const signature = btoa(String.fromCharCode(...sig)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return post("device-key", { publicKey: await crypto.subtle.exportKey("jwk", pair.publicKey), challenge, signature, ...extra });
}
