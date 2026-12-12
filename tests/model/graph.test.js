// the graph (TREE.md section 2) and event parsing
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseEvent, headers, isId } from '../../web/event.js';
import { mainParent, otherParents } from '../../web/graph.js';
import { field, freshId, ev } from './field.js';

test('an event file is read: headers, parents, body headers, text', () => {
  const p1 = freshId(), p2 = freshId();
  const e = ev({ scope: 'chat/main', kind: 'msg', time: 42, parents: [p1, p2], headers: [['from', 'colin'], ['to', 'tova'], ['from', 'eve']], text: 'hello\n\nthere' });
  assert.equal(e.kind, 'msg');
  assert.equal(e.time, 42);
  assert.deepEqual(e.parents, [p1, p2]);
  assert.equal(e.h.from, 'colin', 'the first of a header wins');
  assert.deepEqual(e.all.from, ['colin', 'eve']);
  assert.equal(e.text, 'hello\n\nthere');
  assert.equal(e.sig.length, 128);
});

test('a body with no blank line is all headers; an empty body is none', () => {
  assert.deepEqual(headers('a 1\nb 2').h, { a: '1', b: '2' });
  assert.equal(headers('a 1').text, '');
  const e = parseEvent(freshId(), 's', 'k', 'sig x\nfield 1\nauthor a\nscope s\nkind k\ntime 1\nbody 0\n');
  assert.deepEqual(e.h, {});
});

test('isId takes 64 lowercase hex only', () => {
  assert.ok(isId('a'.repeat(64)));
  assert.ok(!isId('A'.repeat(64)));
  assert.ok(!isId('a'.repeat(63)));
  assert.ok(!isId('javascript:alert(1)'));
  assert.ok(!isId(undefined));
});

test('a repeated event is dropped', () => {
  const f = field();
  const id = f.add({ scope: 'chat/main', kind: 'msg' });
  f.add({ id, scope: 'chat/main', kind: 'msg' });
  assert.equal(f.g.order.length, 1);
});

test('an edge to an event not held yet waits for it', () => {
  const f = field();
  const p = freshId();
  const c = f.add({ scope: 'chat/main', kind: 'msg', parents: [p] });
  assert.equal(mainParent(f.g, c), '');
  f.add({ id: p, scope: 'chat/main', kind: 'msg' });
  assert.equal(mainParent(f.g, c), p);
  assert.deepEqual(f.g.down[p], [c]);
});

test('a cause that arrives late is linked, not dropped (the desktop dropped it, session.js:62)', () => {
  const f = field();
  const p = f.add({ scope: 'chat/main', kind: 'msg' });
  const cz = freshId();
  const c = f.add({ scope: 'chat/main', kind: 'msg', parents: [p], headers: [['cause', cz]] });
  f.add({ id: cz, scope: 'sm/ticket/' + 'b'.repeat(64), kind: 'ticket.set' });
  assert.deepEqual(f.g.up[c].map((u) => u.via + ' ' + u.id), ['parent ' + p, 'cause ' + cz]);
  assert.deepEqual(f.g.down[cz], [c]);
});

test('two cause headers count as none', () => {
  const f = field();
  const a = f.add({ scope: 'x', kind: 'k' }), b = f.add({ scope: 'x', kind: 'k' });
  const c = f.add({ scope: 'x', kind: 'k', headers: [['cause', a], ['cause', b]] });
  assert.equal(f.g.causeOf[c], undefined);
  assert.ok(f.g.dupCause[c]);
  assert.equal((f.g.up[c] || []).length, 0);
});

test('main header: the parent the author meant (0233)', () => {
  const f = field();
  const a = f.add({ scope: 'chat/main', kind: 'msg' }), b = f.add({ scope: 'chat/main', kind: 'msg' });
  const [lo, hi] = [a, b].sort();
  const c = f.add({ scope: 'chat/main', kind: 'msg', parents: [lo, hi], headers: [['main', hi]] });
  assert.equal(mainParent(f.g, c), hi);
  assert.deepEqual(otherParents(f.g, c), [lo]);
  const d = f.add({ scope: 'chat/main', kind: 'msg', parents: [lo, hi], headers: [['main', freshId()]] });
  assert.equal(mainParent(f.g, d), lo, 'a main naming no parent is ignored');
});

test('a genesis hangs from its cause; its sequence parent is dashed (0344)', () => {
  const f = field();
  const prev = f.add({ scope: 'sm/ticket/' + '1'.repeat(64), kind: 'sm.new' });
  const msg = f.add({ scope: 'chat/main', kind: 'msg' });
  const t = f.add({ scope: 'sm/ticket/' + '2'.repeat(64), kind: 'sm.new', parents: [prev, msg].sort(), headers: [['cause', msg]] });
  assert.equal(mainParent(f.g, t), msg);
  assert.deepEqual(otherParents(f.g, t), [prev]);
});

test('a genesis whose one parent is in another scope takes it as its cause, in either order (0184, 0219)', () => {
  const f = field();
  const msg = freshId();
  const t = f.add({ scope: 'sm/ticket/' + '3'.repeat(64), kind: 'sm.new', parents: [msg] });
  f.add({ id: msg, scope: 'chat/main', kind: 'msg' });
  assert.equal(f.g.causeOf[t], msg);
  assert.deepEqual(f.g.up[t], [{ id: msg, via: 'cause' }]);
  const t2 = f.add({ scope: 'chat/main', kind: 'sm.new', parents: [msg] });
  assert.equal(f.g.causeOf[t2], undefined, 'a parent in the same scope is only a parent');
});

test('the main parent: first parent edge, then the cause', () => {
  const f = field();
  const a = f.add({ scope: 'x', kind: 'k' }), cz = f.add({ scope: 'y', kind: 'k' });
  const c = f.add({ scope: 'x', kind: 'k', parents: [a], headers: [['cause', cz]] });
  assert.equal(mainParent(f.g, c), a);
  const d = f.add({ scope: 'x', kind: 'k', headers: [['cause', cz]] });
  assert.equal(mainParent(f.g, d), cz);
});
