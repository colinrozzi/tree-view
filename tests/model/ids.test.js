// identities and refs (TREE.md 5.3, 5.4): lux's cases, each of which must read "claims", never
// the name
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTrust, whoOf, refList, refTitle } from '../../web/ids.js';
import { field, ev, KEY } from './field.js';

const trust = () => parseTrust(`registrar ${KEY.reg}\npinned colin ${KEY.colin}\npinned tova ${KEY.tova}\nsomething later\n`);
const key = (name, k, author, time) => ({ scope: 'id/' + name, kind: 'id.key', author, time, headers: [['from', name], ['key', k]] });
const retire = (name, k, author, time) => ({ scope: 'id/' + name, kind: 'id.retire', author, time, headers: [['from', name], ['key', k]] });
const msg = (from, author, time = 5000) => ev({ scope: 'chat/main', kind: 'msg', author, time, headers: [['from', from]] });

test('the trust text: registrars and pinned keys; a line it does not know is skipped', () => {
  const t = trust();
  assert.ok(t.registrars.has(KEY.reg));
  assert.ok(t.pinned.get('colin').has(KEY.colin));
  assert.equal(t.pinned.size, 2);
  assert.equal(parseTrust('registrar ZZ\npinned Colin ' + KEY.colin).pinned.size + parseTrust('registrar ZZ').registrars.size, 0);
});

test('a pinned name is its pinned key; anyone else signing as it claims', () => {
  const f = field(trust());
  assert.deepEqual(whoOf(f.ids, msg('colin', KEY.colin)), { name: 'colin' });
  assert.deepEqual(whoOf(f.ids, msg('colin', KEY.eve)), { claims: 'colin', signer: '' });
});

test('a first key from a registrar counts', () => {
  const f = field(trust());
  f.add(key('bob', KEY.bob, KEY.reg));
  assert.deepEqual(whoOf(f.ids, msg('bob', KEY.bob)), { name: 'bob' });
  assert.deepEqual(whoOf(f.ids, msg('alice', KEY.bob)), { claims: 'alice', signer: 'bob' });
});

test('lux: a forged first key from a non-registrar claims', () => {
  const f = field(trust());
  f.add(key('bob', KEY.eve, KEY.eve));
  assert.deepEqual(whoOf(f.ids, msg('bob', KEY.eve)), { claims: 'bob', signer: '' });
});

test('lux: a key added by a stranger claims', () => {
  const f = field(trust());
  f.add(key('bob', KEY.bob, KEY.reg));
  f.add(key('bob', KEY.eve, KEY.eve));
  assert.deepEqual(whoOf(f.ids, msg('bob', KEY.eve)), { claims: 'bob', signer: '' });
  f.add(key('bob', KEY.bob2, KEY.bob));
  assert.deepEqual(whoOf(f.ids, msg('bob', KEY.bob2)), { name: 'bob' }, 'one of its own keys may add the next');
});

test('lux: a retired key added again claims', () => {
  const f = field(trust());
  f.add(key('bob', KEY.bob, KEY.reg));
  f.add(key('bob', KEY.bob2, KEY.bob));
  f.add(retire('bob', KEY.bob, KEY.bob2, 3000));
  f.add(key('bob', KEY.bob, KEY.reg));
  assert.deepEqual(whoOf(f.ids, msg('bob', KEY.bob, 5000)), { claims: 'bob', signer: '' });
});

test('a retired key counts only for events before its retirement, in time and in the stream (lux)', () => {
  const f = field(trust());
  f.add(key('bob', KEY.bob, KEY.reg));
  f.add(key('bob', KEY.bob2, KEY.bob));
  const before = f.add({ scope: 'chat/main', kind: 'msg', author: KEY.bob, time: 2000, headers: [['from', 'bob']] });
  f.add(retire('bob', KEY.bob, KEY.bob2, 3000));
  const backdated = f.add({ scope: 'chat/main', kind: 'msg', author: KEY.bob, time: 2500, headers: [['from', 'bob']] });
  assert.deepEqual(whoOf(f.ids, f.g.byId[before]), { name: 'bob' }, 'signed and admitted before its retirement, it counts');
  assert.deepEqual(whoOf(f.ids, f.g.byId[backdated]), { claims: 'bob', signer: '' }, 'dated before but admitted after: claims');
});

test('lux: the last key retired is ignored', () => {
  const f = field(trust());
  f.add(key('bob', KEY.bob, KEY.reg));
  f.add(retire('bob', KEY.bob, KEY.bob, 3000));
  assert.deepEqual(whoOf(f.ids, msg('bob', KEY.bob)), { name: 'bob' });
});

test('lux: a pinned name given a new key in id/ claims', () => {
  const f = field(trust());
  f.add(key('colin', KEY.eve, KEY.reg));
  f.add(key('colin', KEY.eve, KEY.colin));
  assert.deepEqual(whoOf(f.ids, msg('colin', KEY.eve)), { claims: 'colin', signer: '' });
});

test('id/ events apply in the order they came, never by time', () => {
  const f = field(trust());
  f.add(key('bob', KEY.bob2, KEY.bob, 1));   // before bob has any key: not counted, whatever its time
  f.add(key('bob', KEY.bob, KEY.reg, 9));
  assert.deepEqual(whoOf(f.ids, msg('bob', KEY.bob2)), { claims: 'bob', signer: '' });
});

test('an id event whose from is not its scope name is ignored', () => {
  const f = field(trust());
  f.add({ scope: 'id/bob', kind: 'id.key', author: KEY.reg, headers: [['from', 'alice'], ['key', KEY.bob]] });
  assert.deepEqual(whoOf(f.ids, msg('bob', KEY.bob)), { claims: 'bob', signer: '' });
});

const ref = (owner, name, target, author) => ({ scope: 'ref/' + owner, kind: 'ref.set', author, headers: [['from', owner], ['name', name], ['target', target]] });

test('refs: newest wins, - deletes, shared first; a non-owner\'s ref is ignored (5.4)', () => {
  const f = field(trust());
  const a = 'a'.repeat(64), b = 'b'.repeat(64);
  f.add(ref('shared', 't0350', a, KEY.eve));
  f.add(ref('shared', 't0350', b, KEY.bob));
  f.add(ref('colin', 'here', a, KEY.colin));
  f.add(ref('colin', 'evil', a, KEY.eve));
  f.add(ref('shared', 'gone', a, KEY.eve));
  f.add(ref('shared', 'gone', '-', KEY.eve));
  const rs = refList(f.ids);
  assert.deepEqual(rs.map((r) => refTitle(r) + ' ' + r.target[0]), ['t0350 b', "colin's here a"]);
});

test('a ref whose target is not an id is kept but never linkable (5.5)', () => {
  const f = field(trust());
  f.add(ref('shared', 'x', 'javascript:alert(1)', KEY.eve));
  const [r] = refList(f.ids);
  assert.equal(r.linkable, false);
});
