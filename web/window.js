// window.js: the part of the field drawn around an anchor (docs/TREE.md section 3). Pure.
import { mainParent } from './graph.js';

// the desktop's sizes (session.js WIN), which work: a long chat is a few hundred events
export const BUDGETS = { up: 40, down: 400, side: 300 };

// the window around anchor:
//   up    ancestors through main parents, at most budgets.up (the spine, anchor first)
//   down  descendants, breadth first over every edge, at most budgets.down
//   side  for each ancestor, its other children's subtrees, breadth first, at most budgets.side
// -> { anchor, ids: Set, spine: [anchor, its main parent, ...], root, moreUp, moreDown,
//      hang: { id -> the window event it hangs from ('' for the root) }, out: Set (events whose
//      main parent is outside the window: they hang from the root, marked) }
// An anchor the graph doesn't hold gives an empty window.
export function windowAround(g, anchor, budgets = BUDGETS) {
  const ids = new Set();
  if (!g.byId[anchor]) return { anchor, ids, spine: [], root: '', moreUp: false, moreDown: false, hang: {}, out: new Set() };
  const spine = [anchor];
  ids.add(anchor);
  let cur = mainParent(g, anchor), moreUp = false;
  while (cur) {
    if (ids.has(cur)) break;   // a loop: the field can't make one, but a page must not hang on it
    if (spine.length > budgets.up) { moreUp = true; break; }
    spine.push(cur); ids.add(cur);
    cur = mainParent(g, cur);
  }
  const root = spine[spine.length - 1];
  // breadth first from starts, adding at most budget events -> whether the budget ran out first
  const bfs = (starts, budget) => {
    const q = [];
    let n = 0, qi = 0;
    for (const k of starts) {
      if (ids.has(k) || !g.byId[k]) continue;
      if (n >= budget) return true;
      ids.add(k); q.push(k); n++;
    }
    while (qi < q.length) {
      for (const k of g.down[q[qi++]] || []) {
        if (ids.has(k) || !g.byId[k]) continue;
        if (n >= budget) return true;
        ids.add(k); q.push(k); n++;
      }
    }
    return false;
  };
  const moreDown = bfs(g.down[anchor] || [], budgets.down);
  for (let i = 1; i < spine.length; i++) {
    const on = spine[i - 1];
    bfs((g.down[spine[i]] || []).filter((k) => k !== on), budgets.side);
  }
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

// a window's budgets from the address (?up=&down=&side=), each a whole number in [1, 100000],
// else the default; and back, leaving out the defaults (TREE.md 3: a link draws the same tree)
export function budgetsFrom(search) {
  const q = new URLSearchParams(search);
  const one = (k) => { const v = q.get(k); const n = /^[0-9]{1,6}$/.test(v || '') ? Number(v) : 0; return n >= 1 && n <= 100000 ? n : BUDGETS[k]; };
  return { up: one('up'), down: one('down'), side: one('side') };
}
export function budgetsQuery(b) {
  const parts = ['up', 'down', 'side'].filter((k) => b[k] !== BUDGETS[k]).map((k) => k + '=' + b[k]);
  return parts.length ? '?' + parts.join('&') : '';
}
