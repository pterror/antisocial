/**
 * A channel's manifest: the versions a channel offers, newest first, and each one's archive per
 * platform. Signed as a whole (see trust.ts); an archive is trusted by its hash in the manifest.
 *
 *   { "channel": "stable",
 *     "versions": [{ "version": "0.8.0",
 *                    "protocol": { "speaks": 2, "oldest": 1 },
 *                    "data": { "reads": [1], "writes": 1 },
 *                    "archives": { "linux-x64": { "url": "…", "sha256": "<hex>", "size": 123 } } }] }
 *
 * `url` may be relative to the manifest's own URL. Platforms are `<process.platform>-<process.arch>`.
 */
export class ManifestError extends Error {}

export interface Archive {
  url: string;
  sha256: string;
  size: number;
}

export interface Release {
  version: string;
  protocol: { speaks: number; oldest: number };
  data: { reads: number[]; writes: number };
  archives: Record<string, Archive>;
}

export interface Manifest {
  channel: string;
  versions: Release[];
}

export const platform = (): string => `${process.platform}-${process.arch}`;

const obj = (v: unknown, what: string): Record<string, unknown> => {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new ManifestError(`${what} is not an object`);
  return v as Record<string, unknown>;
};
const str = (v: unknown, what: string): string => {
  if (typeof v !== "string" || v === "") throw new ManifestError(`${what} is not a string`);
  return v;
};
const int = (v: unknown, what: string): number => {
  if (typeof v !== "number" || !Number.isInteger(v) || v < 0) throw new ManifestError(`${what} is not a whole number`);
  return v;
};

export function decodeManifest(bytes: Uint8Array): Manifest {
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new ManifestError("the manifest isn't JSON");
  }
  const m = obj(parsed, "the manifest");
  if (!Array.isArray(m.versions)) throw new ManifestError("versions is not a list");
  return {
    channel: str(m.channel, "channel"),
    versions: m.versions.map((v: unknown, i): Release => {
      const r = obj(v, `versions[${String(i)}]`);
      const p = obj(r.protocol, "protocol");
      const d = obj(r.data, "data");
      if (!Array.isArray(d.reads)) throw new ManifestError("data.reads is not a list");
      const archives: Record<string, Archive> = {};
      for (const [k, a] of Object.entries(obj(r.archives, "archives"))) {
        const o = obj(a, `archive ${k}`);
        const sha256 = str(o.sha256, "sha256");
        if (!/^[0-9a-f]{64}$/.test(sha256)) throw new ManifestError(`archive ${k}'s sha256 isn't a SHA-256 in hex`);
        archives[k] = { url: str(o.url, "url"), sha256, size: int(o.size, "size") };
      }
      return {
        version: str(r.version, "version"),
        protocol: { speaks: int(p.speaks, "protocol.speaks"), oldest: int(p.oldest, "protocol.oldest") },
        data: { reads: d.reads.map((x) => int(x, "data.reads")), writes: int(d.writes, "data.writes") },
        archives,
      };
    }),
  };
}
