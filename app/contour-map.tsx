// Hero backdrop: a loss landscape L(θ) shaped by the build itself, traced as contour lines with marching squares.
// The valley floor winds from θ₀ down to the minimum, and every journal session moves the descent along it:
// longer sessions take bigger steps, and the longest break between sessions flattens into a plateau.
// The latest session sits part of the way down; the rest of the route to the minimum is still ahead.
// Hover or focus a session to see it and light up its contour, click to read it.
import { formatDuration } from "@/lib/markdown";

const W = 1400;
const H = 760;

// Valley floor: one long sweep in from the top edge, over the heading, round the right-hand bend and down to
// the minimum. Wide screens crop the map top and bottom (preserveAspectRatio slice), so the first stretch can
// sit off screen: sessions start just below the nav on a 1900×835 window (START), and the stretch
// before that fades in from the edge.
const CTRL = [[590, 30], [665, 105], [760, 172], [880, 208], [1000, 218], [1120, 205], [1240, 228], [1325, 285], [1335, 345], [1280, 385], [1150, 426], [1110, 480], [1170, 540], [1290, 565]] as const;
const START = 0.095;
const TOP_LOSS = 1.8;
const LEVELS = 24; // contour every 0.1
const SAT = 2.6; // far from the valley the loss levels off, so other hills fill the rest of the map
// Two shallow basins elsewhere on the map, under the text: other local minima the descent never visits.
const DIPS = [[240, 620, 170, 1.3], [800, 840, 150, 0.9]] as const;
const STEP = 0.1;

function catmull(p: readonly (readonly number[])[], steps = 40) {
  const P = (i: number) => p[Math.min(Math.max(i, 0), p.length - 1)];
  const out: number[][] = [];
  for (let i = 0; i < p.length - 1; i++) for (let j = 0; j < steps; j++) {
    const t = j / steps, [a, b, c, d] = [P(i - 1), P(i), P(i + 1), P(i + 2)];
    out.push([0, 1].map((k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3)));
  }
  out.push([...p[p.length - 1]]);
  return out;
}

