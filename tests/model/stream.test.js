// pull (STREAM.md 2.6): the node's replies, read by length with bounds (lux)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePull, PULL_RECORD_MAX } from '../../web/stream.js';

const enc = new TextEncoder();
const hex = (c) => c.repeat(64);
// a record and a reply as the node frames them (lengths in bytes)
const record = (id, scope, kind, file) => { const f = enc.encode(file); return [enc.encode(`${id} ${scope} ${kind} ${f.length}\n`), f]; };
const reply = (cursor, more, records) => {
  const parts = [enc.encode(`${cursor} ${more}\n`), ...records.flat()];
  const n = parts.reduce((a, p) => a + p.length, 0);
  return [enc.encode(`ok ${n}\n`), ...parts];
};
const join = (parts) => { const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let i = 0; for (const p of parts) { out.set(p, i); i += p.length; } return out; };

test('replies in the node framing: pages, cursors, more, files with any bytes', () => {
  const file = 'sig 00\nfield 1\nbody 9\nhé, ok\n\nx';   // a newline, a blank line and a non-ASCII byte
  const body = join([...reply(hex('a'), 1, [record(hex('1'), 'chat/main', 'msg', file), record(hex('2'), 'x/y', 'x.note', '')]),
                     ...reply(hex('b'), 0, [])]);
  const { pages, whole } = parsePull(body);
  assert.ok(whole);
  assert.equal(pages.length, 2);
  assert.deepEqual(pages[0].events.map((e) => e[0]), [hex('1'), hex('2')]);
  assert.equal(pages[0].events[0][3], file);
  assert.equal(pages[0].cursor, hex('a'));
  assert.equal(pages[0].more, true);
  assert.equal(pages[1].more, false);
});

test('an empty field: one reply with cursor -', () => {
  const { pages, whole } = parsePull(join(reply('-', 0, [])));
  assert.ok(whole);
  assert.deepEqual(pages, [{ cursor: '-', more: false, events: [] }]);
});

test('a misframed body keeps only the replies parsed whole, and never scans on', () => {
  const good = reply(hex('a'), 1, [record(hex('1'), 's', 'k', 'one')]);
  const cases = {
    'a bad reply header': [enc.encode('OK 5\nhello')],
    'a reply longer than the body': [enc.encode('ok 999\n' + hex('c') + ' 0\n')],
    'a bad payload line': [...reply('nothex', 0, [])],
    'a record past its reply': (() => { const r = reply(hex('c'), 0, [record(hex('3'), 's', 'k', 'abc')]); r[r.length - 1] = enc.encode('ab'); r[0] = enc.encode(`ok ${r.slice(1).reduce((a, p) => a + p.length, 0)}\n`); return r; })(),
    'a record header that is not one': [...reply(hex('c'), 0, [[enc.encode('<script> s k 3\n'), enc.encode('abc')]])],
    'a record over the bound': [enc.encode(`ok 200\n${hex('c')} 0\n${hex('3')} s k ${PULL_RECORD_MAX + 1}\n`)],
    'a trailing half reply': [enc.encode('ok 40\n' + hex('d'))],
  };
  for (const [what, tail] of Object.entries(cases)) {
    const { pages, whole } = parsePull(join([...good, ...tail]));
    assert.equal(whole, false, what);
    assert.equal(pages.length, 1, what);
    assert.equal(pages[0].events[0][3], 'one', what);
  }
});
