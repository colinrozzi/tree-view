// tree.js: the tree's page (docs/TREE.md; TREE.md 7.2 calls it app.js). It holds the one state
// object (anchor, current card, mode, the view's shape, folds, the open panel) and wires the pure
// modules to the stream and the view. The address is the state: <base>/tree/<anchor>?view#<current>.
import { parseEvent, isId } from './event.js';
import { createGraph, addEvent, mainParent } from './graph.js';
import { parseTrust, createIds, idEvent, refEvent, whoOf, refList, refTitle } from './ids.js';
import { machineKey, contract, genericCard } from './machines.js';
import { createTicketIndex, readTicket } from './tickets.js';
import { windowAround, hidden, viewFrom, viewQuery, growView, STEP, COUNT_CAP } from './window.js';
import { cardTree, visible, growLayout, growInto, threadLayout, pipes, recency, AGE_STOPS } from './layout.js';
import { connect } from './stream.js';
import { el, createPlane, drawThread, whoText, legendEl, OV } from './view.js';

// ── the address ──────────────────────────────────────────────────────────
// the base is plain path segments, as tree-view's arg base is, so a crafted address (//host/tree/)
// can't make the page fetch elsewhere, whatever the CSP (lux)
const PATH = /^((?:\/[A-Za-z0-9._-]+)*)\/tree\/([0-9a-f]{8,64})?$/;
const m = PATH.exec(location.pathname);
const BASE = m ? m[1] : '';
const treeUrl = (anchor, view, current) => BASE + '/tree/' + (anchor || '') + (view ? viewQuery(view) : '') + (current ? '#' + current : '');
const hashId = () => (/^#[0-9a-f]{64}$/.test(location.hash) ? location.hash.slice(1) : '');

// browser storage, for conveniences only; a private window keeps nothing and the page still works
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* not kept */ } },
  sget(k) { try { return JSON.parse(sessionStorage.getItem(k) || '[]'); } catch (e) { return []; } },
  sset(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* not kept */ } },
};

// ── the state (TREE.md 7.2: one object, held here) ──────────────────────
const S = {
  want: m && m[2] ? m[2] : '',   // the anchor as the address names it (a prefix of 8+ is enough)
  anchor: '',                    // the full id, once held
  current: hashId(),
  view: viewFrom(location.search),   // how far from the anchor, and the cards opened further (0359)
  mode: store.get('tree-mode', innerWidth < 700 ? 'thread' : 'grow'),
  folds: new Set(),              // per anchor, this session (TREE.md 4.1)
  opened: new Set(),             // thread mode's opened branches
  status: 'loading', live: false,
  open: '',                      // the event in the open panel
};
// the field: the graph and the identities (their trust root comes first, from <base>/tree/trust)
const F = { g: createGraph(), ids: createIds(parseTrust('')) };
// the ticket reader's index, grown with the field (a reset starts it again)
let TIX = createTicketIndex();
// the last drawing: its layout (kept so live events move nothing) and what it was drawn from
let drawnKey = '', drawnPos = null, T = null, W = null, Cn = null, shown = new Set(), drawnCards = new Map();

// ── the page's parts ─────────────────────────────────────────────────────
const $ = (id) => document.getElementById(id);
const plane = $('plane'), panel = $('panel'), statusEl = $('status');
const say = (t) => { $('announce').textContent = t; };
const act = {
  current: (id) => setCurrent(id, false),
  anchor: (id) => reanchor(id),
  fold: (id) => {
    if (S.folds.has(id)) S.folds.delete(id); else S.folds.add(id);
    store.sset('tree-folds ' + S.anchor, [...S.folds]);
    render(true);
  },
  // one more STEP events outward from an event of a card (0359): into the address, then drawn into
  // the layout as live events are, so nothing placed moves
  expand: (id, dir) => {
    S.view = growView(S.view, id, dir);
    history.replaceState(null, '', treeUrl(S.anchor, S.view, S.current));
    render(false);
  },
  openBranch: (id) => { if (S.opened.has(id)) S.opened.delete(id); else S.opened.add(id); render(true); },
};
let P = null;
function setMode(mode) {
  S.mode = mode;
  store.set('tree-mode', mode);
  plane.className = mode;
  P = null;
  drawnPos = null; drawnKey = '';
  render(true);
  legend();
}

