/** Rewrites FEATURES.md's counts (section 4's matrix and section 5's tables and summary) from its section 2 rows. */
export {};
const file = process.argv[2] ?? "FEATURES.md";
const text = await Bun.file(file).text();
const groups: Record<string, string[]> = {
  chat: "DC SL TM ZU MX TG WA SG MS IM MM".split(" "),
  micro: "X BS MA TH".split(" "),
  forum: "RD DI LE HN TU".split(" "),
  photo: "IG TT YT PI SC BR TW".split(" "),
  gen: "FB LI".split(" "),
  notes: "NO OB LS RO AP ON KE EV CO AT".split(" "),
  other: "WC LN SU PT SE ND GD".split(" "),
};
const all = Object.values(groups).flat();
groups.all = all;
groups.social = [...groups.micro ?? [], ...groups.forum ?? [], ...groups.photo ?? [], ...groups.gen ?? []];
interface Row { area: string; who: Set<string>; proto: string }
const rows: Row[] = [];
for (const line of text.split("\n")) {
  const m = /^\| ([A-Z]+)-(\d+) \| [^|]* \| ([^|]*) \|/.exec(line);
  if (!m) continue;
  const proto = (line.split(" | ")[4] ?? "").trim()[0] ?? "?";
  const whoText = (m[3] ?? "").trim();
  if (whoText === "—" || !"YPN".includes(proto)) continue;
  const who = new Set<string>();
  for (const t of whoText.split(/\s+/)) {
    if (t.startsWith("@")) for (const p of groups[t.slice(1)] ?? []) who.add(p);
    else if (t.startsWith("-")) who.delete(t.slice(1));
    else who.add(t);
  }
  rows.push({ area: m[1] ?? "", who, proto });
}
const tally = (rs: Row[]) => ({ n: rs.length, Y: rs.filter((r) => r.proto === "Y").length, P: rs.filter((r) => r.proto === "P").length, N: rs.filter((r) => r.proto === "N").length });
// Halves round to even, as the counts were first made.
const even = (v: number) => (Math.abs(v - Math.trunc(v) - 0.5) < 1e-9 ? (Math.trunc(v) % 2 === 0 ? Math.trunc(v) : Math.trunc(v) + 1) : Math.round(v));
const pct = (t: { n: number; Y: number; P: number }) => `${String(even(((t.Y + t.P / 2) / t.n) * 100))}%`;
const areas = [...new Set(rows.map((r) => r.area))];
let out = text;
// Section 5, by area.
for (const a of areas) {
  const t = tally(rows.filter((r) => r.area === a));
  out = out.replace(new RegExp(`^(\\| [^|]* \\(${a}\\) \\| )\\d+ \\| \\d+ \\| \\d+ \\| \\d+ \\| \\d+% \\|$`, "m"), `$1${String(t.n)} | ${String(t.Y)} | ${String(t.P)} | ${String(t.N)} | ${pct(t)} |`);
}
const t = tally(rows);
out = out.replace(/^\| \*\*All\*\* \| \*\*\d+\*\* \| \*\*\d+\*\* \| \*\*\d+\*\* \| \*\*\d+\*\* \| \*\*\d+%\*\* \|$/m, `| **All** | **${String(t.n)}** | **${String(t.Y)}** | **${String(t.P)}** | **${String(t.N)}** | **${pct(t)}** |`);
// Section 5, by platform.
for (const p of all) {
  const x = tally(rows.filter((r) => r.who.has(p)));
  out = out.replace(new RegExp(`^(\\| [^|]* \\(${p}\\) \\| )\\d+ \\| \\d+ \\| \\d+ \\| \\d+ \\| \\d+% \\|$`, "m"), `$1${String(x.n)} | ${String(x.Y)} | ${String(x.P)} | ${String(x.N)} | ${pct(x)} |`);
}
// Section 4, the matrix: only between its heading and the next.
const m4 = out.indexOf("## 4. ");
const m5 = out.indexOf("## 5. ");
let matrix = out.slice(m4, m5);
for (const p of all) {
  const cells = areas.map((a) => {
    const x = tally(rows.filter((r) => r.area === a && r.who.has(p)));
    return x.n === 0 ? "" : `${String(x.Y)}+${String(x.P)}/${String(x.n)}`;
  });
  matrix = matrix.replace(new RegExp(`^\\| ${p} \\|.*\\|$`, "m"), `| ${p} | ${cells.join(" | ")} |`);
}
out = out.slice(0, m4) + matrix + out.slice(m5);
// Section 5's summary.
const share = (k: number) => `${String(Math.round((k / t.n) * 100))}%`;
out = out.replace(/the prototype has \*\*\d+ fully \(\d+%\)\*\*, \*\*\d+ partly \(\d+%\)\*\* and \*\*\d+ not at all \(\d+%\)\*\*\. Counting a partial as half, it covers \*\*\d+%\*\*/, `the prototype has **${String(t.Y)} fully (${share(t.Y)})**, **${String(t.P)} partly (${share(t.P)})** and **${String(t.N)} not at all (${share(t.N)})**. Counting a partial as half, it covers **${pct(t)}**`);
out = out.replace(/\d+% of features aren't fully there, \d+% aren't there at all, and with partials as half, \d+% is missing/, `${share(t.n - t.Y)} of features aren't fully there, ${share(t.N)} aren't there at all, and with partials as half, ${String(100 - Math.round(((t.Y + t.P / 2) / t.n) * 100))}% is missing`);
await Bun.write(file, out);
console.log("rewrote", JSON.stringify(t), pct(t));
