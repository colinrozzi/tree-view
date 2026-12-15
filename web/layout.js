// layout.js: where each card goes (docs/TREE.md section 4). Pure: (the window's tree of cards,
// folds, what was drawn before) -> positions in grid units; view.js turns them into pixels. Every
// card is the same size (4.1), so a position is a cell: x a column, y a row, and no text or font
// enters the layout.
// the window's cards as a tree:
//   g, w (window.js's windowAround), c (machines.js's contract)
// -> { root, anchor, spine: [anchor's card, its parent's, ...], parent: {card -> card|''},
//      kids: {card -> [card], oldest first}, others: {card -> [card]} (dashed: every other
//      parent among cards), at: {card -> its place in the stream} }
export function cardTree(g, w, c) {
  const cards = Object.keys(c.members).filter((r) => !c.outer[r] && w.ids.has(r));
  const at = {}, parent = {}, kids = {}, others = {};
  for (const r of cards) at[r] = g.byId[r].at;
  const root = c.drawn[w.root] || '';
  for (const r of cards) {
    let p = '';
    if (r !== root) {
      for (const m of c.members[r]) {
        const h = w.hang[m];
        const ch = h && c.drawn[h];
        if (ch && ch !== r) { p = ch; break; }
      }
      if (!p) p = root;
    }
    parent[r] = p;
    if (p) (kids[p] || (kids[p] = [])).push(r);
    const o = new Set();
    for (const m of c.members[r]) for (const u of g.up[m] || []) { const cu = c.drawn[u.id]; if (cu && cu !== r && cu !== p) o.add(cu); }
    others[r] = [...o];
  }
  for (const r in kids) kids[r].sort((a, b) => at[a] - at[b]);
  const spine = [];
  for (const id of w.spine) { const r = c.drawn[id]; if (r && spine[spine.length - 1] !== r) spine.push(r); }
  return { root, anchor: spine[0] || '', spine, parent, kids, others, at };
}

// the cards shown: every card reachable from the root, but not below a folded one, except the path
// to the current card (a fold never hides where you are, 4.1)
export function visible(t, folds = new Set(), current = '') {
  const onPath = new Set();
  for (let x = current, n = 0; x && n < 100000; x = t.parent[x], n++) onPath.add(x);
  const seen = new Set();
  const st = t.root ? [t.root] : [];
  while (st.length) {
    const n = st.pop();
    if (seen.has(n)) continue;
    seen.add(n);
    for (const k of t.kids[n] || []) if (!folds.has(n) || onPath.has(k)) st.push(k);
  }
  return seen;
}

// ── grow mode (4.1) ─────────────────────────────────────────────────────
// a tidy tree (Reingold-Tilford by contours): a parent centred over its children, subtrees never
// overlapping. -> { pos: Map(card -> [dx, depth]), left: [min dx per depth], right: [max dx] }
function tidy(n, kidsOf) {
  const ks = kidsOf(n);
  if (!ks.length) return { pos: new Map([[n, [0, 0]]]), left: [0], right: [0] };
  const subs = ks.map((k) => tidy(k, kidsOf));
  // place each child subtree right of the ones before, one cell apart at every shared depth
  const offs = [0];
  let left = subs[0].left.slice(), right = subs[0].right.slice();
  for (let i = 1; i < subs.length; i++) {
    const s = subs[i];
    let off = -Infinity;
    for (let d = 0; d < Math.min(right.length, s.left.length); d++) off = Math.max(off, right[d] + 1 - s.left[d]);
    offs.push(off);
    for (let d = 0; d < s.left.length; d++) {
      if (d < right.length) right[d] = Math.max(right[d], off + s.right[d]);
      else { left.push(off + s.left[d]); right.push(off + s.right[d]); }
    }
  }
  // centre the parent over its first and last child, then shift so the parent is at 0
  const mid = (offs[0] + offs[offs.length - 1]) / 2;
  const centre = Math.round(mid);
  const pos = new Map([[n, [0, 0]]]);
  subs.forEach((s, i) => { for (const [k, [dx, d]] of s.pos) pos.set(k, [dx + offs[i] - centre, d + 1]); });
  return { pos, left: [0, ...left.map((x) => x - centre)], right: [0, ...right.map((x) => x - centre)] };
}

