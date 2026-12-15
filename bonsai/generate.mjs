#!/usr/bin/env node
/* ═════════════════════════════════════════════════════════════════════
   Commit Bonsai → SVG
   Your contribution history, grown into a pixel bonsai — as a static,
   CSS-animated SVG that GitHub READMEs can display.

   Port of the <CommitBonsai /> React component: same data model, same
   seeded tree, same palettes. Canvas drawing becomes pixel runs in SVG
   paths; growth, falling leaves and snow become CSS animations.

   Usage:
     GITHUB_TOKEN=... node bonsai/generate.mjs --user kho5420 --out dist
     node bonsai/generate.mjs --user kho5420 --data contributions.json

   Options: --weeks 52  --season auto|spring|summer|autumn|winter
            --seed <name>  --label <text>
   No dependencies. Node 18+.
   ═════════════════════════════════════════════════════════════════════ */

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

/* ─────────────────────────── args ─────────────────────────── */

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith("--")) acc.push([a.slice(2), all[i + 1]?.startsWith("--") || all[i + 1] === undefined ? "true" : all[i + 1]]);
    return acc;
  }, []),
);
const USER = args.user;
const OUT = args.out ?? "dist";
const SEED = args.seed ?? USER ?? "bonsai";
const WEEKS = Math.max(8, Math.min(80, Number(args.weeks ?? 52)));
const SEASON_ARG = args.season ?? "auto";

/* ─────────────────────────── fetch ─────────────────────────── */

async function fetchContributions(login) {
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new Error("GITHUB_TOKEN is not set");
  const query = `query($login:String!){user(login:$login){contributionsCollection{contributionCalendar{weeks{contributionDays{date contributionCount}}}}}}`;
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { Authorization: `bearer ${token}`, "Content-Type": "application/json", "User-Agent": "commit-bonsai" },
    body: JSON.stringify({ query, variables: { login } }),
  });
  const json = await res.json();
  if (!res.ok || json.errors) throw new Error(`GitHub API: ${JSON.stringify(json.errors ?? json)}`);
  return json.data.user.contributionsCollection.contributionCalendar.weeks
    .flatMap((w) => w.contributionDays)
    .map((d) => ({ date: d.date, count: d.contributionCount }));
}

/* ─────────────────────────── data ─────────────────────────── */

const DAY = 864e5;
// "YYYY-MM-DD" → local midnight (avoids UTC parsing shifting the day)
const parse = (s) => { const [y, m, d] = s.slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d); };
const fmt = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

function toWeeks(data, n) {
  const byDay = new Map(data.map((d) => [d.date.slice(0, 10), d.count]));
  const end = data.length ? new Date(Math.max(...data.map((d) => +parse(d.date)))) : new Date();
  const endSun = addDays(end, -end.getDay());
  const out = [];
  for (let w = n - 1; w >= 0; w--) {
    const start = addDays(endSun, -w * 7);
    let count = 0, active = 0, days = 0;
    for (let d = 0; d < 7; d++) {
      const day = addDays(start, d);
      if (day > end) break;
      days++;
      const c = byDay.get(fmt(day)) ?? 0;
      count += c;
      if (c > 0) active++;
    }
    out.push({ start, count, active, perfect: days === 7 && active === 7 });
  }
  return out;
}

function streaks(data) {
  const days = new Set(data.filter((d) => d.count > 0).map((d) => d.date.slice(0, 10)));
  const sorted = Array.from(days).sort();
  let longest = 0, run = 0, prev = null;
  for (const d of sorted) {
    const t = parse(d);
    run = prev && fmt(addDays(prev, 1)) === d ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = t;
  }
  let current = 0;
  if (sorted.length) {
    let t = parse(sorted[sorted.length - 1]);
    while (days.has(fmt(t))) { current++; t = addDays(t, -1); }
  }
  return { longest, current };
}

/* ─────────────────────────── tree generation ─────────────────────────── */

