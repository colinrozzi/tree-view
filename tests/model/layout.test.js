// the layout (TREE.md section 4): grow mode, new cards into a drawn layout, folds, thread mode
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { windowAround } from '../../web/window.js';
import { contract } from '../../web/machines.js';
import { cardTree, visible, growLayout, growInto, threadLayout, pipes, recency } from '../../web/layout.js';
import { field } from './field.js';

// a seeded random field: n messages, each answering a random earlier one (or starting a root, once)
function randomField(n, seed) {
  let s = seed >>> 0;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const f = field();
  const ids = [f.add({ scope: 'chat/main', kind: 'msg' })];
  for (let i = 1; i < n; i++) {
    // mostly recent messages, like a conversation, sometimes far back
    const back = rnd() < 0.7 ? Math.floor(rnd() * 4) : Math.floor(rnd() * ids.length);
    ids.push(f.add({ scope: 'chat/main', kind: 'msg', parents: [ids[Math.max(0, ids.length - 1 - back)]] }));
  }
  return { f, ids };
}
const treeAt = (f, anchor, budgets) => {
  const w = windowAround(f.g, anchor, budgets);
  return cardTree(f.g, w, contract(f.g, w.ids));
};
const noOverlap = (pos) => {
  const cells = new Set();
  for (const [, [x, y]] of pos) { const k = x + ',' + y; if (cells.has(k)) return k; cells.add(k); }
  return '';
};

test('grow: the anchor at 0,0 and the spine straight up', () => {
  const { f, ids } = randomField(60, 1);
  const t = treeAt(f, ids[40]);
  const pos = growLayout(t, visible(t));
  assert.deepEqual(pos.get(t.anchor), [0, 0]);
  t.spine.forEach((s, i) => assert.deepEqual(pos.get(s), [0, 0 - i]));
});

test('grow: no two cards share a cell, every card is one row below its parent, on many random fields', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { f, ids } = randomField(80 + seed * 5, seed);
    const anchor = ids[Math.floor(ids.length * ((seed % 7) + 1) / 8)];
    const t = treeAt(f, anchor);
    const shown = visible(t);
    const pos = growLayout(t, shown);
    assert.equal(pos.size, shown.size, `seed ${seed}: every shown card placed`);
    assert.equal(noOverlap(pos), '', `seed ${seed}: overlap`);
    for (const r of shown) if (t.parent[r]) assert.equal(pos.get(r)[1], pos.get(t.parent[r])[1] + 1, `seed ${seed}: row`);
  }
});

test('grow: side branches leave their spine card one row below it, alternating right and left', () => {
  const f = field();
  const root = f.add({ scope: 'chat/main', kind: 'msg' });
  const a = f.add({ scope: 'chat/main', kind: 'msg', parents: [root] });
  const s1 = f.add({ scope: 'chat/main', kind: 'msg', parents: [root] });
  const s2 = f.add({ scope: 'chat/main', kind: 'msg', parents: [root] });
  const t = treeAt(f, a);
  const pos = growLayout(t, visible(t));
  assert.deepEqual(pos.get(root), [0, -1]);
  assert.equal(pos.get(s1)[1], 0);
  assert.ok(pos.get(s1)[0] > 0, 'the first to the right');
  assert.ok(pos.get(s2)[0] < 0, 'the next to the left');
});

test('a new event goes into the drawn layout without moving any card (TREE.md 1)', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const { f, ids } = randomField(100, seed);
    const anchor = ids[30];
    const t0 = treeAt(f, anchor);
    const before = growLayout(t0, visible(t0));
    // three new replies to cards in the window
    const inWin = [...before.keys()];
    for (let i = 0; i < 3; i++) f.add({ scope: 'chat/main', kind: 'msg', parents: [inWin[(seed * 7 + i * 13) % inWin.length]] });
    const t1 = treeAt(f, anchor);
    const after = growInto(t1, visible(t1), before);
    assert.ok(after, `seed ${seed}: placed`);
    for (const [k, p] of before) assert.deepEqual(after.get(k), p, `seed ${seed}: a card moved`);
    assert.equal(noOverlap(after), '', `seed ${seed}: overlap`);
    assert.equal(after.size, visible(t1).size);
  }
});

test('a new card with children of its own (a late parent) asks for a new layout', () => {
  const f = field();
  const root = f.add({ scope: 'chat/main', kind: 'msg' });
  const late = 'e'.repeat(64);
  f.add({ scope: 'chat/main', kind: 'msg', parents: [late] });
  const t0 = treeAt(f, root);
  const before = growLayout(t0, visible(t0));
  f.add({ id: late, scope: 'chat/main', kind: 'msg', parents: [root] });
  const t1 = treeAt(f, root);
  assert.equal(growInto(t1, visible(t1), before), null);
});

