/**
 * Sending one message over SMTP (RFC 5321) without authentication or TLS: enough for a local sink
 * (mailpit). A node sending real mail needs STARTTLS and AUTH, or a relay on localhost that has them.
 */
import { connect } from "node:net";

export interface Mail {
  from: string;
  to: string;
  subject: string;
  text: string;
}

export class SmtpError extends Error {}

const ADDRESS = /^[^\s<>@]+@[^\s<>@]+$/;

export function sendSmtp(server: { host: string; port: number }, mail: Mail): Promise<void> {
  if (!ADDRESS.test(mail.from) || !ADDRESS.test(mail.to)) return Promise.reject(new SmtpError("bad address"));
  if (/[\r\n]/.test(mail.subject)) return Promise.reject(new SmtpError("bad subject"));
  const body = mail.text.replace(/\r?\n/g, "\r\n").replace(/^\./gm, "..");
  const steps: [string | null, number][] = [
    [null, 220],
    ["EHLO antisocial", 250],
    [`MAIL FROM:<${mail.from}>`, 250],
    [`RCPT TO:<${mail.to}>`, 250],
    ["DATA", 354],
    [`From: <${mail.from}>\r\nTo: <${mail.to}>\r\nSubject: ${mail.subject}\r\nDate: ${new Date().toUTCString()}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${body}\r\n.`, 250],
    ["QUIT", 221],
  ];
  return new Promise((resolve, reject) => {
    const socket = connect(server.port, server.host);
    let buffered = "";
    let step = 0;
    const fail = (e: Error) => {
      socket.destroy();
      reject(e);
    };
    socket.setEncoding("utf8");
    socket.setTimeout(10_000, () => {
      fail(new SmtpError("timed out"));
    });
    socket.on("error", fail);
    socket.on("data", (chunk: string) => {
      buffered += chunk;
      // A reply ends at a line whose code is followed by a space; "250-" lines continue it.
      const lines = buffered.split("\r\n");
      const last = lines.findLast((l) => /^\d{3} /.test(l));
      if (last === undefined) return;
      buffered = "";
      const expected = steps[step]?.[1];
      if (Number(last.slice(0, 3)) !== expected) {
        fail(new SmtpError(`server said ${last}`));
        return;
      }
      step += 1;
      const next = steps[step];
      if (!next) {
        socket.end();
        resolve();
        return;
      }
      socket.write(`${next[0] ?? ""}\r\n`);
    });
  });
}
