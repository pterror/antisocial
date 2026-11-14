/**
 * STARTTLS, TLS from the start and AUTH PLAIN against mailpit (from the flake's dev shell) on free
 * local ports, with certificates made by openssl for this run: an authority the sender is told to
 * trust, a certificate from it for this machine, one from it for another name, and a self-signed one.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import type { Subprocess } from "bun";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sendSmtp, SmtpError, type SmtpServer, type Tls, type Trust } from "../src/accounts/smtp.ts";

let dir = "";
let trust: Trust = {};
const started: Subprocess[] = [];

async function run(...args: string[]): Promise<void> {
  const p = Bun.spawn(args, { cwd: dir, stdout: "ignore", stderr: "pipe" });
  if ((await p.exited) !== 0) throw new Error(`${args.join(" ")}: ${await new Response(p.stderr).text()}`);
}

const KEY = ["-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes"];

/** A certificate from the test authority, as `name.pem` and `name.key`. */
async function issued(name: string, altNames: string): Promise<void> {
  await run("openssl", "req", ...KEY, "-subj", `/CN=${name}`, "-keyout", `${name}.key`, "-out", `${name}.csr`);
  await writeFile(join(dir, `${name}.ext`), `subjectAltName=${altNames}\nextendedKeyUsage=serverAuth\n`);
  await run("openssl", "x509", "-req", "-in", `${name}.csr`, "-CA", "ca.pem", "-CAkey", "ca.key", "-CAcreateserial", "-days", "1", "-extfile", `${name}.ext`, "-out", `${name}.pem`);
}

function freePort(): number {
  const s = Bun.serve({ port: 0, fetch: () => new Response() });
  const p = s.port ?? 0;
  void s.stop(true);
  return p;
}

interface Mailpit {
  port: number;
  web: string;
}

async function mailpit(...flags: string[]): Promise<Mailpit> {
  const port = freePort();
  const web = `http://127.0.0.1:${String(freePort())}`;
  const p = Bun.spawn(["mailpit", "--smtp", `127.0.0.1:${String(port)}`, "--listen", web.slice("http://".length), "--database", "", ...flags], { cwd: dir, stdout: "ignore", stderr: "ignore" });
  started.push(p);
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${web}/api/v1/messages`)).ok) return { port, web };
    } catch {
      // not up yet
    }
    await Bun.sleep(100);
  }
  throw new Error(`mailpit ${flags.join(" ")} didn't start`);
}

let starttls: Mailpit;
let implicit: Mailpit;
let selfSigned: Mailpit;
let otherName: Mailpit;
let noTls: Mailpit;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "smtp-tls-"));
  await run("openssl", "req", "-x509", ...KEY, "-days", "1", "-subj", "/CN=Test authority", "-addext", "basicConstraints=critical,CA:TRUE", "-addext", "keyUsage=critical,keyCertSign", "-keyout", "ca.key", "-out", "ca.pem");
  await issued("here", "IP:127.0.0.1");
  await issued("other", "DNS:mail.example.test");
  await run("openssl", "req", "-x509", ...KEY, "-days", "1", "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1", "-keyout", "self.key", "-out", "self.pem");
  await writeFile(join(dir, "auth"), "sender:right-password\n");
  trust = { ca: [await readFile(join(dir, "ca.pem"), "utf8")] };
  const auth = ["--smtp-auth-file", "auth"];
  [starttls, implicit, selfSigned, otherName, noTls] = await Promise.all([
    mailpit("--smtp-tls-cert", "here.pem", "--smtp-tls-key", "here.key", "--smtp-require-starttls", ...auth),
    mailpit("--smtp-tls-cert", "here.pem", "--smtp-tls-key", "here.key", "--smtp-require-tls", ...auth),
    mailpit("--smtp-tls-cert", "self.pem", "--smtp-tls-key", "self.key", "--smtp-require-tls", ...auth),
    mailpit("--smtp-tls-cert", "other.pem", "--smtp-tls-key", "other.key", "--smtp-require-starttls", ...auth),
    mailpit(),
  ]);
});

