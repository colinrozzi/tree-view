// view.js: the tree drawn (docs/TREE.md 4.3, 5.1). Cards are fixed boxes placed on a plane you
// scroll both ways; only those near the viewport are in the DOM; pipes are one SVG behind them.
// Every piece of an event goes in as text (el), never as markup (5.1).

// the only way the page makes elements: attributes set one by one, children as nodes or text. No
// style attribute (the CSP refuses inline style): set element.style instead
export function el(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  for (const k of kids.flat(Infinity)) if (k !== undefined && k !== null && k !== false) e.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return e;
}
const SVG = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs) => { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };

// a card's size and the gaps between them, in px at zoom 1
export const CARD = { w: 300, h: 148, gx: 36, gy: 52, pad: 80 };
const UX = CARD.w + CARD.gx, UY = CARD.h + CARD.gy;
const MARGIN = 600;   // px around the viewport whose cards are drawn too
export const OV = 0.4;   // below this zoom a card's text can't be read: it is drawn as its heat instead

// relative time: 40s, 3m, 2h, 5d, or the date
export function ago(ms, now = Date.now()) {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return s + 's';
  if (s < 3600) return Math.floor(s / 60) + 'm';
  if (s < 86400) return Math.floor(s / 3600) + 'h';
  if (s < 86400 * 30) return Math.floor(s / 86400) + 'd';
  return new Date(ms).toISOString().slice(0, 10);
}
// the age scale's legend (0358): one swatch a stop of layout.js's AGE_STOPS, coloured as a card of
// that age is (tree.css, .heat), with its age under it
const AGE_LABEL = (ms) => (ms < 60e3 ? 'now' : ms < 3600e3 ? '1 min' : ms < 86400e3 ? '1 h' : ms < 7 * 86400e3 ? '1 day' : ms < 365 * 86400e3 ? '1 week' : '1 year+');
export function legendEl(stops) {
  return el('div', { id: 'legend', hidden: '' }, el('span', { class: 'what' }, 'age'), stops.map(([ms, h]) => {
    const sw = el('span', { class: 'sw heat' });
    sw.style.setProperty('--heat', h.toFixed(3));
    return el('span', { class: 'stop', 'data-heat': h.toFixed(3) }, sw, el('span', {}, AGE_LABEL(ms)));
  }));
}
// who, as text: a verified name, or what is claimed and who signed it (5.3)
export function whoText(w) {
  if (w.name) return w.name;
  const c = w.claims ? 'claims ' + w.claims : 'unnamed';
  return w.signer ? c + ' (signed by ' + w.signer + ')' : c;
}

// a card's 'earlier' or 'later' (0359): what one click adds, and how many are hidden that way.
// e: { id, n, hidden, capped } (tree.js's ends)
function moreEl(card, e, dir, act) {
  const all = e.hidden + (e.capped ? '+' : '');
  const what = dir === 'u' ? 'earlier' : 'later';
  return el('button', {
    type: 'button', class: 'more', 'data-dir': dir,
    title: e.n + ' ' + what + ' of ' + all + ' hidden', 'aria-label': 'show ' + e.n + ' ' + what + ' (' + all + ' hidden)',
    onclick: (ev) => { ev.stopPropagation(); act.expand(e.id, dir); },
  }, (dir === 'u' ? '↑ ' : '↓ ') + e.n + (e.hidden > e.n ? '/' + all : '') + ' ' + what);
}

