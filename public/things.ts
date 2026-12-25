/** Times in few words. */
export function timeAgo(at: number | undefined): string {
  if (at === undefined || at === 0) return "";
  const s = Math.max(0, Math.round((Date.now() - at) / 1000));
  if (s < 60) return `${String(s)}s`;
  if (s < 3600) return `${String(Math.floor(s / 60))}m`;
  if (s < 86400) return `${String(Math.floor(s / 3600))}h`;
  const d = new Date(at);
  return d.toLocaleDateString([], d.getFullYear() === new Date().getFullYear() ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "numeric" });
}

export function clock(at: number | undefined): string {
  return at === undefined ? "" : new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}
