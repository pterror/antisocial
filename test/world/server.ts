/**
 * The real server on a database of its own, for tests of the client and the pages. Needs
 * `DATABASE_URL` (a Postgres as `db/pg start` makes it) and a built server; without the first, tests
 * that use it are skipped, as `db`'s and `server`'s need it too.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, newKey, type ClientOptions, type Key, type Socket } from "../../client/index.ts";
import { devSignIn, makePerson, type Ask } from "../../client/session.ts";

const ROOT = join(import.meta.dir, "../..");
const url = process.env.DATABASE_URL;
const binary = process.env.WORLD_SERVER ?? [join(ROOT, "server/target/release/world-server"), join(ROOT, "server/target/debug/world-server")].find((f) => Bun.file(f).size > 0);

/** Whether there's what these tests need. */
export const canRun = url !== undefined && binary !== undefined;

export interface Server {
  readonly url: string;
  readonly database: string;
  /** Ends the process as if it had crashed; `start` brings it back on the same address. */
  kill(): Promise<void>;
  start(): Promise<void>;
  close(): Promise<void>;
}

async function run(cmd: string[], env: Record<string, string | undefined> = {}): Promise<void> {
  const p = Bun.spawn(cmd, { stdout: "ignore", stderr: "pipe", env: { ...process.env, ...env } });
  if ((await p.exited) !== 0) throw new Error(`${cmd.slice(0, 2).join(" ")}: ${await new Response(p.stderr).text()}`);
}

const freePort = (): number => {
  const s = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
  const { port } = s;
  void s.stop(true);
  return port ?? 0;
};

/** How long cleaning up may take, in ms: dropping a database writes out all of Postgres's memory first, which took 19 s on a busy disk. */
export const CLEANUP_MS = 120_000;

export async function startServer(o: { origins?: string[]; args?: string[] } = {}): Promise<Server> {
  if (url === undefined || binary === undefined) throw new Error("needs DATABASE_URL and a built server");
  const name = `ui_${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`;
  const at = new URL(url);
  const to = (user: string) => {
    const u = new URL(url);
    u.pathname = `/${name}`;
    u.username = user;
    return u.href;
  };
  const files = mkdtempSync(join(tmpdir(), "world-files-"));
  const login = `${name}_login`;
  await run(["psql", "-Xqd", at.href, "-c", `create database ${name}`]);
  await run([binary, "migrate", "--database-url", to(at.username)]);
  await run(["psql", "-Xqd", at.href, "-c", `create role ${login} login replication in role world_server`]);
  const port = freePort();
  let process_: ReturnType<typeof Bun.spawn> | undefined;
  const server: Server = {
    url: `http://127.0.0.1:${String(port)}`,
    database: to(at.username),
    async start() {
      process_ = Bun.spawn([binary, "serve", "--database-url", to(login), "--listen", `127.0.0.1:${String(port)}`, "--files", files, "--dev-sign-in", ...(o.origins === undefined ? [] : ["--origins", o.origins.join(",")]), ...(o.args ?? [])], { stdout: "ignore", stderr: process.env.SERVER_LOG === undefined ? "ignore" : "inherit", env: { ...process.env, RUST_LOG: process.env.SERVER_LOG ?? "warn" } });
      for (let i = 0; i < 200; i++) {
        if (await fetch(`${server.url}/sign-in`).then((r) => r.ok, () => false)) return;
        await Bun.sleep(50);
      }
      throw new Error("the server didn't start");
    },
    async kill() {
      process_?.kill("SIGKILL");
      await process_?.exited;
    },
    async close() {
      process_?.kill();
      await process_?.exited;
      await run(["psql", "-Xqd", at.href, "-c", `drop database ${name} with (force)`, "-c", `drop role ${login}`]);
      rmSync(files, { recursive: true, force: true });
    },
  };
  await server.start();
  return server;
}

export interface Someone {
  person: Key;
  ask: Ask;
  /** A client of theirs; as many as they have screens. */
  client(o?: Partial<ClientOptions>): Client;
}

/** A connection that a test can cut, and keep from coming back. */
export class Wire {
  cut = false;
  private readonly open = new Set<WebSocket>();
  constructor(private readonly url: string, private readonly token: string) {}
  socket = (): Socket => {
    if (this.cut) throw new Error("no network");
    const ws = new WebSocket(this.url, { headers: { authorization: `Bearer ${this.token}` } } as never);
    this.open.add(ws);
    return ws as unknown as Socket;
  };
  /** Cuts it, or lets it be made again. */
  set(cut: boolean): void {
    this.cut = cut;
    if (!cut) return;
    for (const ws of this.open) ws.close();
    this.open.clear();
  }
}

/** Makes an account with a person of that name. */
export async function someone(server: Pick<Server, "url">, name: string, handle?: string): Promise<Someone & { wire: () => Wire }> {
  const { token } = await devSignIn((path, init) => fetch(server.url + path, init), { token: true });
  if (token === undefined) throw new Error("no token");
  const ask: Ask = (path, init = {}) => fetch(server.url + path, { ...init, headers: { ...(init.headers as Record<string, string> | undefined), authorization: `Bearer ${token}` } });
  const person = newKey();
  await makePerson(ask, { name, key: person, ...(handle === undefined ? {} : { handle }) });
  const wire = () => new Wire(`${server.url.replace("http", "ws")}/live?as=${person}`, token);
  return { person, ask, wire, client: (o = {}) => new Client({ person, socket: wire().socket, ask, ...o }) };
}

/** Waits until something is so. */
export async function until(is: () => unknown, why: string, ms = 5000): Promise<void> {
  const end = Date.now() + ms;
  while (!is()) {
    if (Date.now() > end) throw new Error(`never happened: ${why}`);
    await Bun.sleep(5);
  }
}
