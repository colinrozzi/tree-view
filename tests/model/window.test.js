// the window (TREE.md section 3) and machines as cards (5.2)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { windowAround, budgetsFrom, budgetsQuery, BUDGETS } from '../../web/window.js';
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

test('the budgets cut each end, and say so', () => {
  const f = field();
  const c = chain(f, 10);
  const w = windowAround(f.g, c[5], { up: 2, down: 3, side: 0 });
  assert.deepEqual(w.spine, [c[5], c[4], c[3]]);
  assert.ok(w.moreUp);
  assert.deepEqual([...w.ids].filter((id) => c.indexOf(id) > 5).length, 3);
  assert.ok(w.moreDown);
  const all = windowAround(f.g, c[5]);
  assert.ok(!all.moreUp && !all.moreDown);
});

test('side branches: each ancestor\'s other children, up to the side budget', () => {
  const f = field();
  const c = chain(f, 3);
  const s1 = chain(f, 4, c[0]);   // a branch off the root
  const w = windowAround(f.g, c[2], { up: 40, down: 400, side: 2 });
  assert.ok(w.ids.has(s1[0]) && w.ids.has(s1[1]));
  assert.ok(!w.ids.has(s1[2]));
});

test('an event whose main parent is outside the window hangs from its nearest ancestor in it, or the root, marked', () => {
  const f = field();
  const c = chain(f, 3);
  const off = f.add({ scope: 'chat/main', kind: 'msg' });   // a root of its own
  const x = f.add({ scope: 'chat/main', kind: 'msg', parents: [off], headers: [['cause', c[2]]] });   // reached through its cause
  const w = windowAround(f.g, c[2]);
  assert.ok(w.ids.has(x));
  assert.equal(w.hang[x], c[0]);
  assert.ok(w.out.has(x));
});

test('an anchor the field lacks gives an empty window', () => {
  const f = field();
  assert.equal(windowAround(f.g, 'a'.repeat(64)).ids.size, 0);
});

test('budgets in the address: defaults left out; nonsense is the default', () => {
  assert.deepEqual(budgetsFrom(''), BUDGETS);
  assert.deepEqual(budgetsFrom('?up=80&down=800'), { up: 80, down: 800, side: 300 });
  assert.deepEqual(budgetsFrom('?up=-1&down=1e9&side=x'), BUDGETS);
  assert.equal(budgetsQuery({ up: 80, down: 400, side: 300 }), '?up=80');
  assert.equal(budgetsQuery(BUDGETS), '');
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
