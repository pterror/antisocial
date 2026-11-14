/**
 * Sending one message over SMTP (RFC 5321), in plain text, upgraded by STARTTLS (RFC 3207), or over
 * TLS from the start (RFC 8314 §3.3), with AUTH PLAIN (RFC 4616) when credentials are given.
 * Certificates are checked against the host's name, except for a server on this machine.
 *
 * Every failure is an `SmtpError` whose message is plain words for the person who caused it.
 */
import { connect as connectPlain, type Socket } from "node:net";
import { connect as connectTls, type TLSSocket } from "node:tls";

export interface Mail {
  from: string;
  to: string;
  subject: string;
  text: string;
}

export type Tls = "none" | "starttls" | "tls";

export interface SmtpServer {
  host: string;
  port: number;
  tls: Tls;
  /** Empty for a server that takes mail without signing in. */
  user: string;
  password: string;
}

export class SmtpError extends Error {}

const ADDRESS = /^[^\s<>@]+@[^\s<>@]+$/;
const TIMEOUT_MS = 10_000;
const LOOPBACK = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

/** A connection read one reply at a time. */
class Conversation {
  private buffered = "";
  private waiting: { resolve: (reply: string) => void; reject: (e: Error) => void } | null = null;
  private failed: Error | null = null;

  constructor(
    private socket: Socket | TLSSocket,
    private readonly server: SmtpServer,
  ) {
    this.listen(socket);
  }

  private listen(socket: Socket | TLSSocket): void {
    socket.setEncoding("utf8");
    socket.setTimeout(TIMEOUT_MS, () => {
      this.fail(new SmtpError(`The mail server at ${where(this.server)} stopped answering for ${String(TIMEOUT_MS / 1000)} seconds.`));
    });
    socket.on("error", (e: Error) => {
      this.fail(plain(e, this.server));
    });
    socket.on("data", (chunk: string) => {
      this.buffered += chunk;
      this.deliver();
    });
  }

  private fail(e: Error): void {
    this.failed ??= e;
    this.socket.destroy();
    this.waiting?.reject(e);
    this.waiting = null;
  }

  private deliver(): void {
    if (this.waiting === null) return;
    // A reply ends at a line whose code is followed by a space; "250-" lines continue it.
    const lines = this.buffered.split("\r\n");
    const end = lines.findIndex((l) => /^\d{3}( |$)/.test(l));
    if (end < 0) return;
    const reply = lines.slice(0, end + 1).join("\n");
    this.buffered = lines.slice(end + 1).join("\r\n");
    const w = this.waiting;
    this.waiting = null;
    w.resolve(reply);
  }

  reply(): Promise<string> {
    if (this.failed) return Promise.reject(this.failed);
    return new Promise((resolve, reject) => {
      this.waiting = { resolve, reject };
      this.deliver();
    });
  }

  async say(line: string | null, expected: number, refused: (reply: string) => string): Promise<string> {
    if (line !== null) this.socket.write(`${line}\r\n`);
    const reply = await this.reply();
    if (Number(reply.slice(0, 3)) !== expected) throw new SmtpError(refused(reply.split("\n").at(-1) ?? reply));
    return reply;
  }

  async upgrade(): Promise<void> {
    const plainSocket = this.socket;
    plainSocket.removeAllListeners("data");
    plainSocket.removeAllListeners("error");
    plainSocket.setTimeout(0);
    const upgraded = connectTls({ socket: plainSocket, servername: this.server.host, rejectUnauthorized: !LOOPBACK.has(this.server.host) });
    this.socket = upgraded;
    this.listen(upgraded);
    await new Promise<void>((resolve, reject) => {
      upgraded.once("secureConnect", resolve);
      upgraded.once("error", reject);
    }).catch((e: unknown) => {
      throw e instanceof Error ? plain(e, this.server) : new SmtpError("The secure connection to the mail server failed.");
    });
  }

  end(): void {
    this.socket.end();
  }
}

