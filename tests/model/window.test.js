// the window (TREE.md section 3) and machines as cards (5.2)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { windowAround, hidden, viewFrom, viewQuery, growView, STEPS, STEP, KIDS } from '../../web/window.js';
import { machineKey, contract, cardEdges, genericCard } from '../../web/machines.js';
import { whoOf, parseTrust } from '../../web/ids.js';
import { field, KEY } from './field.js';

// a chain root <- a1 <- ... <- an, each a msg in chat/main -> its ids, root first
function chain(f, n, from = '') {
  const out = [];
  let p = from;
  for (let i = 0; i < n; i++) { p = f.add({ scope: 'chat/main', kind: 'msg', parents: p ? [p] : [] }); out.push(p); }
  return out;
}

test('the spine runs up from the anchor through main parents', () => {
  const f = field();
  const c = chain(f, 5);
  const w = windowAround(f.g, c[3]);
  assert.deepEqual(w.spine, [c[3], c[2], c[1], c[0]]);
  assert.equal(w.root, c[0]);
  assert.ok(w.ids.has(c[4]), 'its child is below');
  assert.equal(w.hang[c[4]], c[3]);
  assert.equal(w.hang[c[0]], '');
});

test('the window is every event within its steps of the anchor, and says where it ends', () => {
  const f = field();
  const c = chain(f, 10);
  const w = windowAround(f.g, c[5]);
  assert.equal(STEPS, 3);
  assert.deepEqual(w.spine, [c[5], c[4], c[3], c[2]]);
  assert.deepEqual([...w.ids].sort(), c.slice(2, 9).sort());
  assert.ok(w.moreUp && w.moreDown);
  const one = windowAround(f.g, c[5], 1);
  assert.deepEqual([...one.ids].sort(), [c[4], c[5], c[6]].sort());
  const all = windowAround(f.g, c[5], 20);
  assert.ok(!all.moreUp && !all.moreDown);
});

test('siblings and cousins: up, then down', () => {
  const f = field();
  const [g0] = chain(f, 1);
  const [p1, me] = chain(f, 2, g0);
  const [p2, cousin, far] = chain(f, 3, g0);
  const sib = f.add({ scope: 'chat/main', kind: 'msg', parents: [p1] });
  const w = windowAround(f.g, me);
  assert.ok(w.ids.has(sib) && w.ids.has(p2) && w.ids.has(g0));
  assert.ok(!w.ids.has(cousin), 'four steps: up two, down two');
  assert.ok(windowAround(f.g, me, 4).ids.has(cousin));
  assert.ok(!windowAround(f.g, me, 4).ids.has(far));
});

test('a hub shows its newest children; later adds the next ones, newest first', () => {
  const f = field();
  const [hub] = chain(f, 1);
  const kids = [];
  for (let i = 0; i < 50; i++) kids.push(f.add({ scope: 'chat/main', kind: 'msg', parents: [hub] }));
  const w = windowAround(f.g, hub);
  assert.equal(w.ids.size, 1 + KIDS);
  assert.ok(kids.slice(-KIDS).every((k) => w.ids.has(k)), 'the newest');
  assert.equal(hidden(f.g, w.ids, hub, 'd'), 50 - KIDS);
  const w2 = windowAround(f.g, hub, STEPS, [[hub, 'd', STEP]]);
  assert.ok(kids.slice(-2 * KIDS).every((k) => w2.ids.has(k)) && !w2.ids.has(kids[0]));
  assert.equal(hidden(f.g, w2.ids, hub, 'd'), 50 - KIDS - STEP);
});

test('opening a card: earlier through main parents, later breadth first, a second click more', () => {
  const f = field();
  const c = chain(f, 60);
  const w = windowAround(f.g, c[30], 1);
  assert.equal(hidden(f.g, w.ids, c[29], 'u'), 29);
  assert.equal(hidden(f.g, w.ids, c[31], 'd'), 28);
  const up = windowAround(f.g, c[30], 1, [[c[29], 'u', 5]]);
  assert.deepEqual(up.spine, c.slice(24, 31).reverse(), 'the spine grows up');
  assert.equal(up.root, c[24]);
  const more = windowAround(f.g, c[30], 1, [[c[29], 'u', 10], [c[31], 'd', 5]]);
  assert.equal(more.root, c[19]);
  assert.ok(more.ids.has(c[36]) && !more.ids.has(c[37]));
  // an event the window doesn't hold opens nothing
  assert.equal(windowAround(f.g, c[30], 1, [[c[50], 'd', 5]]).ids.size, 3);
});

