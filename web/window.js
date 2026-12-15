// window.js: the part of the field drawn around an anchor (docs/TREE.md section 3). Pure.
import { mainParent } from './graph.js';

// the starting window (experiment 0359): every event within STEPS steps of the anchor, up through
// main parents and down over every edge; each event's children the newest KIDS of them (a hub, a
// chat message with hundreds of replies, would make three steps explode); MAX events at most
export const STEPS = 3, KIDS = 20, MAX = 2000;
// what one click on a card's 'earlier' or 'later' adds
export const STEP = 20;
// how far a card's hidden count looks before it says "+"
export const COUNT_CAP = 1000;

// an event's children the field holds, newest first
const kidsOf = (g, id) => (g.down[id] || []).filter((k) => g.byId[k]).sort((a, b) => g.byId[b].at - g.byId[a].at);

// the window around anchor:
//   steps  how far from the anchor (default STEPS)
//   grows  the cards opened further, in the order they were clicked: [[event id, 'u' | 'd', n]]:
//          'u' adds up to n of its ancestors through main parents, 'd' up to n of its descendants,
//          breadth first, newest first; only events not yet in the window count
// -> { anchor, ids: Set, spine: [anchor, its main parent, ...], root, moreUp, moreDown,
//      hang: { id -> the window event it hangs from ('' for the root) }, out: Set (events whose
//      main parent is outside the window: they hang from the root, marked) }
// An anchor the graph doesn't hold gives an empty window.
export function windowAround(g, anchor, steps = STEPS, grows = []) {
  const ids = new Set();
  if (!g.byId[anchor]) return { anchor, ids, spine: [], root: '', moreUp: false, moreDown: false, hang: {}, out: new Set() };
  // breadth first from the anchor, so the nearest come first when MAX cuts it
  ids.add(anchor);
  let ring = [anchor];
  for (let d = 0; d < steps && ring.length && ids.size < MAX; d++) {
    const next = [];
    for (const x of ring) {
      for (const k of [mainParent(g, x), ...kidsOf(g, x).slice(0, KIDS)]) {
        if (!k || ids.has(k) || !g.byId[k] || ids.size >= MAX) continue;
        ids.add(k); next.push(k);
      }
    }
    ring = next;
  }
  for (const [id, dir, n] of grows) {
    if (!ids.has(id)) continue;   // a card a later change took out of the window
    if (dir === 'u') {
      // n bounds it, so a loop (the field can't make one) can't hang the page
      for (let p = mainParent(g, id), k = 0; p && !ids.has(p) && k < n; p = mainParent(g, p), k++) ids.add(p);
    } else {
      const q = [id];
      let k = 0;
      for (let qi = 0; qi < q.length && k < n; qi++) {
        for (const c of kidsOf(g, q[qi])) {
          if (ids.has(c)) continue;
          if (k >= n) break;
          ids.add(c); q.push(c); k++;
        }
      }
    }
  }
  const spine = [anchor];
  for (let p = mainParent(g, anchor); p && ids.has(p) && !spine.includes(p); p = mainParent(g, p)) spine.push(p);
  const root = spine[spine.length - 1];
  const moreUp = !!mainParent(g, root);
  let moreDown = false;
  for (const id of ids) if ((g.down[id] || []).some((k) => g.byId[k] && !ids.has(k))) { moreDown = true; break; }
  // where each event hangs in the window: its main parent if it's in the window, else the nearest
  // ancestor through main parents that is (64 steps at most), else the root, marked
  const hang = {}, out = new Set();
  for (const id of ids) {
    if (id === root) { hang[id] = ''; continue; }
    let p = mainParent(g, id), n = 0;
    while (p && !ids.has(p) && n < 64) { p = mainParent(g, p); n++; }
    if (p && ids.has(p) && p !== id) hang[id] = p;
    else { hang[id] = root; out.add(id); }
  }
  return { anchor, ids, spine, root, moreUp, moreDown, hang, out };
}

// how much is hidden from an event, outward, at most cap:
//   'u' its ancestors through main parents up to the first one in the window
//   'd' its descendants outside the window, reached through ones outside it
export function hidden(g, ids, id, dir, cap = COUNT_CAP) {
  let n = 0;
  if (dir === 'u') {
    for (let p = mainParent(g, id); p && !ids.has(p) && n < cap; p = mainParent(g, p)) n++;
    return n;
  }
  const seen = new Set(), q = [id];
  for (let qi = 0; qi < q.length && n < cap; qi++) {
    for (const k of g.down[q[qi]] || []) {
      if (ids.has(k) || seen.has(k) || !g.byId[k]) continue;
      seen.add(k); q.push(k);
      if (++n >= cap) break;
    }
  }
  return n;
}

// the view's shape from the address: ?steps= (a whole number in [1, 20], else STEPS) and
// ?x=<id>-u<n>,<id>-d<n>,... (the cards opened further, in click order; n in [1, 100000]); and
// back, leaving out the defaults (TREE.md 3: a link draws the same tree)
export function viewFrom(search) {
  const q = new URLSearchParams(search);
  const s = /^[0-9]{1,2}$/.test(q.get('steps') || '') ? Number(q.get('steps')) : 0;
  const grows = [];
  for (const part of (q.get('x') || '').split(',').slice(0, 256)) {
    const m = /^([0-9a-f]{64})-([ud])([0-9]{1,6})$/.exec(part);
    if (m && Number(m[3]) >= 1 && Number(m[3]) <= 100000) grows.push([m[1], m[2], Number(m[3])]);
  }
  return { steps: s >= 1 && s <= 20 ? s : STEPS, grows };
}
export function viewQuery(v) {
  const parts = [];
  if (v.steps !== STEPS) parts.push('steps=' + v.steps);
  if (v.grows.length) parts.push('x=' + v.grows.map(([id, dir, n]) => id + '-' + dir + n).join(','));
  return parts.length ? '?' + parts.join('&') : '';
}
// v with one more click on id's dir: its entry grows by STEP, or a new one goes last
export function growView(v, id, dir) {
  const grows = v.grows.map((e) => e.slice());
  const e = grows.find(([i, d]) => i === id && d === dir);
  if (e) e[2] += STEP; else grows.push([id, dir, STEP]);
  return { steps: v.steps, grows };
}