// Even spacing by arc length, so s ∈ [0, 1] is the fraction of the way down the valley.
function resample(p: number[][], n: number) {
  const cum = [0];
  for (let i = 1; i < p.length; i++) cum.push(cum[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
  const out: number[][] = [];
  for (let i = 0, j = 0; i < n; i++) {
    const target = (i / (n - 1)) * cum[cum.length - 1];
    while (j < p.length - 2 && cum[j + 1] < target) j++;
    const t = (target - cum[j]) / (cum[j + 1] - cum[j] || 1);
    out.push([p[j][0] + t * (p[j + 1][0] - p[j][0]), p[j][1] + t * (p[j + 1][1] - p[j][1])]);
  }
  return out;
}

const SPINE = resample(catmull(CTRL), 241);
const N = SPINE.length;
const point = (s: number) => {
  const f = Math.min(Math.max(s, 0), 1) * (N - 1), i = Math.min(Math.floor(f), N - 2), t = f - i;
  return [SPINE[i][0] + t * (SPINE[i + 1][0] - SPINE[i][0]), SPINE[i][1] + t * (SPINE[i + 1][1] - SPINE[i][1])] as const;
};
const along = (a: number, b: number) => {
  const mid = SPINE.slice(Math.ceil(a * (N - 1)), Math.floor(b * (N - 1)) + 1);
  return `M${[point(a), ...mid, point(b)].map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join("L")}`;
};

// Ramer–Douglas–Peucker, so each contour keeps only the points it needs.
function simplify(p: number[][], eps: number) {
  const keep = new Uint8Array(p.length);
  keep[0] = keep[p.length - 1] = 1;
  const stack = [[0, p.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop()!;
    const [ax, ay] = p[s], [bx, by] = p[e];
    const len = Math.hypot(bx - ax, by - ay) || 1;
    let md = 0, mi = -1;
    for (let i = s + 1; i < e; i++) {
      const d = Math.abs((bx - ax) * (ay - p[i][1]) - (ax - p[i][0]) * (by - ay)) / len;
      if (d > md) { md = d; mi = i; }
    }
    if (md > eps) { keep[mi] = 1; stack.push([s, mi], [mi, e]); }
  }
  return p.filter((_, i) => keep[i]);
}

type Contour = { d: string; lv: number };

// The loss: depth along the valley floor plus a parabola across it, blended over the whole floor with a
// soft minimum so the winding valley stays smooth where its bends come close to each other.
function landscape(plateau: number | null) {
  const slope = SPINE.map((_, i) => {
    const s = i / (N - 1);
    const flat = plateau === null ? 1 : 1 - 0.92 * Math.exp(-(((s - plateau) / 0.045) ** 2));
    // Steep early, flatter later, like real training, and a rounded bowl at the bottom.
    return flat * (1 - s) ** 0.8 * (1 - Math.exp(-(((1 - s) / 0.1) ** 2)));
  });
  const depth = new Array<number>(N).fill(0);
  for (let i = N - 2; i >= 0; i--) depth[i] = depth[i + 1] + slope[i];
  const idx = SPINE.map((_, i) => i).filter((i) => i % 2 === 0);
  const K = 0.2 / 85 ** 2, TAU = 0.07, g = new Float64Array(idx.length);
  const raw = (x: number, y: number) => {
    let lo = Infinity;
    idx.forEach((i, j) => {
      const dx = x - SPINE[i][0], dy = y - SPINE[i][1];
      g[j] = (depth[i] / depth[0]) * TOP_LOSS + K * (dx * dx + dy * dy);
      if (g[j] < lo) lo = g[j];
    });
    let sum = 0;
    for (const v of g) sum += Math.exp(-(v - lo) / TAU);
    const valley = lo - TAU * Math.log(sum);
    return SAT * Math.tanh(valley / SAT) - DIPS.reduce((t, [cx, cy, r, a]) => t + a * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * r * r)), 0);
  };

  // Marching squares over a grid reaching past the viewBox. Its border is walled off, so every contour closes
  // into a loop that can be filled: the fills stack up darker towards the minimum.
  const S = 10, PAD = 220;
  const NX = Math.ceil((W + 2 * PAD) / S) + 1, NY = Math.ceil((H + 2 * PAD) / S) + 1;
  const gx = (i: number) => -PAD + i * S, gy = (j: number) => -PAD + j * S;
  const f = new Float64Array(NX * NY);
  let fmin = Infinity;
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    const wall = i === 0 || j === 0 || i === NX - 1 || j === NY - 1;
    f[j * NX + i] = wall ? 1e9 : raw(gx(i), gy(j));
    if (!wall) fmin = Math.min(fmin, f[j * NX + i]);
  }
  for (let i = 0; i < f.length; i++) f[i] -= fmin;

  const contours: Contour[] = [];
  for (let lv = LEVELS; lv >= 1; lv--) { // outermost first, so inner fills land on top
    const v = lv * STEP;
    // Edge ids: horizontal edge (i,j)-(i+1,j) is j*NX+i, vertical edge (i,j)-(i,j+1) is NX*NY + j*NX+i.
    const at = (id: number) => {
      const vert = id >= NX * NY, r = vert ? id - NX * NY : id, i = r % NX, j = (r - i) / NX;
      const va = f[r], vb = f[vert ? r + NX : r + 1], t = (v - va) / (vb - va);
      return vert ? [gx(i), gy(j) + t * S] : [gx(i) + t * S, gy(j)];
    };
    const adj = new Map<number, number[]>();
    const link = (p: number, q: number) => {
      adj.set(p, [...(adj.get(p) ?? []), q]);
      adj.set(q, [...(adj.get(q) ?? []), p]);
    };
    for (let j = 0; j < NY - 1; j++) for (let i = 0; i < NX - 1; i++) {
      const tl = f[j * NX + i], tr = f[j * NX + i + 1], br = f[(j + 1) * NX + i + 1], bl = f[(j + 1) * NX + i];
      const c = (tl < v ? 1 : 0) | (tr < v ? 2 : 0) | (br < v ? 4 : 0) | (bl < v ? 8 : 0);
      if (c === 0 || c === 15) continue;
      const T = j * NX + i, B = T + NX, L = NX * NY + j * NX + i, R = L + 1;
      if (c === 5 || c === 10) { // saddle: the centre value decides which corners are cut off
        const low = (tl + tr + br + bl) / 4 < v;
        if ((c === 5) === low) { link(T, R); link(B, L); } else { link(T, L); link(R, B); }
        continue;
      }
      const e = [[T, (tl < v) !== (tr < v)], [R, (tr < v) !== (br < v)], [B, (bl < v) !== (br < v)], [L, (tl < v) !== (bl < v)]]
        .filter(([, x]) => x).map(([id]) => id as number);
      link(e[0], e[1]);
    }
    const seen = new Set<number>();
    for (const start of adj.keys()) {
      if (seen.has(start)) continue;
      const loop: number[][] = [];
      let prev = -1, cur = start;
      while (!seen.has(cur)) {
        seen.add(cur);
        loop.push(at(cur));
        const [n1, n2] = adj.get(cur)!;
        [prev, cur] = [cur, n1 !== prev ? n1 : n2];
      }
      const xs = loop.map((p) => p[0]), ys = loop.map((p) => p[1]);
      if (Math.max(...xs) < 0 || Math.min(...xs) > W || Math.max(...ys) < 0 || Math.min(...ys) > H) continue;
      const pts = simplify(loop, 0.6);
      contours.push({ d: `M${pts.map(([x, y]) => `${Math.round(x)} ${Math.round(y)}`).join("L")}Z`, lv });
    }
  }
  const loss = (x: number, y: number) => raw(x, y) - fmin;
  return { contours, loss };
}