function mulberry(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

const W = 128;
const H = 112;

function grow(seedStr, n) {
  const rnd = mulberry(hash(seedStr || "bonsai"));
  const r = (a, b) => a + rnd() * (b - a);
  const segs = [];
  const tips = [];
  let order = 0;

  const pts = [[64, 95]];
  const sway = [r(-9, -4), r(4, 10), r(-6, -2), r(-2, 3)];
  for (let i = 0; i < 4; i++) {
    const [px, py] = pts[pts.length - 1];
    pts.push([px + sway[i], py - r(9, 12)]);
  }
  for (let i = 0; i < pts.length - 1; i++) {
    segs.push({ x0: pts[i][0], y0: pts[i][1], x1: pts[i + 1][0], y1: pts[i + 1][1], w: 8 - i * 1.2, order: order++ });
  }

  const branch = (x, y, ang, budget, depth, w) => {
    if (budget <= 1 || depth > 7) { tips.push({ x, y, order: order++ }); return; }
    const k = budget >= 9 && depth < 2 ? 3 : 2;
    const cuts = [];
    let left = budget;
    for (let i = 0; i < k - 1; i++) {
      const share = Math.max(1, Math.round((left / (k - i)) * r(0.75, 1.25)));
      cuts.push(Math.min(share, left - (k - 1 - i)));
      left -= cuts[cuts.length - 1];
    }
    cuts.push(left);
    const spread = depth === 0 ? 46 : 30 - depth * 2;
    cuts.forEach((b, i) => {
      const off = -spread + (2 * spread * i) / (k - 1);
      let a = ang + (off + r(-9, 9)) * (Math.PI / 180);
      if (depth >= 1) a += Math.cos(a) >= 0 ? 0.12 : -0.12;
      const len = (5 + Math.log2(b + 1) * 4.2) * r(0.85, 1.15) * (depth === 0 ? 1.25 : 1);
      const nx = x + Math.cos(a) * len;
      const ny = y + Math.sin(a) * len * (depth === 0 ? 0.85 : 0.6);
      segs.push({ x0: x, y0: y, x1: nx, y1: ny, w: Math.max(1, w * 0.68), order: order++ });
      branch(nx, ny, a, b, depth + 1, Math.max(1, w * 0.68));
    });
  };
  const side = rnd() < 0.5 ? -1 : 1;
  const lowB = Math.max(1, Math.round(n * r(0.17, 0.23)));
  const midB = Math.max(1, Math.round(n * r(0.2, 0.26)));
  const topB = Math.max(1, n - lowB - midB);
  const limb = (pt, dir, b, w) => {
    const a = dir < 0 ? Math.PI + r(0.12, 0.38) : -r(0.12, 0.38);
    const len = 6 + Math.log2(b + 1) * 4.6;
    const nx = pt[0] + Math.cos(a) * len;
    const ny = pt[1] + Math.sin(a) * len * 0.5;
    segs.push({ x0: pt[0], y0: pt[1], x1: nx, y1: ny, w, order: order++ });
    branch(nx, ny, a + (dir < 0 ? 0.25 : -0.25), b, 1, w * 0.75);
  };
  limb(pts[2], side, lowB, 3.6);
  limb(pts[3], -side, midB, 3.1);
  const top = pts[pts.length - 1];
  branch(top[0], top[1], -Math.PI / 2, topB, 0, 3.4);

  const bx = 64, by = 95;
  let minX = bx, maxX = bx, minY = by;
  for (const sg of segs) { minX = Math.min(minX, sg.x1, sg.x0); maxX = Math.max(maxX, sg.x1, sg.x0); minY = Math.min(minY, sg.y1, sg.y0); }
  for (const tp of tips) { minX = Math.min(minX, tp.x - 9); maxX = Math.max(maxX, tp.x + 9); minY = Math.min(minY, tp.y - 7); }
  const sc = Math.min(1.25, (bx - 6) / Math.max(1, bx - minX), (W - 6 - bx) / Math.max(1, maxX - bx), (by - 8) / Math.max(1, by - minY));
  const fx = (x) => bx + (x - bx) * sc;
  const fy = (y) => by + (y - by) * sc;
  for (const sg of segs) { sg.x0 = fx(sg.x0); sg.x1 = fx(sg.x1); sg.y0 = fy(sg.y0); sg.y1 = fy(sg.y1); sg.w = Math.max(1, sg.w * Math.sqrt(sc)); }
  for (const tp of tips) { tp.x = fx(tp.x); tp.y = fy(tp.y); }
  tips.sort((a, b) => a.x - b.x);
  return { segs, tips, total: order };
}

/* ─────────────────────────── palettes ─────────────────────────── */

const PAL = {
  spring: { leaf: ["#2f6b2f", "#4c9a3c", "#86c75a"], bloom: ["#ffb7d5", "#ff8fbf", "#fff0f6"] },
  summer: { leaf: ["#1f4f2a", "#2f7a3a", "#4fa34a"], bloom: ["#fff5c2", "#ffe066", "#ffffff"] },
  autumn: { leaf: ["#7a2f10", "#c55a1c", "#f0a03a"], bloom: ["#ffd166", "#ff9f43", "#fff2c7"] },
  winter: { leaf: ["#1d3a2d", "#2b5540", "#3d6d51"], bloom: ["#ffd1e1", "#ff9fbf", "#ffffff"] },
};
const BARK = ["#2f2118", "#4f382a", "#6f5038"];
const SNOW = "#f4f7fb";

const THEMES = {
  light: { bg: "#ffffff", border: "#d0d7de", fg: "#1f2328", muted: "#59636e", shadow: "rgba(0,0,0,.14)", flake: "#9fb0c8" },
  dark: { bg: "#0d1117", border: "#30363d", fg: "#e6edf3", muted: "#8b949e", shadow: "rgba(0,0,0,.45)", flake: SNOW },
};

/* ─────────────────────────── pixel layers ─────────────────────────── */

/** A layer collects pixels; later puts overwrite earlier ones, like the canvas. */
function layer() {
  const px = new Map();
  return {
    px,
    put(x, y, c) {
      x = Math.round(x); y = Math.round(y);
      if (x < 0 || y < 0 || x >= W || y >= H) return;
      px.set(y * W + x, c);
    },
  };
}

/** Pixels → one <path> per color, merging horizontal runs. */
function toPaths(px, attrs = "") {
  const byColor = new Map();
  const keys = Array.from(px.keys()).sort((a, b) => a - b);
  let i = 0;
  while (i < keys.length) {
    const k = keys[i];
    const c = px.get(k);
    const y = Math.floor(k / W);
    const x = k % W;
    let len = 1;
    while (i + len < keys.length && keys[i + len] === k + len && Math.floor(keys[i + len] / W) === y && px.get(keys[i + len]) === c) len++;
    if (!byColor.has(c)) byColor.set(c, []);
    byColor.get(c).push(`M${x} ${y}h${len}v1h-${len}z`);
    i += len;
  }
  return Array.from(byColor, ([c, d]) => `<path${attrs} fill="${c}" d="${d.join("")}"/>`).join("");
}

function drawSeg(L, s) {
  const len = Math.hypot(s.x1 - s.x0, s.y1 - s.y0);
  const steps = Math.max(1, Math.ceil(len * 2));
  const rad = s.w / 2;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = s.x0 + (s.x1 - s.x0) * t;
    const y = s.y0 + (s.y1 - s.y0) * t;
    const rw = rad * (1 - t * 0.25);
    for (let dx = -Math.ceil(rw); dx <= Math.ceil(rw); dx++) {
      for (let dy = -Math.ceil(rw); dy <= Math.ceil(rw); dy++) {
        if (dx * dx + dy * dy > rw * rw + 0.6) continue;
        L.put(x + dx, y + dy, dx < -rw * 0.3 ? BARK[2] : dx > rw * 0.35 ? BARK[0] : BARK[1]);
      }
    }
  }
}