// the grow layout of the shown cards -> Map(card -> [x, y]):
// - the spine runs straight up from the anchor at x 0: the anchor is row 0, its parent row -1, ...
// - the anchor's descendants hang below it as a tidy tree;
// - each spine card's other children start one row below it and run down, alternating right and
//   left, nearest the spine first, each side packed against a per-row skyline.
export function growLayout(t, shown) {
  const pos = new Map();
  if (!t.anchor || !shown.has(t.anchor)) return pos;
  const kidsOf = (n) => (t.kids[n] || []).filter((k) => shown.has(k));
  const skyR = new Map(), skyL = new Map();
  const put = (k, x, y) => {
    pos.set(k, [x, y]);
    skyR.set(y, Math.max(skyR.has(y) ? skyR.get(y) : -Infinity, x));
    skyL.set(y, Math.min(skyL.has(y) ? skyL.get(y) : Infinity, x));
  };
  // the spine
  t.spine.forEach((s, i) => { if (shown.has(s)) put(s, 0, 0 - i); });
  // below the anchor
  const below = tidy(t.anchor, kidsOf);
  for (const [k, [dx, d]] of below.pos) if (k !== t.anchor) put(k, dx, d);
  // each spine card's side branches
  let side = 0;
  for (let i = 1; i < t.spine.length; i++) {
    const s = t.spine[i], on = t.spine[i - 1];
    for (const k of kidsOf(s)) {
      if (k === on) continue;
      const sub = tidy(k, kidsOf), y0 = -i + 1, right = side++ % 2 === 0;
      let off;
      if (right) {
        off = 1;
        for (let d = 0; d < sub.left.length; d++) if (skyR.has(y0 + d)) off = Math.max(off, skyR.get(y0 + d) + 1 - sub.left[d]);
      } else {
        off = -1;
        for (let d = 0; d < sub.right.length; d++) if (skyL.has(y0 + d)) off = Math.min(off, skyL.get(y0 + d) - 1 - sub.right[d]);
      }
      for (const [n, [dx, d]] of sub.pos) put(n, off + dx, y0 + d);
    }
  }
  return pos;
}

// new cards into a layout drawn before, keeping every card that was there where it was (TREE.md 1:
// new events don't move the tree; 0359: nor does opening a card further). Each new card goes in
// the nearest free cell of a row:
// - a card above one drawn before (an ancestor opened, a late parent): the row above that child;
// - else, once its parent is placed: the row below its parent, right of its siblings first.
// -> the new Map, or null when a new card has neither (the caller lays out anew).
export function growInto(t, shown, prev) {
  const pos = new Map();
  const used = new Set();
  const put = (k, x0, y) => {
    let x = x0;
    for (let i = 0; used.has(x + ',' + y); i++) x = x0 + (i % 2 === 0 ? i / 2 + 1 : -(i + 1) / 2);
    pos.set(k, [x, y]);
    used.add(x + ',' + y);
  };
  for (const [k, p] of prev) if (shown.has(k)) { pos.set(k, p); used.add(p[0] + ',' + p[1]); }
  let fresh = [...shown].filter((k) => !pos.has(k)).sort((a, b) => t.at[a] - t.at[b]);
  while (fresh.length) {
    const left = [];
    for (const k of fresh) {
      const child = (t.kids[k] || []).find((x) => pos.has(x));
      const p = pos.get(t.parent[k]);
      // a child placed already was drawn before, or is an ancestor placed above one that was
      if (child) { const c = pos.get(child); put(k, c[0], c[1] - 1); continue; }
      if (!p) { left.push(k); continue; }
      const y = p[1] + 1;
      const sib = (t.kids[t.parent[k]] || []).map((x) => pos.get(x)).filter((q) => q && q[1] === y).map((q) => q[0]);
      put(k, sib.length ? Math.max(...sib) + 1 : p[0], y);
    }
    if (left.length === fresh.length) return null;
    fresh = left;
  }
  return pos;
}

