import fs from "node:fs";

const fail = (m) => { console.error("context-chart: " + m); process.exit(1); };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[c]));

const md = fs.readFileSync(0, "utf8").split(/\r?\n/);
const split = (l) => l.trim().replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/).map((x) => x.trim().replace(/\\\|/g, "|"));

let head = null;
const recs = [];
for (const line of md) {
  if (/^##\s+Excluded/i.test(line)) break;
  if (!line.trim().startsWith("|")) continue;
  const c = split(line);
  if (!head) { if (c[0] === "id" && c.includes("token reduction")) head = c; continue; }
  if (c.every((x) => /^:?-+:?$/.test(x))) continue;
  const g = (n) => c[head.indexOf(n)];
  const id = g("id"), mode = g("mode"), key = g("modelKey");
  if (id !== "agentic" || !["aa", "ab"].includes(mode)) continue;
  const m = /^(-?\d+(?:\.\d+)?)%$/.exec(g("token reduction") ?? "");
  const pairs = Number(g("valid pairs")), pb = Number(g("pass base")), pc = Number(g("pass cand"));
  if (!m || !Number.isSafeInteger(pairs) || pairs < 1 || !Number.isSafeInteger(pb) || !Number.isSafeInteger(pc)) continue;
  recs.push({ key: String(key).toLowerCase(), mode, val: Number(m[1]), pairs, pb, pc });
}
if (!head) fail("no results table found on stdin");
if (!recs.length) fail("no valid agentic rows");

const MODELS = [["haiku", "Haiku 5.5"], ["gemini", "Gemini 4 Neon"], ["kimi", "Kimi K3.1 Pro"], ["minimax", "MiniMax M4"]];
const mIdx = (k) => { const i = MODELS.findIndex(([n]) => k.includes(n)); return i < 0 ? MODELS.length : i; };
for (const r of recs) { r.mi = mIdx(r.key); r.name = r.mi < MODELS.length ? MODELS[r.mi][1] : "Other model"; }
recs.sort((a, b) => a.mi - b.mi || a.key.localeCompare(b.key) || (a.mode === "ab" ? -1 : 1) - (b.mode === "ab" ? -1 : 1));

// Axis
const vmin = Math.min(0, ...recs.map((r) => r.val)), vmax = Math.max(0, ...recs.map((r) => r.val));
const raw = (vmax - vmin || 1) / 5, p10 = 10 ** Math.floor(Math.log10(raw));
const step = [1, 2, 5, 10].map((f) => f * p10).find((s) => s >= raw);
const lo = Math.floor(vmin / step) * step, hi = Math.max(Math.ceil(vmax / step) * step, lo + step);

const W = 960, X0 = 270, X1 = 910, PAD = 78, RH = 50, TOP = 133;
const px0 = X0 + PAD, px1 = X1 - PAD;
const sx = (v) => px0 + ((v - lo) / (hi - lo)) * (px1 - px0);
const H = TOP + recs.length * RH + 90;
const zero = sx(0);
const fmt = (v) => (Math.abs(v) < 1e-9 ? "0" : String(+v.toFixed(6)));
const sgn = (v) => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(2) + "%";

const F = 'font-family="system-ui, -apple-system, Segoe UI, Helvetica, Arial, sans-serif"';
const o = [];
o.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="t d">`);
o.push(`<title id="t">Signed token reduction, baseline vs candidate, agentic task</title>`);
o.push(`<desc id="d">${esc("Horizontal bar chart of token reduction per model. " + recs.map((r) => `${r.name} ${r.mode === "aa" ? "AA control" : "AB dedup"}: ${sgn(r.val)}, ${r.pairs} pairs, passes baseline ${r.pb} candidate ${r.pc}.`).join(" "))}</desc>`);
o.push(`<rect width="${W}" height="${H}" fill="#ffffff"/>`);
o.push(`<text x="24" y="38" ${F} font-size="22" font-weight="700" fill="#111827">Token reduction in a three-file coding task</text>`);
o.push(`<text x="24" y="60" ${F} font-size="13" fill="#4b5563">Signed % = (baseline − candidate) / baseline. Positive means the candidate used fewer tokens.</text>`);
// legend
const leg = [["#4f46e5", "AB dedup, saves"], ["#ea580c", "AB dedup, more tokens"], ["#9ca3af", "AA control (same on both sides)"]];
let lx = 24;
for (const [c, t] of leg) {
  o.push(`<rect x="${lx}" y="76" width="12" height="12" rx="2" fill="${c}"/><text x="${lx + 18}" y="87" ${F} font-size="12" fill="#374151">${esc(t)}</text>`);
  lx += 18 + t.length * 6.6 + 24;
}
// grid
const bottom = TOP + recs.length * RH;
for (let v = lo; v <= hi + step / 1e6; v += step) {
  const x = sx(v).toFixed(1);
  o.push(`<line x1="${x}" y1="${TOP - 8}" x2="${x}" y2="${bottom}" stroke="#e5e7eb" stroke-width="1"/>`);
  o.push(`<text x="${x}" y="${bottom + 18}" ${F} font-size="12" fill="#6b7280" text-anchor="middle">${esc(fmt(v))}%</text>`);
}
// rows
recs.forEach((r, i) => {
  const y = TOP + i * RH, cy = y + RH / 2, aa = r.mode === "aa";
  const fill = aa ? "#9ca3af" : r.val >= 0 ? "#4f46e5" : "#ea580c";
  const xe = sx(r.val), bx = Math.min(zero, xe), bw = Math.max(Math.abs(xe - zero), 1.5);
  o.push(`<text x="24" y="${cy - 3}" ${F} font-size="14" font-weight="600" fill="${aa ? "#6b7280" : "#111827"}">${esc(r.name)} · ${aa ? "AA control" : "AB dedup"}</text>`);
  o.push(`<text x="24" y="${cy + 14}" ${F} font-size="12" fill="#6b7280">n=${r.pairs} pairs · pass base ${r.pb} / cand ${r.pc}</text>`);
  o.push(`<rect x="${bx.toFixed(1)}" y="${cy - 11}" width="${bw.toFixed(1)}" height="22" rx="3" fill="${fill}"/>`);
  const neg = r.val < 0;
  const tx = neg ? bx - 6 : bx + bw + 6;
  o.push(`<text x="${tx.toFixed(1)}" y="${cy + 5}" ${F} font-size="13" font-weight="600" fill="${aa ? "#6b7280" : "#111827"}" text-anchor="${neg ? "end" : "start"}">${esc(sgn(r.val))}</text>`);
});
// zero line
o.push(`<line x1="${zero.toFixed(1)}" y1="${TOP - 8}" x2="${zero.toFixed(1)}" y2="${bottom}" stroke="#111827" stroke-width="1.5"/>`);
o.push(`<text x="${zero.toFixed(1)}" y="${TOP - 14}" ${F} font-size="11" font-weight="600" fill="#111827" text-anchor="middle">0 (no change)</text>`);
o.push(`<text x="${((px0 + px1) / 2).toFixed(1)}" y="${bottom + 38}" ${F} font-size="12" fill="#374151" text-anchor="middle">Token reduction (%)</text>`);
o.push(`<text x="24" y="${H - 16}" ${F} font-size="12" fill="#4b5563">One JS fixture. Totals include failures. Compare pass counts before interpreting token savings.</text>`);
o.push(`</svg>`);
process.stdout.write(o.join("\n") + "\n");