// zoomed out, the age scale's stops (0358), under the cards; nothing to read in thread mode
const legendBox = legendEl(AGE_STOPS);
document.body.append(legendBox);
function legend() { legendBox.hidden = !(S.mode === 'grow' && P && P.z < OV); }
function zoom(f) { if (P) { P.zoom(P.z * f); legend(); } }
// a card's age moves with the clock: recolour what is drawn each minute, without drawing again
function recolour() {
  if (!Cn) return;
  for (const [r, h] of recency(F.g, Cn, drawnCards.keys(), Date.now())) drawnCards.get(r).heat = h;
  for (const c of plane.querySelectorAll('.card')) {
    const d = drawnCards.get(c.dataset.id);
    if (d) c.style.setProperty('--heat', d.heat.toFixed(3));
  }
}
setInterval(recolour, 60e3);

// ── the model ────────────────────────────────────────────────────────────
function take(batch) {
  for (const [id, scope, kind, file] of batch) {
    const e = parseEvent(id, scope, kind, file);
    if (!addEvent(F.g, e)) continue;
    idEvent(F.ids, e);
    refEvent(F.ids, e);
  }
  later();
}
let timer = 0;
const later = () => { if (!timer) timer = setTimeout(() => { timer = 0; render(false); }, 60); };

// the anchor the address names, once held: an exact id, or the one event whose id starts with the
// prefix. With none named, the newest msg (TREE.md 1)
function resolve() {
  if (S.anchor) return true;
  if (!S.want) {
    for (let i = F.g.order.length - 1; i >= 0; i--) if (F.g.byId[F.g.order[i]].kind === 'msg') { S.anchor = F.g.order[i]; break; }
    if (S.anchor) history.replaceState(null, '', treeUrl(S.anchor, S.view, S.current));
  } else if (S.want.length === 64) {
    if (F.g.byId[S.want]) S.anchor = S.want;
  } else {
    const hits = F.g.order.filter((id) => id.startsWith(S.want));
    if (hits.length === 1) S.anchor = hits[0];
  }
  if (S.anchor) {
    S.folds = new Set(store.sget('tree-folds ' + S.anchor));
    if (!S.current) S.current = S.anchor;
  }
  return !!S.anchor;
}

// the refs that point at each event
let refsMemo = new Map(), refsN = -1;
function refsByTarget() {
  if (refsN === F.g.order.length) return refsMemo;
  refsMemo = new Map();
  for (const r of refList(F.ids)) if (r.linkable) { if (!refsMemo.has(r.target)) refsMemo.set(r.target, []); refsMemo.get(r.target).push(r); }
  refsN = F.g.order.length;
  return refsMemo;
}

// where the window ends at a card, in one direction (0359): the first of its events with a main
// parent ('u') or a child ('d') outside the window -> { id, n: what one click adds, hidden: how many
// are hidden that way, COUNT_CAP at most }, or null
function ends(members, dir) {
  const id = members.find((m) => (dir === 'u'
    ? (mainParent(F.g, m) && !W.ids.has(mainParent(F.g, m)))
    : (F.g.down[m] || []).some((k) => F.g.byId[k] && !W.ids.has(k))));
  if (!id) return null;
  const n = hidden(F.g, W.ids, id, dir);
  return { id, n: Math.min(n, STEP), hidden: n, capped: n >= COUNT_CAP };
}