// one card's element. d: { id, head: { who, verified, kind, time }, lines: [text], refs: [label],
// machine: bool, extra: n other parents, folded, kids: n, out: bool, earlier, later: (moreEl) or
// null }; act: the handlers
export function cardEl(d, act) {
  const head = el('div', { class: 'head' },
    el('span', { class: d.head.verified ? 'who' : 'who claims' }, d.head.who),
    el('span', { class: 'kind' }, d.head.kind),
    el('time', { title: new Date(d.head.time).toISOString() + ' · ' + d.id }, ago(d.head.time)));
  const foot = el('div', { class: 'foot' },
    d.refs.map((r) => el('span', { class: 'ref' }, r)),
    d.out && !d.earlier ? el('span', { class: 'mark', title: 'its parent is outside this window' }, '↑ outside') : null,
    d.extra ? el('span', { class: 'mark', title: 'other parents, drawn dashed' }, '+' + d.extra + ' parent' + (d.extra > 1 ? 's' : '')) : null,
    el('span', { class: 'grow' }),
    d.earlier ? moreEl(d.id, d.earlier, 'u', act) : null,
    d.later ? moreEl(d.id, d.later, 'd', act) : null,
    d.kids ? el('button', { type: 'button', class: 'fold', 'aria-expanded': d.folded ? 'false' : 'true', title: d.folded ? 'unfold' : 'fold', onclick: (e) => { e.stopPropagation(); act.fold(d.id); } }, d.folded ? '▸ ' + d.kids : '▾') : null,
    d.off ? el('button', { type: 'button', class: 'off', title: 'branches off this column', onclick: (e) => { e.stopPropagation(); act.openBranch(d.id); } }, '+' + d.off) : null);
  const c = el('article', {
    class: 'card' + (d.machine ? ' machine' : ''), 'data-id': d.id, tabindex: '-1',
    onclick: () => act.current(d.id), ondblclick: () => act.anchor(d.id),
  }, head, el('div', { class: 'body' }, d.lines.map((l) => el('div', { class: 'line' }, l))), foot);
  // its age on layout.js's scale, which colours it when zoomed out (tree.css, .ov)
  if (d.heat !== undefined) c.style.setProperty('--heat', d.heat.toFixed(3));
  return c;
}