function drawPot(L, S) {
  for (let x = 40; x <= 88; x++) { L.put(x, 94, "#3d2b1f"); if ((x * 7) % 5 === 0) L.put(x, 93, S === "winter" ? SNOW : "#4f7a3a"); }
  for (let x = 34; x <= 94; x++) { L.put(x, 95, "#5a6d96"); L.put(x, 96, "#3b4a6b"); }
  for (let y = 97; y <= 104; y++) {
    const inset = Math.floor((y - 97) / 2);
    for (let x = 37 + inset; x <= 91 - inset; x++) L.put(x, y, x < 44 + inset ? "#4a5b80" : y === 104 ? "#222b40" : "#2d3a55");
  }
  for (let x = 44; x <= 84; x += 2) L.put(x, 100, "#3b4a6b");
  [[42, 105], [82, 105]].forEach(([x, y]) => { for (let i = 0; i < 4; i++) { L.put(x + i, y, "#222b40"); L.put(x + i, y + 1, "#1a2031"); } });
}

/** Foliage pad for one week; returns its radii (0 for a bare twig). */
function drawPad(L, tip, wk, i, max, S) {
  const P = PAL[S];
  const x0 = tip.x, y0 = tip.y;
  if (wk.count === 0) {
    L.put(x0 + 1, y0 - 1, BARK[1]); L.put(x0 + 2, y0 - 2, BARK[1]); L.put(x0 - 1, y0 - 1, BARK[1]);
    if (S === "winter") L.put(x0 + 2, y0 - 3, SNOW);
    return { rx: 0, ry: 0 };
  }
  const r = 1.6 + Math.sqrt(wk.count / max) * 4.4;
  const rx = r * 1.35;
  const ry = r * 0.78;
  const rnd = mulberry(hash(`${i}`) + 7);
  for (let y = Math.floor(-ry); y <= Math.ceil(ry); y++) {
    for (let x = Math.floor(-rx); x <= Math.ceil(rx); x++) {
      const d = (x * x) / (rx * rx) + (y * y) / (ry * ry);
      const edge = rnd();
      if (d > 1 || (d > 0.7 && edge < 0.35)) continue;
      const shade = y < -ry * 0.35 && x < rx * 0.3 ? 2 : y > ry * 0.35 ? 0 : 1;
      let c = P.leaf[shade];
      if (S === "autumn" && edge > 0.86) c = "#b8321f";
      L.put(x0 + x, y0 + y - 1, c);
      if (wk.perfect && edge > 0.82 && d < 0.85) L.put(x0 + x, y0 + y - 1, P.bloom[(x + y + 9) % 3 === 0 ? 2 : (x & 1) ? 1 : 0]);
    }
  }
  if (S === "winter") for (let x = Math.floor(-rx * 0.8); x <= Math.ceil(rx * 0.8); x++) L.put(x0 + x, y0 - ry - 1 + (Math.abs(x) / rx) * 1.5, SNOW);
  return { rx, ry };
}