// a card's data for the view (5.1, 5.2); light: only what cardText reads (no counting)
function cardData(r, light = false) {
  const e = F.g.byId[r];
  const key = machineKey(e);
  const members = Cn.members[r] || [r];
  const refs = [];
  for (const id of members) for (const ref of refsByTarget().get(id) || []) refs.push(refTitle(ref));
  const base = {
    id: r, refs, extra: (T.others[r] || []).length, folded: S.folds.has(r),
    kids: (T.kids[r] || []).length, out: W.out.has(r), off: 0,
    earlier: light ? null : ends(members, 'u'), later: light || S.folds.has(r) ? null : ends(members, 'd'),
  };
  // a ticket: its counted state, from the ticket reader (TREE.md 5.2, layer 2); its steps that didn't
  // count say why. Other machines: the generic card, each step's claims
  const tm = /^sm\/ticket\/([0-9a-f]{64})$/.exec(key || '');
  const tk = tm && readTicket(TIX, F.g, F.ids, tm[1]);
  if (tk) {
    const nested = (Cn.inner[r] || []).length;
    const st = tk.state;
    const steps = tk.steps.slice(-2).reverse().map((s) => (s.counted ? '' : 'ignored: ') + (s.ev.h.key || s.ev.kind) + ' ' + (s.ev.h.value || '').trim() + ' · ' +
      whoText(whoOf(F.ids, s.ev)) + (s.counted ? '' : ' (' + s.why + ')'));
    return Object.assign(base, {
      machine: true,
      head: { who: 'ticket ' + (tk.n || tk.id.slice(0, 8)), verified: true, kind: st.status + (st.agent ? ' · ' + st.agent : '') + (nested ? ' · ' + nested + ' inside' : ''), time: F.g.byId[members[members.length - 1]].time },
      lines: [tk.title || '(no title)', [st.pr && 'PR ' + st.pr, st.note && 'note ' + st.note, !tk.n && tk.claimedN && 'claims n ' + tk.claimedN].filter(Boolean).join(' · ')].filter(Boolean).concat(steps),
    });
  }
  if (key) {
    const card = genericCard(F.g, key, Cn.own[r] || [r], (x) => whoOf(F.ids, x));
    const nested = (Cn.inner[r] || []).length;
    const steps = card.steps.slice(-3).reverse()
      .map((s) => (s.headers.filter(([k]) => k !== 'title').map(([k, v]) => k + ' ' + v).join(', ') || s.kind) + ' · ' + whoText(s.who));
    return Object.assign(base, {
      machine: true,
      head: { who: card.kind + ' ' + card.short, verified: true, kind: members.length + ' events' + (nested ? ' · ' + nested + ' inside' : ''), time: F.g.byId[members[members.length - 1]].time },
      lines: [card.title || '(no title)'].concat(steps),
    });
  }
  const w = whoOf(F.ids, e);
  const text = e.text.trim() ? e.text : Object.entries(e.h).filter(([k]) => k !== 'from').map(([k, v]) => k + ' ' + v).join('\n');
  return Object.assign(base, {
    machine: false,
    head: { who: whoText(w), verified: !!w.name, kind: e.kind, time: e.time },
    lines: text.split('\n').slice(0, 4),
  });
}
const cardText = (r) => { const d = cardData(r, true); return d.head.who + ', ' + d.head.kind + ': ' + d.lines.join(' '); };