// ── thread mode (4.2) ───────────────────────────────────────────────────
// one column, read like a chat: the root down to the anchor, then each of the anchor's replies,
// oldest first, each followed by its own first reply and that one's, and so on. Any other child is
// off the column: its card shows how many (off), and an opened card has them inserted right after
// it, one indent deeper, up to four. A spine card opened shows its side branches the same way.
// -> [{ card, indent, off }]
export function threadLayout(t, shown, opened = new Set()) {
  const rows = [], inCol = new Set();
  const kidsOf = (n) => (t.kids[n] || []).filter((k) => shown.has(k));
  const emit = (card, indent) => { rows.push({ card, indent, off: 0 }); inCol.add(card); };
  // n's children from the column's point of view: the first continues it (a chat's next line), the
  // rest are off unless n is opened
  const chain = (n, indent, depth) => {
    for (let x = n, guard = 0; x && guard < 100000; guard++) {
      const ks = kidsOf(x).filter((k) => !inCol.has(k));
      if (opened.has(x) && indent < 4 && depth < 4) for (const k of ks.slice(1)) { emit(k, indent + 1); chain(k, indent + 1, depth + 1); }
      x = ks[0] || '';
      if (x) emit(x, indent);
    }
  };
  const spine = t.spine.filter((s) => shown.has(s)).reverse();
  for (let i = 0; i < spine.length - 1; i++) {
    emit(spine[i], 0);
    if (opened.has(spine[i])) for (const k of kidsOf(spine[i])) if (k !== spine[i + 1]) { emit(k, 1); chain(k, 1, 1); }
  }
  if (t.anchor && shown.has(t.anchor)) {
    emit(t.anchor, 0);
    for (const k of kidsOf(t.anchor)) { if (inCol.has(k)) continue; emit(k, 0); chain(k, 0, 0); }
  }
  for (const r of rows) r.off = kidsOf(r.card).filter((k) => !inCol.has(k)).length;
  return rows;
}

// the pipes between shown cards: [from, to, dashed]: each card's parent, solid; its other parents
// among the shown cards, dashed
export function pipes(t, shown) {
  const out = [];
  for (const r of shown) {
    if (t.parent[r] && shown.has(t.parent[r])) out.push([t.parent[r], r, false]);
    for (const o of t.others[r] || []) if (shown.has(o)) out.push([o, r, true]);
  }
  return out;
}

// the age scale (experiment 0358): [age in ms, heat] at each stop, heat 1 the newest. Between two
// stops heat moves with log(age), so each step from a minute to an hour to a day to a week reads
// as one even step, and the same colour is the same age wherever the card is in the field.
export const AGE_STOPS = [[10e3, 1], [60e3, 0.8], [3600e3, 0.6], [86400e3, 0.4], [7 * 86400e3, 0.2], [365 * 86400e3, 0]];
// an age in ms -> its heat, 0..1: 1 up to the first stop, 0 from the last
export function heatOfAge(age) {
  const s = AGE_STOPS;
  if (!(age > s[0][0])) return 1;
  for (let i = 1; i < s.length; i++) {
    const [a1, h1] = s[i];
    if (age < a1) {
      const [a0, h0] = s[i - 1];
      return h0 + (h1 - h0) * Math.log(age / a0) / Math.log(a1 / a0);
    }
  }
  return 0;
}

// how recent each card is, for the zoomed-out heat scale: its newest event's age on AGE_STOPS
// (0358; 0357 ranked the cards drawn instead, so a colour meant nothing across the field). The
// time is the event's own claim, capped at now, so a future-dated event shows as just now and a
// backdated one as old; capping it at the node's admission too is TREE.md's follow-up.
//   g, c (machines.js's contract), cards: card ids, now (ms) -> Map(card -> 0..1)
export function recency(g, c, cards, now) {
  const out = new Map();
  for (const r of cards) {
    let t = 0;
    for (const id of c.members[r] || [r]) t = Math.max(t, Math.min(g.byId[id].time, now));
    out.set(r, heatOfAge(now - t));
  }
  return out;
}
