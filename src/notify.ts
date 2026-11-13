/**
 * Telling systemd a service is ready (sd_notify READY=1), for units with `Type=notify`. Bun has no
 * Unix datagram socket, so this runs `systemd-notify` naming this process as the sender; the unit
 * needs `NotifyAccess=all`, since the message comes from a child. Does nothing outside systemd.
 */
export function notifyReady(status: string): void {
  if (process.env.NOTIFY_SOCKET === undefined) return;
  try {
    Bun.spawnSync(["systemd-notify", "--ready", `--pid=${String(process.pid)}`, `--status=${status}`]);
  } catch (e) {
    console.error("couldn't tell systemd this service is ready:", e instanceof Error ? e.message : e);
  }
}