const where = (s: SmtpServer) => `${s.host}:${String(s.port)}`;

/** What went wrong with the connection itself, in plain words. */
function plain(e: Error, s: SmtpServer): SmtpError {
  if (e instanceof SmtpError) return e;
  const code = (e as Error & { code?: string }).code ?? "";
  if (code === "ECONNREFUSED") return new SmtpError(`Nothing is taking mail at ${where(s)}. Check the host and port, and that the mail server is running.`);
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return new SmtpError(`The mail server's name, ${s.host}, couldn't be found.`);
  if (code === "ETIMEDOUT") return new SmtpError(`The mail server at ${where(s)} didn't answer.`);
  if (code.startsWith("ERR_SSL") || code.includes("CERT") || /certificate|ssl|tls/i.test(e.message)) return new SmtpError(`The secure connection to ${where(s)} failed (${e.message}). Check the TLS setting: port 465 is usually "TLS", 587 "STARTTLS".`);
  return new SmtpError(`Couldn't talk to the mail server at ${where(s)}: ${e.message}`);
}

export async function sendSmtp(server: SmtpServer, mail: Mail): Promise<void> {
  if (!ADDRESS.test(mail.from)) throw new SmtpError(`The sender address "${mail.from}" isn't an email address.`);
  if (!ADDRESS.test(mail.to)) throw new SmtpError(`"${mail.to}" isn't an email address.`);
  if (/[\r\n]/.test(mail.subject)) throw new SmtpError("The subject can't have line breaks.");
  const body = mail.text.replace(/\r?\n/g, "\r\n").replace(/^\./gm, "..");
  const socket = server.tls === "tls" ? connectTls({ host: server.host, port: server.port, servername: server.host, rejectUnauthorized: !LOOPBACK.has(server.host) }) : connectPlain(server.port, server.host);
  const c = new Conversation(socket, server);
  try {
    await c.say(null, 220, (r) => `The mail server at ${where(server)} didn't greet us (it said "${r}").`);
    let hello = await c.say("EHLO antisocial", 250, (r) => `The mail server refused our greeting: "${r}".`);
    if (server.tls === "starttls") {
      if (!/^250[- ]STARTTLS/im.test(hello)) throw new SmtpError(`The mail server at ${where(server)} doesn't offer STARTTLS. Choose "TLS" for port 465, or "None" for a server on this machine.`);
      await c.say("STARTTLS", 220, (r) => `The mail server refused STARTTLS: "${r}".`);
      await c.upgrade();
      hello = await c.say("EHLO antisocial", 250, (r) => `The mail server refused our greeting: "${r}".`);
    }
    if (server.user !== "") {
      if (!/^250[- ]AUTH\b.*\bPLAIN\b/im.test(hello)) throw new SmtpError(`The mail server at ${where(server)} doesn't offer signing in with a password here${server.tls === "none" ? " without TLS; choose STARTTLS or TLS" : ""}.`);
      const token = Buffer.from(`\0${server.user}\0${server.password}`).toString("base64");
      await c.say(`AUTH PLAIN ${token}`, 235, () => "The mail server refused the username or password.");
    }
    await c.say(`MAIL FROM:<${mail.from}>`, 250, (r) => `The mail server won't send from ${mail.from}: "${r}".`);
    await c.say(`RCPT TO:<${mail.to}>`, 250, (r) => `The mail server won't send to ${mail.to}: "${r}".`);
    await c.say("DATA", 354, (r) => `The mail server refused the message: "${r}".`);
    await c.say(`From: <${mail.from}>\r\nTo: <${mail.to}>\r\nSubject: ${mail.subject}\r\nDate: ${new Date().toUTCString()}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${body}\r\n.`, 250, (r) => `The mail server refused the message: "${r}".`);
    await c.say("QUIT", 221, () => "");
  } catch (e) {
    throw e instanceof Error ? plain(e, server) : new SmtpError("Sending the email failed.");
  } finally {
    c.end();
  }
}