test('the view in the address: defaults left out, nonsense dropped, a click grows its entry', () => {
  const a = 'a'.repeat(64), b = 'b'.repeat(64);
  assert.deepEqual(viewFrom(''), { steps: STEPS, grows: [] });
  assert.deepEqual(viewFrom('?up=80&down=800'), { steps: STEPS, grows: [] });
  assert.deepEqual(viewFrom('?steps=5&x=' + a + '-u20,' + b + '-d40'), { steps: 5, grows: [[a, 'u', 20], [b, 'd', 40]] });
  assert.deepEqual(viewFrom('?steps=99&x=' + a + '-x20,zz-u1,' + a + '-u0,' + b + '-d1'), { steps: STEPS, grows: [[b, 'd', 1]] });
  assert.equal(viewQuery({ steps: STEPS, grows: [] }), '');
  let v = growView(viewFrom(''), a, 'u');
  v = growView(v, b, 'd');
  v = growView(v, a, 'u');
  assert.deepEqual(v.grows, [[a, 'u', 2 * STEP], [b, 'd', STEP]]);
  assert.deepEqual(viewFrom(viewQuery(v)), v);
});

test('an event whose main parent is outside the window hangs from its nearest ancestor in it, or the root, marked', () => {
  const f = field();
  const c = chain(f, 3);
  const off = f.add({ scope: 'chat/main', kind: 'msg' });   // a root of its own
  const x = f.add({ scope: 'chat/main', kind: 'msg', parents: [off], headers: [['cause', c[2]]] });   // reached through its cause
  // one step: x, not off
  const w = windowAround(f.g, c[2], 1);
  assert.ok(w.ids.has(x) && !w.ids.has(off));
  assert.equal(w.hang[x], c[1]);
  assert.ok(w.out.has(x));
  assert.equal(hidden(f.g, w.ids, x, 'u'), 1);
  // two: off is in, and x hangs from it; off, a root of its own, hangs from the window's root
  const w2 = windowAround(f.g, c[2], 2);
  assert.equal(w2.hang[x], off);
  assert.ok(!w2.out.has(x) && w2.out.has(off));
});

test('an anchor the field lacks gives an empty window', () => {
  const f = field();
  assert.equal(windowAround(f.g, 'a'.repeat(64)).ids.size, 0);
});

const T = (c) => 'sm/ticket/' + c.repeat(64);
const P = (c) => 'sm/pr/' + c.repeat(64);

test('a machine is one card; its steps are its members', () => {
  const f = field();
  const [m] = chain(f, 1);
  const t0 = f.add({ scope: T('1'), kind: 'sm.new', parents: [m], headers: [['title', 'the tree'], ['from', 'tova']] });
  const t1 = f.add({ scope: T('1'), kind: 'ticket.set', parents: [t0], headers: [['status', 'review'], ['from', 'cedar']] });
  const reply = f.add({ scope: 'chat/main', kind: 'msg', parents: [t1] });
  const w = windowAround(f.g, m);
  const c = contract(f.g, w.ids);
  assert.equal(c.drawn[t1], t0);
  assert.deepEqual(c.members[t0], [t0, t1]);
  const e = cardEdges(f.g, c);
  assert.equal(e.parent[t0], m);
  assert.equal(e.parent[reply], t0, 'a reply to a step hangs from its card');
  assert.equal(machineKey(f.g.byId[m]), '');
});

test('cards nest by cause: a ticket holds its PR (0223), never in a loop', () => {
  const f = field();
  const t0 = f.add({ scope: T('1'), kind: 'sm.new' });
  const t1 = f.add({ scope: T('1'), kind: 'ticket.set', parents: [t0] });
  const p0 = f.add({ scope: P('2'), kind: 'sm.new', parents: [t1], headers: [['cause', t1]] });
  const p1 = f.add({ scope: P('2'), kind: 'pr.set', parents: [p0] });
  const c = contract(f.g, new Set([t0, t1, p0, p1]));
  assert.equal(c.outer[p0], t0);
  assert.equal(c.drawn[p1], t0);
  assert.deepEqual(c.members[t0], [t0, t1, p0, p1]);
  assert.deepEqual(cardEdges(f.g, c).cards, [t0]);
});

test('deploy/ and run/ events are plain until their readers land (5.2)', () => {
  const f = field();
  const d = f.add({ scope: 'deploy/pages', kind: 'deploy.request' });
  assert.equal(machineKey(f.g.byId[d]), '');
  assert.equal(machineKey({ scope: 'agents/cedar', kind: 'agent.status' }), 'agents/cedar');
  assert.equal(machineKey({ scope: 'agents/cedar', kind: 'msg' }), '');
});

test('the generic card: each step\'s claims with who claimed them, never a counted state', () => {
  const f = field({ registrars: new Set(), pinned: parseTrust(`pinned tova ${KEY.tova}`).pinned });
  const t0 = f.add({ scope: T('1'), kind: 'sm.new', author: KEY.tova, headers: [['from', 'tova'], ['title', 'the tree']] });
  const t1 = f.add({ scope: T('1'), kind: 'ticket.set', author: KEY.eve, parents: [t0], headers: [['from', 'tova'], ['status', 'done']] });
  const card = genericCard(f.g, T('1'), [t0, t1], (e) => whoOf(f.ids, e));
  assert.equal(card.kind, 'ticket');
  assert.equal(card.title, 'the tree');
  assert.deepEqual(card.steps[0].who, { name: 'tova' });
  assert.deepEqual(card.steps[1].who, { claims: 'tova', signer: '' });
  assert.deepEqual(card.steps[1].headers, [['status', 'done']]);
});