/* ─────────────────────────── svg ─────────────────────────── */

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const n2 = (v) => Math.round(v * 100) / 100;

const GROW = 2.2; // seconds, same as the component's growth progress

function render({ contributions, seed, weeks, season, label, theme }) {
  const T = THEMES[theme];
  const data = toWeeks(contributions, weeks);
  const tree = grow(seed, weeks);
  const st = streaks(contributions);
  const month = data[data.length - 1].start.getMonth();
  const autoSeason = month >= 2 && month <= 4 ? "spring" : month >= 5 && month <= 7 ? "summer" : month >= 8 && month <= 10 ? "autumn" : "winter";
  const S = season === "auto" ? autoSeason : season;
  const P = PAL[S];
  const max = Math.max(1, ...data.map((w) => w.count));
  const fxRnd = mulberry(hash(`${seed}:fx`));

  const css = [];
  const parts = [];

  // pot
  const pot = layer();
  drawPot(pot, S);
  parts.push(toPaths(pot.px));

  // branches, in growth order
  css.push(`.g{animation:grow .18s ease-out backwards}@keyframes grow{from{opacity:0}}`);
  for (const s of tree.segs) {
    const L = layer();
    drawSeg(L, s);
    const delay = (s.order / (1.5 * tree.total)) * GROW;
    parts.push(`<g class="g" style="animation-delay:${n2(delay)}s">${toPaths(L.px)}</g>`);
  }

  // foliage pads, left → right
  css.push(`.p{animation:pop .4s cubic-bezier(.3,1.6,.5,1) backwards;transform-box:fill-box;transform-origin:50% 70%}@keyframes pop{from{transform:scale(0)}}`);
  const pads = [];
  tree.tips.forEach((tip, i) => {
    const wk = data[i];
    if (!wk) return;
    const L = layer();
    const { rx, ry } = drawPad(L, tip, wk, i, max, S);
    if (wk.count > 0) pads.push({ tip, wk, rx, ry });
    const delay = (0.55 + (0.45 * i) / tree.tips.length) * GROW;
    parts.push(`<g class="p" style="animation-delay:${n2(delay)}s">${toPaths(L.px)}</g>`);
  });

  // falling leaves: deterministic picks, looping. Steps keep motion on the pixel grid.
  const fx = [];
  const leafCount = S === "autumn" ? 16 : S === "spring" ? 7 : S === "summer" ? 3 : 2;
  const weighted = pads.flatMap((p) => Array(Math.max(1, Math.round((p.wk.count / max) * 6 + (S === "spring" && p.wk.perfect ? 6 : 0)))).fill(p));
  for (let i = 0; i < leafCount && weighted.length; i++) {
    const p = weighted[Math.floor(fxRnd() * weighted.length)];
    const x = Math.round(p.tip.x + (fxRnd() - 0.5) * p.rx);
    const y = Math.round(p.tip.y + p.ry * 0.5);
    const fall = Math.max(4, 93 - y);
    const drift = Math.round((fxRnd() - 0.5) * 12);
    const fallT = fall / (6 + fxRnd() * 5); // px/s like the canvas version
    const cycle = fallT + 6 + fxRnd() * 10; // fall, rest on soil, wait
    const c = S === "spring" && p.wk.perfect ? P.bloom[1] : P.leaf[1 + Math.floor(fxRnd() * 2)];
    const a = Math.round((fallT / cycle) * 100);
    const b = Math.round(((fallT + 5) / cycle) * 100);
    const name = `l${i}`;
    css.push(
      `@keyframes ${name}{0%{transform:translate(0,0);opacity:0}1%{opacity:1}${Math.round(a / 2)}%{transform:translate(${drift}px,${Math.round(fall / 2)}px)}` +
        `${a}%{transform:translate(${Math.round(drift / 2)}px,${fall}px);opacity:1}${b}%{transform:translate(${Math.round(drift / 2)}px,${fall}px);opacity:0}100%{transform:translate(${Math.round(drift / 2)}px,${fall}px);opacity:0}}`,
    );
    const steps = Math.max(2, Math.round(fall / 2));
    const delay = GROW + fxRnd() * 12;
    fx.push(`<rect class="fx" x="${x}" y="${y}" width="1" height="1" fill="${c}" style="opacity:0;animation:${name} ${n2(cycle)}s steps(${steps}) ${n2(delay)}s infinite"/>`);
  }

  // snow
  if (S === "winter") {
    css.push(`@keyframes sn{from{transform:translate(0,0)}50%{transform:translate(2px,56px)}to{transform:translate(0,114px)}}`);
    for (let i = 0; i < 26; i++) {
      const x = Math.round(fxRnd() * W);
      const dur = 114 / (5 + fxRnd() * 6);
      fx.push(`<rect class="fx" x="${x}" y="-2" width="1" height="1" fill="${T.flake}" fill-opacity=".85" style="animation:sn ${n2(dur)}s steps(57) ${n2(-fxRnd() * dur)}s infinite"/>`);
    }
  }

  // card
  const total = data.reduce((a, w) => a + w.count, 0);
  const best = data.reduce((a, w) => (w.count > a.count ? w : a), data[0]);
  const perfect = data.filter((w) => w.perfect).length;
  const title = label ?? `${seed}'s bonsai`;
  const SW = 544;
  const SH = 604;
  const sans = `-apple-system,BlinkMacSystemFont,'Segoe UI','Noto Sans',Helvetica,Arial,sans-serif`;
  const mono = `ui-monospace,SFMono-Regular,'SF Mono',Menlo,Consolas,monospace`;

  const stats = [
    ["TOTAL", total.toLocaleString("en-US")],
    ["BEST WEEK", String(best?.count ?? 0)],
    ["STREAK", `${st.current}d`],
    ["LONGEST", `${st.longest}d`],
  ]
    .map(([k, v], i) => {
      const cx = 16 + 64 + i * 128;
      return `<text x="${cx}" y="540" text-anchor="middle" class="m" font-size="15" font-weight="500" fill="${T.fg}">${esc(v)}</text>` +
        `<text x="${cx}" y="558" text-anchor="middle" class="s" font-size="10.5" letter-spacing="1" fill="${T.muted}">${k}</text>`;
    })
    .join("");

  const legend = [
    [20, P.leaf[1], "pad = commits"],
    [122, P.bloom[1], "blossom = perfect week"],
    [272, BARK[1], "bare = no commits"],
  ]
    .map(([x, c, t]) => `<rect x="${x}" y="582" width="8" height="8" rx="2" fill="${c}"/><text x="${x + 13}" y="590" class="s" font-size="11" fill="${T.muted}">${t}</text>`)
    .join("");

  const desc = `Bonsai grown from ${total} contributions over ${weeks} weeks. ${perfect} perfect weeks, longest streak ${st.longest} days.`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SW}" height="${SH}" viewBox="0 0 ${SW} ${SH}" role="img" aria-labelledby="t d">