// ── drawing ──────────────────────────────────────────────────────────────
// full: lay out anew (an anchor, its steps, folds or the mode changed); else put new cards into the
// layout drawn before, moving none (TREE.md 1). Each drawing is measured as 'render' (tests/test-page)
// the status, with how much of the field has come while it isn't live yet: a big field's first
// load can take a while (server2, 12-13), so the page says how far it has got
function statusText() {
  const n = F.g.order.length;
  return S.live || !n ? S.status : S.status + ' · ' + n.toLocaleString('en') + ' events';
}
function render(full) {
  const t0 = performance.now();
  try { draw(full); } finally { try { performance.measure('render', { start: t0 }); } catch (e) { /* old browser */ } }
}
function draw(full) {
  statusEl.textContent = statusText();
  if (!resolve()) {
    P = null;
    plane.replaceChildren(el('p', { class: 'empty' }, S.want
      ? (S.live ? 'This field has no event ' + S.want + '.' : 'Waiting for ' + S.want + '…' + (F.g.order.length ? ' (' + F.g.order.length.toLocaleString('en') + ' events so far)' : ''))
      : (S.live ? 'Nothing here yet.' : F.g.order.length ? 'Catching up: ' + F.g.order.length.toLocaleString('en') + ' events so far. The tree anchors at the newest message once it has one.' : 'Loading…')));
    return;
  }
  W = windowAround(F.g, S.anchor, S.view.steps, S.view.grows);
  Cn = contract(F.g, W.ids);
  T = cardTree(F.g, W, Cn);
  const cur = Cn.drawn[S.current] || T.anchor;
  shown = visible(T, S.folds, cur);
  const cards = new Map();
  for (const r of shown) cards.set(r, cardData(r));
  for (const [r, h] of recency(F.g, Cn, shown, Date.now())) cards.get(r).heat = h;
  drawnCards = cards;
  $('more-up').hidden = !W.moreUp;
  $('more-down').hidden = !W.moreDown;
  refsBar();
  if (S.mode === 'thread') {
    drawThread(plane, threadLayout(T, shown, S.opened), cards, act, cur);
    return;
  }
  if (!P) { P = createPlane(plane, act); drawnPos = null; }
  const key = S.anchor + ' ' + S.view.steps;
  const first = !drawnPos || drawnKey !== key;
  let pos = !full && !first ? growInto(T, shown, drawnPos) : null;
  if (!pos) pos = growLayout(T, shown);
  drawnPos = pos; drawnKey = key;
  P.draw(pos, cards, pipes(T, shown), first ? '' : cur);
  P.setCurrent(cur);
  if (first) P.centre(cur);
}
function setCurrent(id, reveal) {
  if (!F.g.byId[id] || !Cn) return;
  S.current = id;
  history.replaceState(null, '', treeUrl(S.anchor, S.view, id));
  const r = Cn.drawn[id] || id;
  if (S.mode === 'grow' && P) { P.setCurrent(r); if (reveal) P.reveal(r); }
  else for (const c of plane.querySelectorAll('.card')) {
    c.classList.toggle('current', c.dataset.id === r);
    if (reveal && c.dataset.id === r) c.scrollIntoView({ block: 'nearest' });
  }
  if (S.open) openPanel(id);
  say(cardText(r));
}
function reanchor(id) {
  if (!isId(id)) return;
  history.pushState(null, '', treeUrl(id, null, id));
  fromAddress();
}
function fromAddress() {
  const mm = PATH.exec(location.pathname);
  S.want = mm && mm[2] ? mm[2] : '';
  S.anchor = '';
  S.current = hashId();
  S.view = viewFrom(location.search);
  S.opened = new Set();
  drawnPos = null; drawnKey = '';
  render(true);
}
addEventListener('popstate', fromAddress);