// the plane: grow mode. host: the scrolling element. -> { draw(pos, cards, pipes, keep), zoom(z),
// centre(id), setCurrent(id), rectOf(id) }
//   pos: Map(id -> [x, y]) in cells; cards: Map(id -> card data); pipes: [[from, to, dashed]]
export function createPlane(host, act) {
  const sizer = el('div', { class: 'sizer' });
  const inner = el('div', { class: 'inner' });
  const lines = svg('svg', { class: 'pipes', 'aria-hidden': 'true' });
  inner.append(lines);
  sizer.append(inner);
  host.replaceChildren(sizer);
  let P = new Map(), C = new Map(), PI = [], minX = 0, minY = 0, z = 1, cur = '';
  const shown = new Map();   // id -> element, the cards in the DOM
  const px = (id) => { const p = P.get(id); return p ? [(p[0] - minX) * UX + CARD.pad, (p[1] - minY) * UY + CARD.pad] : null; };
  const view = () => {
    const x0 = host.scrollLeft / z - MARGIN, y0 = host.scrollTop / z - MARGIN;
    return [x0, y0, x0 + host.clientWidth / z + 2 * MARGIN, y0 + host.clientHeight / z + 2 * MARGIN];
  };
  let pending = false;
  const paint = () => {
    pending = false;
    const [x0, y0, x1, y1] = view();
    const want = new Set();
    for (const id of P.keys()) {
      const [x, y] = px(id);
      if (x + CARD.w >= x0 && x <= x1 && y + CARD.h >= y0 && y <= y1) want.add(id);
    }
    for (const [id, e] of shown) if (!want.has(id)) { e.remove(); shown.delete(id); }
    for (const id of want) {
      let e = shown.get(id);
      if (!e) { e = cardEl(C.get(id), act); shown.set(id, e); inner.append(e); }
      const [x, y] = px(id);
      e.style.transform = `translate(${x}px, ${y}px)`;
      e.classList.toggle('current', id === cur);
      e.classList.toggle('ov', z < OV);
    }
    // the pipes whose ends are near the viewport: down from the parent's bottom, across in the gap
    // above the child, down into its top; dashed ones the same
    const ds = [], dd = [];
    for (const [a, b, dashed] of PI) {
      if (!want.has(a) && !want.has(b)) continue;
      const pa = px(a), pb = px(b);
      if (!pa || !pb) continue;
      const xa = pa[0] + CARD.w / 2, ya = pa[1] + CARD.h, xb = pb[0] + CARD.w / 2 + (dashed ? 12 : 0), yb = pb[1];
      const ym = yb - CARD.gy / 2 + (dashed ? 6 : 0);
      (dashed ? dd : ds).push(`M${xa} ${ya}V${ym}H${xb}V${yb}`);
    }
    lines.replaceChildren(svg('path', { d: ds.join(''), class: 'solid' }), svg('path', { d: dd.join(''), class: 'dashed' }));
  };
  const later = () => { if (!pending) { pending = true; requestAnimationFrame(paint); } };
  host.addEventListener('scroll', later, { passive: true });
  addEventListener('resize', later);
  const size = () => {
    let x1 = 0, y1 = 0;
    for (const p of P.values()) { x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
    const w = (x1 - minX + 1) * UX + 2 * CARD.pad, h = (y1 - minY + 1) * UY + 2 * CARD.pad;
    inner.style.width = w + 'px'; inner.style.height = h + 'px';
    lines.setAttribute('width', w); lines.setAttribute('height', h);
    sizer.style.width = w * z + 'px'; sizer.style.height = h * z + 'px';
    inner.style.transform = `scale(${z})`;
  };
  return {
    // keep: an id whose place on screen stays where it is (the current card), if it was drawn
    draw(pos, cards, pipes, keep) {
      const before = keep && px(keep) ? [px(keep)[0] * z - host.scrollLeft, px(keep)[1] * z - host.scrollTop] : null;
      P = pos; C = cards; PI = pipes;
      minX = 0; minY = 0;
      for (const p of P.values()) { minX = Math.min(minX, p[0]); minY = Math.min(minY, p[1]); }
      // cards whose data changed are made again
      for (const [id, e] of shown) { e.remove(); shown.delete(id); }
      size();
      if (before && px(keep)) { host.scrollLeft = px(keep)[0] * z - before[0]; host.scrollTop = px(keep)[1] * z - before[1]; }
      paint();
    },
    zoom(nz) {
      const cx = host.scrollLeft + host.clientWidth / 2, cy = host.scrollTop + host.clientHeight / 2;
      const fx = cx / z, fy = cy / z;
      z = Math.min(1.5, Math.max(0.1, nz));
      size();
      host.scrollLeft = fx * z - host.clientWidth / 2; host.scrollTop = fy * z - host.clientHeight / 2;
      paint();
      return z;
    },
    get z() { return z; },
    centre(id) {
      const p = px(id);
      if (!p) return;
      host.scrollLeft = (p[0] + CARD.w / 2) * z - host.clientWidth / 2;
      host.scrollTop = (p[1] + CARD.h / 2) * z - host.clientHeight / 3;
      paint();
    },
    // bring id into view if it isn't
    reveal(id) {
      const p = px(id);
      if (!p) return;
      const l = p[0] * z, t = p[1] * z, r = (p[0] + CARD.w) * z, b = (p[1] + CARD.h) * z;
      if (l < host.scrollLeft || r > host.scrollLeft + host.clientWidth || t < host.scrollTop || b > host.scrollTop + host.clientHeight) this.centre(id);
    },
    setCurrent(id) { cur = id; for (const [k, e] of shown) e.classList.toggle('current', k === id); },
    has(id) { return P.has(id); },
  };
}

// thread mode (4.2): one column. rows: [{ card, indent, off }]; cards: Map(id -> card data)
export function drawThread(host, rows, cards, act, cur) {
  const list = el('ol', { class: 'thread' }, rows.map((r) => {
    const d = Object.assign({}, cards.get(r.card), { off: r.off });
    const c = cardEl(d, act);
    if (r.card === cur) c.classList.add('current');
    // CSSOM, not a style attribute: the CSP allows no inline style
    const li = el('li', {}, c);
    li.style.setProperty('--indent', String(r.indent));
    return li;
  }));
  host.replaceChildren(list);
}
