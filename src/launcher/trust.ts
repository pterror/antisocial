/**
 * Whom a launcher trusts to say what a release is. Several roots can be configured at once, and
 * every configured root must accept a manifest (and, for roots that sign archives, each archive)
 * before anything from it is installed. No roots means nothing is trusted.
 *
 * - `minisign`: the manifest's detached signature (`<manifest url>.minisig`) by one of `keys`.
 * - `sigstore`: a GitHub artifact attestation (Sigstore) of the file, made by a workflow in
 *   `repo`, checked by `gh attestation verify`.
 * - `release-identity`: a hook for a release identity inside the network: `command` is run with
 *   the file's path appended and accepts it by exiting 0. Nothing in the network implements it yet.
 */
import { verifyMinisign } from "./minisign.ts";

export type Root = { kind: "minisign"; keys: string[] } | { kind: "sigstore"; repo: string } | { kind: "release-identity"; command: string[] };

export class TrustError extends Error {}

export interface TrustNeeds {
  /** The bytes at `url`, or null if there are none. */
  fetch: (url: string) => Promise<Uint8Array | null>;
  /** Runs a command; its exit code. */
  run: (argv: string[]) => Promise<number>;
}

/** Checks the manifest at `url` (its bytes in `manifest`, also saved at `path`) against every root; throws on the first refusal. */
export async function trustManifest(roots: readonly Root[], url: string, manifest: Uint8Array, path: string, n: TrustNeeds): Promise<void> {
  if (roots.length === 0) throw new TrustError("no trust roots are configured, so no release can be trusted");
  for (const root of roots) {
    switch (root.kind) {
      case "minisign": {
        const sig = await n.fetch(`${url}.minisig`);
        if (sig === null) throw new TrustError(`no minisign signature at ${url}.minisig`);
        try {
          verifyMinisign(manifest, new TextDecoder().decode(sig), root.keys);
        } catch (e) {
          throw new TrustError(`minisign: ${e instanceof Error ? e.message : String(e)}`);
        }
        break;
      }
      case "sigstore":
      case "release-identity":
        await trustFile(root, path, n);
    }
  }
}

/** Checks an archive (already matched against the manifest's hash) against every root that signs archives. */
export async function trustArchive(roots: readonly Root[], path: string, n: TrustNeeds): Promise<void> {
  for (const root of roots) if (root.kind !== "minisign") await trustFile(root, path, n);
}

async function trustFile(root: Exclude<Root, { kind: "minisign" }>, path: string, n: TrustNeeds): Promise<void> {
  const argv = root.kind === "sigstore" ? ["gh", "attestation", "verify", path, "--repo", root.repo] : [...root.command, path];
  const code = await n.run(argv).catch(() => -1);
  if (code !== 0) throw new TrustError(`${root.kind}: \`${argv.join(" ")}\` refused ${path} (exit ${String(code)})`);
}