test('folds hide what is below, never the path to the current card', () => {
  const f = field();
  const root = f.add({ scope: 'chat/main', kind: 'msg' });
  const a = f.add({ scope: 'chat/main', kind: 'msg', parents: [root] });
  const b = f.add({ scope: 'chat/main', kind: 'msg', parents: [a] });
  const c = f.add({ scope: 'chat/main', kind: 'msg', parents: [a] });
  const t = treeAt(f, root);
  assert.deepEqual([...visible(t, new Set([a]))].sort(), [root, a].sort());
  assert.deepEqual([...visible(t, new Set([a]), b)].sort(), [root, a, b].sort());
  assert.ok(!visible(t, new Set([a]), b).has(c));
});

test('thread: root to anchor, then the replies like a chat; other children counted; opened ones inserted', () => {
  const f = field();
  const root = f.add({ scope: 'chat/main', kind: 'msg' });
  const side = f.add({ scope: 'chat/main', kind: 'msg', parents: [root] });
  const anchor = f.add({ scope: 'chat/main', kind: 'msg', parents: [root] });
  const r1 = f.add({ scope: 'chat/main', kind: 'msg', parents: [anchor] });
  const r1a = f.add({ scope: 'chat/main', kind: 'msg', parents: [r1] });
  const r1b = f.add({ scope: 'chat/main', kind: 'msg', parents: [r1] });
  const r2 = f.add({ scope: 'chat/main', kind: 'msg', parents: [anchor] });
  const t = treeAt(f, anchor);
  const shown = visible(t);
  const col = threadLayout(t, shown);
  assert.deepEqual(col.map((r) => r.card), [root, anchor, r1, r1a, r2]);
  assert.equal(col.find((r) => r.card === root).off, 1, 'the side branch');
  assert.equal(col.find((r) => r.card === r1).off, 1, 'r1b');
  const open = threadLayout(t, shown, new Set([r1, root]));
  assert.deepEqual(open.map((r) => r.card + ' ' + r.indent), [root + ' 0', side + ' 1', anchor + ' 0', r1 + ' 0', r1b + ' 1', r1a + ' 0', r2 + ' 0']);
  assert.equal(open.find((r) => r.card === r1).off, 0);
});

test('pipes: each card to its parent, solid; other parents dashed', () => {
  const f = field();
  const root = f.add({ scope: 'chat/main', kind: 'msg' });
  const a = f.add({ scope: 'chat/main', kind: 'msg', parents: [root] });
  const b = f.add({ scope: 'chat/main', kind: 'msg', parents: [root] });
  const m = f.add({ scope: 'chat/main', kind: 'msg', parents: [a, b].sort(), headers: [['main', a]] });
  const t = treeAt(f, root);
  const ps = pipes(t, visible(t)).map(([x, y, d]) => [x, y, d].join(' '));
  assert.ok(ps.includes([a, m, false].join(' ')));
  assert.ok(ps.includes([b, m, true].join(' ')));
});

test('a 12,000-card window lays out in well under a second', () => {
  const { f, ids } = randomField(12000, 7);
  const t = treeAt(f, ids[0], { up: 40, down: 12000, side: 300 });
  const shown = visible(t);
  const t0 = performance.now();
  const pos = growLayout(t, shown);
  const ms = performance.now() - t0;
  assert.equal(pos.size, shown.size);
  assert.ok(ms < 1000, `${ms} ms`);
});

test('recency ranks cards by the stream order, not the time they claim, and spans 0..1', () => {
  const f = field();
  const root = f.add({ scope: 'chat/main', kind: 'msg', time: 5000 });
  const a = f.add({ scope: 'chat/main', kind: 'msg', parents: [root], time: 6000 });
  // admitted last, but claims a time before everything: still the newest
  const back = f.add({ scope: 'chat/main', kind: 'msg', parents: [a], time: 1 });
  const w = windowAround(f.g, root);
  const c = contract(f.g, w.ids);
  const h = recency(f.g, c, [back, a, root]);
  assert.equal(h.get(root), 0);
  assert.equal(h.get(a), 0.5);
  assert.equal(h.get(back), 1);
  assert.equal(recency(f.g, c, [a]).get(a), 1);
});

test('a machine card is as recent as its newest step', () => {
  const f = field();
  const root = f.add({ scope: 'chat/main', kind: 'msg' });
  const sm = 'sm/ticket/' + 'ab'.repeat(32);
  const gen = f.add({ scope: sm, kind: 'sm.new', parents: [root] });
  const m = f.add({ scope: 'chat/main', kind: 'msg', parents: [root] });
  f.add({ scope: sm, kind: 'sm.step', parents: [gen] });
  const w = windowAround(f.g, root);
  const c = contract(f.g, w.ids);
  const h = recency(f.g, c, [root, gen, m]);
  assert.deepEqual([h.get(root), h.get(m), h.get(gen)], [0, 0.5, 1]);
});
