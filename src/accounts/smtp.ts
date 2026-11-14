/**
 * Sending one message over SMTP (RFC 5321), in plain text, upgraded by STARTTLS (RFC 3207), or over
 * TLS from the start (RFC 8314 §3.3), with AUTH PLAIN (RFC 4616) when credentials are given.
 * A TLS connection is refused unless the server's certificate chains to a trusted authority and
 * names the host, on this machine as anywhere else.
 *
 * Every failure is an `SmtpError` whose message is plain words for the person who caused it.
 */
import { isIP, connect as connectPlain, type Socket } from "node:net";
import { connect as connectTls, type ConnectionOptions, type TLSSocket } from "node:tls";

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

/** Whose certificates a TLS connection accepts. */
export interface Trust {
  /** PEM certificates of the authorities trusted in place of the runtime's bundled roots; absent, the bundled roots. */
  ca?: string[];
}

export class SmtpError extends Error {}

const ADDRESS = /^[^\s<>@]+@[^\s<>@]+$/;
const TIMEOUT_MS = 10_000;

function tlsOptions(server: SmtpServer, trust: Trust): ConnectionOptions {
  // SNI carries host names only (RFC 6066 §3); the identity check still uses `host`.
  return { host: server.host, servername: isIP(server.host) === 0 ? server.host : undefined, ca: trust.ca, rejectUnauthorized: true };
}

/** A connection read one reply at a time. */
class Conversation {
  private buffered = "";
  private pending: ((reply: string) => void) | null = null;
  private onFail: ((e: Error) => void) | null = null;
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
    this.pending = null;
    this.onFail?.(e);
    this.onFail = null;
  }

  /** Settles when `start`'s callback is called, or rejects when the connection fails first. */
  private wait<T>(start: (resolve: (value: T) => void) => void): Promise<T> {
    if (this.failed) return Promise.reject(this.failed);
    return new Promise<T>((resolve, reject) => {
      this.onFail = reject;
      start((value) => {
        this.onFail = null;
        resolve(value);
      });
    });
  }

  private deliver(): void {
    if (this.pending === null) return;
    // A reply ends at a line whose code is followed by a space; "250-" lines continue it.
    const lines = this.buffered.split("\r\n");
    const end = lines.findIndex((l) => /^\d{3}( |$)/.test(l));
    if (end < 0) return;
    const reply = lines.slice(0, end + 1).join("\n");
    this.buffered = lines.slice(end + 1).join("\r\n");
    const p = this.pending;
    this.pending = null;
    p(reply);
  }

  reply(): Promise<string> {
    return this.wait<string>((resolve) => {
      this.pending = resolve;
      this.deliver();
    });
  }

  async say(line: string | null, expected: number, refused: (reply: string) => string): Promise<string> {
    if (line !== null) this.socket.write(`${line}\r\n`);
    const reply = await this.reply();
    if (Number(reply.slice(0, 3)) !== expected) throw new SmtpError(refused(reply.split("\n").at(-1) ?? reply));
    return reply;
  }

  async upgrade(trust: Trust): Promise<void> {
    const plainSocket = this.socket;
    plainSocket.removeAllListeners("data");
    plainSocket.removeAllListeners("error");
    plainSocket.setTimeout(0);
    // The session starts over after the handshake (RFC 3207 §4.2); plain text after the 220 may be injected.
    this.buffered = "";
    const upgraded = connectTls({ socket: plainSocket, ...tlsOptions(this.server, trust) });
    this.socket = upgraded;
    this.listen(upgraded);
    await this.wait<undefined>((resolve) => {
      upgraded.once("secureConnect", () => {
        resolve(undefined);
      });
    });
  }

  end(): void {
    this.socket.end();
  }
}

const where = (s: SmtpServer) => `${s.host}:${String(s.port)}`;

/** OpenSSL's verification results for a chain that doesn't reach a trusted authority. */
const UNTRUSTED = new Set(["DEPTH_ZERO_SELF_SIGNED_CERT", "SELF_SIGNED_CERT_IN_CHAIN", "UNABLE_TO_VERIFY_LEAF_SIGNATURE", "UNABLE_TO_GET_ISSUER_CERT", "UNABLE_TO_GET_ISSUER_CERT_LOCALLY"]);

/** What went wrong with the connection itself, in plain words. */
function plain(e: Error, s: SmtpServer): SmtpError {
  if (e instanceof SmtpError) return e;
  const code = (e as Error & { code?: string }).code ?? "";
  if (code === "ECONNREFUSED") return new SmtpError(`Nothing is taking mail at ${where(s)}. Check the host and port, and that the mail server is running.`);
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return new SmtpError(`The mail server's name, ${s.host}, couldn't be found.`);
  if (code === "ETIMEDOUT") return new SmtpError(`The mail server at ${where(s)} didn't answer.`);
  if (UNTRUSTED.has(code)) return new SmtpError(`The mail server at ${where(s)} has a certificate that no authority this node trusts vouches for (it may be self-signed), so the connection was refused. The mail server needs a certificate from a public authority, or whoever runs this node can trust its authority with NODE_EXTRA_CA_CERTS.`);
  if (code === "ERR_TLS_CERT_ALTNAME_INVALID") return new SmtpError(`The mail server's certificate isn't for ${s.host}, so the connection was refused. Use the host name the certificate is for.`);
  if (code === "CERT_HAS_EXPIRED") return new SmtpError(`The mail server at ${where(s)} has an expired certificate, so the connection was refused.`);
  if (code === "CERT_NOT_YET_VALID") return new SmtpError(`The mail server at ${where(s)} has a certificate that isn't valid yet, so the connection was refused. Check this machine's clock.`);
  if (code.startsWith("ERR_SSL") || code.includes("CERT") || /certificate|ssl|tls/i.test(e.message)) return new SmtpError(`The secure connection to ${where(s)} failed (${e.message}). Check the TLS setting: port 465 is usually "TLS", 587 "STARTTLS".`);
  return new SmtpError(`Couldn't talk to the mail server at ${where(s)}: ${e.message}`);
}

export async function sendSmtp(server: SmtpServer, mail: Mail, trust: Trust = {}): Promise<void> {
  if (!ADDRESS.test(mail.from)) throw new SmtpError(`The sender address "${mail.from}" isn't an email address.`);
  if (!ADDRESS.test(mail.to)) throw new SmtpError(`"${mail.to}" isn't an email address.`);
  if (/[\r\n]/.test(mail.subject)) throw new SmtpError("The subject can't have line breaks.");
  const body = mail.text.replace(/\r?\n/g, "\r\n").replace(/^\./gm, "..");
  const socket = server.tls === "tls" ? connectTls({ port: server.port, ...tlsOptions(server, trust) }) : connectPlain(server.port, server.host);
  const c = new Conversation(socket, server);
  try {
    await c.say(null, 220, (r) => `The mail server at ${where(server)} didn't greet us (it said "${r}").`);
    let hello = await c.say("EHLO antisocial", 250, (r) => `The mail server refused our greeting: "${r}".`);
    if (server.tls === "starttls") {
      if (!/^250[- ]STARTTLS/im.test(hello)) throw new SmtpError(`The mail server at ${where(server)} doesn't offer STARTTLS. Choose "TLS" for port 465, or "None" for a server on this machine.`);
      await c.say("STARTTLS", 220, (r) => `The mail server refused STARTTLS: "${r}".`);
      await c.upgrade(trust);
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