<title id="t">${esc(title)}</title><desc id="d">${esc(desc)}</desc>
<style>.s{font-family:${sans}}.m{font-family:${mono}}${css.join("")}@media (prefers-reduced-motion:reduce){.g,.p{animation:none}.fx{display:none}}</style>
<rect x=".5" y=".5" width="${SW - 1}" height="${SH - 1}" rx="16" fill="${T.bg}" stroke="${T.border}"/>
<text x="20" y="36" class="s" font-size="14" font-weight="500" fill="${T.fg}">${esc(title)}</text>
<text x="${SW - 20}" y="36" text-anchor="end" class="m" font-size="10.5" letter-spacing="1.5" fill="${T.muted}">${weeks} WEEKS · ${S.toUpperCase()}</text>
<g transform="translate(16 52) scale(4)" shape-rendering="crispEdges">
<ellipse cx="64" cy="108" rx="34" ry="3" fill="${T.shadow}" shape-rendering="auto"/>
${parts.join("\n")}
${fx.join("\n")}
</g>
<line x1="16" y1="512" x2="${SW - 16}" y2="512" stroke="${T.border}"/>
${stats}
${legend}
<text x="${SW - 20}" y="590" text-anchor="end" class="s" font-size="11" fill="${T.muted}">← past · now →</text>
</svg>
`;
}

/* ─────────────────────────── main ─────────────────────────── */

const contributions = args.data ? JSON.parse(await readFile(args.data, "utf8")) : await fetchContributions(USER);
await mkdir(OUT, { recursive: true });
for (const theme of ["light", "dark"]) {
  const svg = render({ contributions, seed: SEED, weeks: WEEKS, season: SEASON_ARG, label: args.label, theme });
  const file = join(OUT, `bonsai-${theme}.svg`);
  await writeFile(file, svg);
  console.log(`${file}  ${(svg.length / 1024).toFixed(1)} KB`);
}