// ── the open panel (5.1): the whole event, its parents and replies as links ─
function openPanel(id) {
  const e = F.g.byId[id];
  if (!e) return;
  S.open = id;
  // every href is built from a checked id, never from event text (5.5)
  const link = (q) => (isId(q)
    ? el('a', { href: treeUrl(q, null, q), onclick: (ev) => { ev.preventDefault(); reanchor(q); } }, (F.g.byId[q] ? F.g.byId[q].kind + ' ' : '') + q.slice(0, 8))
    : el('span', {}, String(q).slice(0, 80)));
  const card = Cn && Cn.drawn[id];
  const members = card && Cn.members[card] && Cn.members[card].length > 1 ? Cn.members[card] : null;
  panel.replaceChildren(...[
    el('div', { class: 'phead' },
      el('strong', {}, e.kind), ' ', el('span', { class: 'muted' }, id.slice(0, 16)),
      el('span', { class: 'grow' }),
      el('button', { type: 'button', onclick: () => reanchor(id) }, 'anchor here'),
      el('button', { type: 'button', 'aria-label': 'close', onclick: closePanel }, '×')),
    el('p', { class: 'who' }, whoText(whoOf(F.ids, e)), ' · ', new Date(e.time).toISOString().replace('T', ' ').slice(0, 19), ' · ', e.scope),
    el('dl', {}, Object.entries(e.h).map(([k, v]) => [el('dt', {}, k), el('dd', {}, isId(v) ? link(v) : v)])),
    el('pre', { class: 'text' }, e.text),
    el('h3', {}, 'Parents'), el('ul', {}, (F.g.up[id] || []).map((u) => el('li', {}, link(u.id), u.via === 'cause' ? ' (cause)' : ''))),
    el('h3', {}, 'Replies'), el('ul', {}, (F.g.down[id] || []).map((k) => el('li', {}, link(k)))),
    members ? [el('h3', {}, 'In this card'), el('ul', {}, members.map((k) => el('li', {},
      el('button', { type: 'button', class: 'linkish', onclick: () => setCurrent(k, false) }, F.g.byId[k].kind + ' ' + k.slice(0, 8)))))] : null,
    el('details', {}, el('summary', {}, 'raw'), el('pre', { class: 'raw' }, 'sig ' + e.sig + '\n' + rawText(e)))].flat().filter(Boolean));
  panel.hidden = false;
}
const rawText = (e) => ['field 1', 'author ' + e.author, 'scope ' + e.scope, 'kind ' + e.kind, 'time ' + e.time]
  .concat(e.parents.map((p) => 'parent ' + p), e.links.map((l) => 'link ' + l), ['body ' + e.body.length, e.body]).join('\n');
function closePanel() { S.open = ''; panel.hidden = true; }

// ── the bar: mode, refs, ends, find, zoom ────────────────────────────────
let refsSig = '';
function refsBar() {
  const rs = refList(F.ids).filter((r) => r.linkable);
  const sig = rs.map((r) => refTitle(r) + ' ' + r.target).join('|');
  if (sig === refsSig) return;
  refsSig = sig;
  // a list of buttons, not a <select>: WebKit's select uses an inline stylesheet the CSP refuses
  $('refs').replaceChildren(...(rs.length ? rs.map((r) => el('li', {}, el('button', { type: 'button', class: 'linkish',
    onclick: () => { $('refs-menu').open = false; reanchor(r.target); } }, refTitle(r)))) : [el('li', { class: 'muted' }, 'none')]));
}
$('mode').addEventListener('click', () => setMode(S.mode === 'grow' ? 'thread' : 'grow'));
// the window's ends: earlier is the root card's 'earlier'; more is one step further from the anchor
$('more-up').addEventListener('click', () => { if (W && W.root) act.expand(W.root, 'u'); });
$('more-down').addEventListener('click', () => {
  S.view = { steps: Math.min(20, S.view.steps + 1), grows: S.view.grows };
  history.replaceState(null, '', treeUrl(S.anchor, S.view, S.current));
  render(true);
});
$('zoom-in').addEventListener('click', () => zoom(1.25));
$('zoom-out').addEventListener('click', () => zoom(1 / 1.25));
$('here').addEventListener('click', () => { if (P && Cn) P.centre(Cn.drawn[S.current] || T.anchor); });
// find: every word must match who, kind, text or id (TREE.md 4.3); Enter goes to the next
const find = $('find');
find.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { find.value = ''; find.blur(); return; }
  if (e.key !== 'Enter' || !T) return;
  const words = find.value.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return;
  const order = [...shown].sort((a, b) => T.at[a] - T.at[b]);
  const from = order.indexOf(Cn.drawn[S.current] || '');
  for (let i = 1; i <= order.length; i++) {
    const r = order[(from + i) % order.length];
    if (words.every((w) => (r + ' ' + cardText(r)).toLowerCase().includes(w))) { setCurrent(r, true); return; }
  }
  say('no match');
});
plane.addEventListener('wheel', (e) => { if (e.ctrlKey && P) { e.preventDefault(); zoom(e.deltaY < 0 ? 1.1 : 1 / 1.1); } }, { passive: false });
// drag to pan, as well as scroll; a drag never counts as a click
let drag = null;
plane.addEventListener('pointerdown', (e) => {
  if (S.mode === 'grow' && e.button === 0 && e.pointerType === 'mouse' && !e.target.closest('button, a, input, summary')) drag = [e.clientX, e.clientY, plane.scrollLeft, plane.scrollTop, false];
});
addEventListener('pointermove', (e) => {
  if (!drag) return;
  const dx = e.clientX - drag[0], dy = e.clientY - drag[1];
  if (!drag[4] && Math.abs(dx) + Math.abs(dy) < 6) return;
  drag[4] = true;
  plane.scrollLeft = drag[2] - dx; plane.scrollTop = drag[3] - dy;
});
addEventListener('pointerup', () => {
  if (drag && drag[4]) plane.addEventListener('click', (e) => e.stopPropagation(), { capture: true, once: true });
  drag = null;
});

