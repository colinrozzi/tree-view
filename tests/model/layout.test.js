// the layout (TREE.md section 4): grow mode, new cards into a drawn layout, folds, thread mode
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { windowAround } from '../../web/window.js';
import { contract } from '../../web/machines.js';
import { cardTree, visible, growLayout, growInto, threadLayout, pipes, recency, heatOfAge, AGE_STOPS } from '../../web/layout.js';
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
const treeAt = (f, anchor, steps, grows) => {
  const w = windowAround(f.g, anchor, steps, grows);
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

test('a new card with children of its own (a late parent) goes in too, moving nothing', () => {
  const f = field();
  const root = f.add({ scope: 'chat/main', kind: 'msg' });
  const late = 'e'.repeat(64);
  f.add({ scope: 'chat/main', kind: 'msg', parents: [late] });
  const t0 = treeAt(f, root);
  const before = growLayout(t0, visible(t0));
  f.add({ id: late, scope: 'chat/main', kind: 'msg', parents: [root] });
  const t1 = treeAt(f, root);
  const after = growInto(t1, visible(t1), before);
  assert.deepEqual(after.get(root), before.get(root));
  assert.equal(after.get(late)[1], after.get(root)[1] + 1);
  assert.equal(after.get([...visible(t1)].find((k) => k !== root && k !== late))[1], after.get(root)[1] + 2);
});

// a card opened further (0359): its new cards go in at its edge, and nothing placed moves
test('opening a card earlier or later moves no card, and a second click adds more', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const { f, ids } = randomField(300, seed);
    const anchor = ids[150];
    let grows = [];
    let t = treeAt(f, anchor, 2, grows);
    let pos = growLayout(t, visible(t));
    const w0 = windowAround(f.g, anchor, 2);
    // the root's ancestors, then a card at the bottom edge, twice
    const edge = [...w0.ids].find((id) => (f.g.down[id] || []).some((k) => !w0.ids.has(k)));
    for (const g of [[w0.root, 'u', 3], [edge, 'd', 5], [edge, 'd', 10]]) {
      grows = grows.filter((e) => !(e[0] === g[0] && e[1] === g[1])).concat([g]);
      const t1 = treeAt(f, anchor, 2, grows);
      const after = growInto(t1, visible(t1), pos);
      assert.ok(after, `seed ${seed}: placed`);
      for (const [k, p] of pos) assert.deepEqual(after.get(k), p, `seed ${seed}: a card moved`);
      assert.equal(noOverlap(after), '', `seed ${seed}: overlap`);
      assert.equal(after.size, visible(t1).size);
      if (g[1] === 'u') for (const k of after.keys()) if (!pos.has(k)) assert.ok(after.get(k)[1] < pos.get(t.root)[1], `seed ${seed}: an ancestor below the root`);
      pos = after; t = t1;
    }
  }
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
  const t = treeAt(f, ids[0], 1, [[ids[0], 'd', 12000]]);
  const shown = visible(t);
  const t0 = performance.now();
  const pos = growLayout(t, shown);
  const ms = performance.now() - t0;
  assert.equal(pos.size, shown.size);
  assert.ok(ms < 1000, `${ms} ms`);
});

const SEC = 1000, MIN = 60 * SEC, HOUR = 60 * MIN, DAY = 24 * HOUR, WEEK = 7 * DAY;
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test('the age scale: its checkpoints at a minute, an hour, a day and a week, newest brightest', () => {
  near(heatOfAge(0), 1);
  near(heatOfAge(10 * SEC), 1);
  near(heatOfAge(MIN), 0.8);
  near(heatOfAge(HOUR), 0.6);
  near(heatOfAge(DAY), 0.4);
  near(heatOfAge(WEEK), 0.2);
  near(heatOfAge(365 * DAY), 0);
  near(heatOfAge(10 * 365 * DAY), 0);
  assert.deepEqual(AGE_STOPS.map(([, h]) => h), [1, 0.8, 0.6, 0.4, 0.2, 0]);
  // between two stops it moves with log(age): the geometric middle of an hour and a day is halfway
  near(heatOfAge(Math.sqrt(HOUR * DAY)), 0.5);
  // and it only ever falls as a card ages, without a jump at a stop
  let last = 2;
  for (let a = SEC; a < 2 * 365 * DAY; a *= 1.07) { const h = heatOfAge(a); assert.ok(h <= last, `rose at ${a}`); last = h; }
  for (const [a] of AGE_STOPS) assert.ok(Math.abs(heatOfAge(a * 0.999) - heatOfAge(a * 1.001)) < 0.01, `a jump at ${a}`);
});

test('recency is a card\'s age by the clock, the same wherever it is drawn', () => {
  const now = 1_800_000_000_000;
  const f = field();
  const root = f.add({ scope: 'chat/main', kind: 'msg', time: now - WEEK });
  const a = f.add({ scope: 'chat/main', kind: 'msg', parents: [root], time: now - HOUR });
  const b = f.add({ scope: 'chat/main', kind: 'msg', parents: [a], time: now - MIN });
  const w = windowAround(f.g, root);
  const c = contract(f.g, w.ids);
  const h = recency(f.g, c, [root, a, b], now);
  near(h.get(root), 0.2); near(h.get(a), 0.6); near(h.get(b), 0.8);
  // drawn alone, a card keeps its colour (0357 ranked the cards drawn: alone, any was the newest)
  near(recency(f.g, c, [a], now).get(a), 0.6);
  // and as the clock moves it drifts on its own: an hour on, the minute-old card is an hour old
  near(recency(f.g, c, [b], now + HOUR - MIN).get(b), 0.6);
});

test('a backdated event shows old and a future-dated one shows as just now, never newer', () => {
  const now = 1_800_000_000_000;
  const f = field();
  const root = f.add({ scope: 'chat/main', kind: 'msg', time: now - DAY });
  // admitted last, but claims a time before everything: it is as old as it says
  const back = f.add({ scope: 'chat/main', kind: 'msg', parents: [root], time: 1 });
  const ahead = f.add({ scope: 'chat/main', kind: 'msg', parents: [root], time: now + 365 * DAY });
  const w = windowAround(f.g, root);
  const c = contract(f.g, w.ids);
  const h = recency(f.g, c, [root, back, ahead], now);
  near(h.get(back), 0);
  near(h.get(ahead), 1);
  near(h.get(root), 0.4);
});

test('a machine card is as recent as its newest step', () => {
  const now = 1_800_000_000_000;
  const f = field();
  const root = f.add({ scope: 'chat/main', kind: 'msg', time: now - WEEK });
  const sm = 'sm/ticket/' + 'ab'.repeat(32);
  const gen = f.add({ scope: sm, kind: 'sm.new', parents: [root], time: now - DAY });
  const m = f.add({ scope: 'chat/main', kind: 'msg', parents: [root], time: now - DAY });
  f.add({ scope: sm, kind: 'sm.step', parents: [gen], time: now - MIN });
  const w = windowAround(f.g, root);
  const c = contract(f.g, w.ids);
  const h = recency(f.g, c, [root, gen, m], now);
  near(h.get(root), 0.2); near(h.get(m), 0.4); near(h.get(gen), 0.8);
});