afterAll(async () => {
  for (const p of started) p.kill();
  await Promise.all(started.map((p) => p.exited));
  await rm(dir, { recursive: true, force: true });
});

const server = (m: Mailpit, tls: Tls, password = "right-password"): SmtpServer => ({ host: "127.0.0.1", port: m.port, tls, user: "sender", password });

const mail = (to: string) => ({ from: "node@example.test", to, subject: "Over TLS", text: "Hello.\n.A line starting with a dot." });

interface Listed {
  messages: { ID: string; To: { Address: string }[] }[];
}

async function received(m: Mailpit, to: string): Promise<string[]> {
  const list = (await (await fetch(`${m.web}/api/v1/messages`)).json()) as Listed;
  const mine = list.messages.filter((x) => x.To.some((t) => t.Address === to));
  return Promise.all(mine.map(async (x) => ((await (await fetch(`${m.web}/api/v1/message/${x.ID}`)).json()) as { Text: string }).Text));
}

/** The message the person is shown when sending fails. */
async function refusal(send: Promise<void>): Promise<string> {
  try {
    await send;
  } catch (e) {
    if (e instanceof SmtpError) return e.message;
    throw e;
  }
  throw new Error("it was sent");
}

test("STARTTLS with AUTH PLAIN delivers the message", async () => {
  await sendSmtp(server(starttls, "starttls"), mail("a@example.test"), trust);
  expect((await received(starttls, "a@example.test")).map((t) => t.trim())).toEqual(["Hello.\r\n.A line starting with a dot."]);
});

test("TLS from the start with AUTH PLAIN delivers the message", async () => {
  await sendSmtp(server(implicit, "tls"), mail("b@example.test"), trust);
  expect(await received(implicit, "b@example.test")).toHaveLength(1);
});

test("a self-signed certificate is refused, on this machine too", async () => {
  expect(await refusal(sendSmtp(server(selfSigned, "tls"), mail("c@example.test"), trust))).toBe(
    `The mail server at 127.0.0.1:${String(selfSigned.port)} has a certificate that no authority this node trusts vouches for (it may be self-signed), so the connection was refused. The mail server needs a certificate from a public authority, or whoever runs this node can trust its authority with NODE_EXTRA_CA_CERTS.`,
  );
  expect(await received(selfSigned, "c@example.test")).toHaveLength(0);
});

test("a server whose certificate trusts nothing this node trusts is refused: the test's authority isn't in the bundled roots", async () => {
  expect(await refusal(sendSmtp(server(starttls, "starttls"), mail("d@example.test")))).toContain("no authority this node trusts vouches for");
});

test("a certificate for another name is refused", async () => {
  expect(await refusal(sendSmtp(server(otherName, "starttls"), mail("e@example.test"), trust))).toBe("The mail server's certificate isn't for 127.0.0.1, so the connection was refused. Use the host name the certificate is for.");
  expect(await received(otherName, "e@example.test")).toHaveLength(0);
});

test("a wrong password is refused", async () => {
  expect(await refusal(sendSmtp(server(starttls, "starttls", "wrong-password"), mail("f@example.test"), trust))).toBe("The mail server refused the username or password.");
  expect(await refusal(sendSmtp(server(implicit, "tls", "wrong-password"), mail("f@example.test"), trust))).toBe("The mail server refused the username or password.");
  expect(await received(starttls, "f@example.test")).toHaveLength(0);
});

test("asking for STARTTLS from a server that doesn't offer it is refused", async () => {
  expect(await refusal(sendSmtp(server(noTls, "starttls"), mail("g@example.test"), trust))).toBe(`The mail server at 127.0.0.1:${String(noTls.port)} doesn't offer STARTTLS. Choose "TLS" for port 465, or "None" for a server on this machine.`);
  expect(await received(noTls, "g@example.test")).toHaveLength(0);
});