// The landscape only changes when the plateau moves, i.e. when the journal changes.
const cache = new Map<string, ReturnType<typeof landscape>>();
const getLandscape = (plateau: number | null) => {
  const key = plateau === null ? "none" : plateau.toFixed(4);
  if (!cache.has(key)) cache.set(key, landscape(plateau));
  return cache.get(key)!;
};

export type Waypoint = { slug: string; title: string; date: string; minutes: number };

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Europe/Berlin" });
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);

// How far down the valley a session sits, from the hours worked up to and including it (plus a little per
// session, so short ones still move). It depends only on the sessions before it, so new sessions extend the
// line along the route instead of reshuffling the old ones.
const GOAL_HOURS = 145; // calibration knob: rough total effort for the project; raise it if the line nears the end too soon
const progress = (hours: number, count: number) => START + (0.97 - START) * Math.tanh((hours + 1.5 * count) / GOAL_HOURS);

export function ContourMap({ sessions }: { sessions: Waypoint[] }) {
  if (!sessions.length) return null;
  const n = sessions.length;
  let hours = 0;
  const sPos = sessions.map((s, k) => {
    hours += s.minutes / 60;
    return progress(hours, k + 1);
  });
  // Keep the latest (green) dot clear of the one before it: at least 14 map units further along the line.
  const spineLength = (N - 1) * Math.hypot(SPINE[1][0] - SPINE[0][0], SPINE[1][1] - SPINE[0][1]);
  if (n > 1) sPos[n - 1] = Math.max(sPos[n - 1], sPos[n - 2] + 14 / spineLength);

  // The longest break between sessions, if over a month, is a plateau in the landscape.
  let gapK = -1, gapMs = 30 * 86_400_000;
  for (let k = 0; k < n - 1; k++) {
    const g = Date.parse(sessions[k + 1].date) - Date.parse(sessions[k].date);
    if (g > gapMs) { gapMs = g; gapK = k; }
  }
  const { contours, loss } = getLandscape(gapK >= 0 ? (sPos[gapK] + sPos[gapK + 1]) / 2 : null);

  const way = sPos.map(point);
  const last = sPos[n - 1];
  const [mx, my] = point(1);
  const longest = Math.max(...sessions.map((s) => s.minutes), 1);
  const level = (s: number) => `l${Math.min(Math.max(Math.round(loss(...point(s)) / STEP), 1), LEVELS)}`;
  // Hit areas never cover a neighbour's dot, so every session stays hoverable where they bunch up.
  const gap = (i: number, j: number) => (way[j] ? Math.hypot(way[i][0] - way[j][0], way[i][1] - way[j][1]) : Infinity);
  const hitR = (i: number) => Math.max(3, Math.min(16, gap(i, i - 1) / 2, gap(i, i + 1) / 2));
  // Dots pop in as the drawn line reaches them (the line eases out like cubic-bezier(.5,1,.89,1), roughly 1-(1-t)²).
  const reach = (s: number) => 0.9 + 2.4 * (1 - Math.sqrt(1 - s / last));

  // Hovering a session lights up the contour at its loss.
  const used = [...new Set(sPos.map(level))];
  const highlight = used.map((l) => `.hero:has(.wp[data-lv=${l}]:is(:hover,:focus-visible)) .contours [data-lv=${l}]`).join(",");

  return (
    <>
      {/* The landscape always stays under the hero text. */}
      <svg className="contour-map" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
        <style>{`${highlight}{stroke:var(--lime);stroke-width:2}`}</style>
        <g className="contours">
          {contours.map((c, i) => (
            <path
              key={i}
              d={c.d}
              pathLength={1}
              data-lv={`l${c.lv}`}
              className={c.lv % 5 === 0 ? "index-line" : undefined}
              style={{ "--d": `${(0.05 + (c.lv / LEVELS) * 1.1).toFixed(2)}s` } as React.CSSProperties}
            />
          ))}
        </g>
        <path d={along(last, 1)} className="to-go" />
        <defs>
          {/* Fades the line in from the edge of the map up to the first session. */}
          <linearGradient id="lead-in-g" gradientUnits="userSpaceOnUse" x1={SPINE[0][0]} y1={SPINE[0][1]} x2={point(START)[0]} y2={point(START)[1]}>
            <stop offset="0" stopColor="#fff" stopOpacity="0" />
            <stop offset="1" stopColor="#fff" />
          </linearGradient>
          <mask id="lead-in" maskUnits="userSpaceOnUse" x="0" y="0" width={W} height={H}>
            <rect width={W} height={H} fill="url(#lead-in-g)" />
          </mask>
        </defs>
        <g mask="url(#lead-in)">
          <path d={along(0, last)} className="trail" pathLength={1} />
          <path d={along(0, last)} className="gleam" pathLength={1} />
        </g>
        <g className="map-labels">
          {/* The goal: a survey target, a ring with a centre point and four ticks. */}
          <g className="min-mark">
            <circle cx={mx} cy={my} r={9} />
            <circle cx={mx} cy={my} r={2.5} className="min-centre" />
            <path d={`M${mx},${my - 17}v5M${mx},${my + 12}v5M${mx - 17},${my}h5M${mx + 12},${my}h5`} />
          </g>
          <text x={mx} y={my + 38} className="map-label centre">min L(θ)</text>
        </g>
      </svg>
      {/* Sessions on their own layer, so a hovered tooltip can rise above the text without the contours. */}
      <svg className="contour-map map-points" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMaxYMid slice" role="group" aria-label="Build sessions on the way down the loss landscape">
        {sessions.map((s, i) => {
          const [x, y] = way[i];
          const title = clip(s.title, 40);
          const meta = `Session ${i + 1}, ${shortDate(s.date)}, ${formatDuration(s.minutes)}`;
          const w = Math.max(title.length * 7.6, meta.length * 6.6) + 28;
          const left = x > W - w - 40; // flip the label so it stays on screen
          const bx = left ? x - w - 14 : x + 14;
          const by = y < 150 ? y + 14 : y - 62; // near the top edge the tooltip goes below the dot
          return (
            <a key={s.slug} href={`/journal/${s.slug}`} className={i === n - 1 ? "wp latest" : "wp"} data-lv={level(sPos[i])} aria-label={`Session ${i + 1}: ${s.title}`}>
              <circle cx={x} cy={y} r={hitR(i).toFixed(1)} className="hit" />
              <circle
                cx={x}
                cy={y}
                r={i === n - 1 ? 5 : (2 + Math.sqrt(s.minutes / longest) * 2.6).toFixed(1)}
                className="dot"
                style={{ "--d": `${reach(sPos[i]).toFixed(2)}s` } as React.CSSProperties}
              />
              <g className="tip" aria-hidden="true">
                <rect x={bx} y={by} width={w} height={50} rx={8} />
                <text x={bx + 14} y={by + 21} className="tip-title">{title}</text>
                <text x={bx + 14} y={by + 39} className="tip-meta">{meta}</text>
              </g>
            </a>
          );
        })}
      </svg>
    </>
  );
}