// ── keys (TREE.md 4.3) ───────────────────────────────────────────────────
// 0-9 and a-f are hex: 8 of them typed anywhere go to that event, so anchoring is A (shift)
let typed = '', typedAt = 0;
addEventListener('keydown', (e) => {
  if ((e.target.closest && e.target.closest('input, textarea')) || e.ctrlKey || e.metaKey || e.altKey || !T) return;
  const cur = Cn.drawn[S.current] || T.anchor;
  const go = (id) => { if (id) { e.preventDefault(); setCurrent(id, true); } };
  if (/^[0-9a-f]$/.test(e.key)) {
    const now = Date.now();
    typed = (now - typedAt < 1500 ? typed : '') + e.key;
    typedAt = now;
    if (typed.length === 8) {
      const hit = F.g.order.find((id) => id.startsWith(typed));
      typed = '';
      if (hit) { if (Cn.drawn[hit] && shown.has(Cn.drawn[hit])) go(hit); else reanchor(hit); }
    }
    return;
  }
  const sibs = T.parent[cur] ? (T.kids[T.parent[cur]] || []).filter((k) => shown.has(k)) : [];
  if (S.mode === 'thread' && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    const ids = [...plane.querySelectorAll('.card')].map((c) => c.dataset.id);
    const i = ids.indexOf(cur);
    go(ids[e.key === 'ArrowUp' ? i - 1 : i + 1]);
  } else if (e.key === 'ArrowUp') go(T.parent[cur]);
  else if (e.key === 'ArrowDown') go((T.kids[cur] || []).find((k) => shown.has(k)));
  else if (e.key === 'ArrowLeft') go(sibs[sibs.indexOf(cur) - 1]);
  else if (e.key === 'ArrowRight') go(sibs[sibs.indexOf(cur) + 1]);
  else if (e.key === 'Enter' || e.key === 'o') { e.preventDefault(); openPanel(S.current && Cn.drawn[S.current] ? S.current : cur); }
  else if (e.key === 'A') { e.preventDefault(); reanchor(S.current || cur); }
  else if (e.key === 'Escape') closePanel();
  else if (e.key === '/') { e.preventDefault(); find.focus(); }
  else if (P && (e.key === '=' || e.key === '+')) zoom(1.25);
  else if (P && e.key === '-') zoom(1 / 1.25);
});

// ── start: the trust root, then the stream ───────────────────────────────
setMode(S.mode);
fetch(BASE + '/tree/trust', { cache: 'no-store', redirect: 'error' })
  .then((r) => (r.ok ? r.text() : ''))
  .catch(() => '')
  .then((text) => {
    F.ids = createIds(parseTrust(text));
    connect(BASE, {
      events: take,
      status: (s) => { S.status = s; if (s === 'live') S.live = true; statusEl.textContent = statusText(); if (s === 'live') later(); },
      reset: () => {
        F.g = createGraph(); F.ids = createIds(F.ids.trust); TIX = createTicketIndex();
        S.anchor = ''; drawnPos = null; refsSig = ''; refsN = -1;
        render(true);
      },
    });
  });
