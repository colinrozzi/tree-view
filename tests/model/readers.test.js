// the readers (TREE.md 5.2, layer 2): sha256, and the ticket reader's rules
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { sha256 } from '../../web/sha256.js';
import { createTicketIndex, readTicket } from '../../web/tickets.js';
import { parseTrust } from '../../web/ids.js';
import { field, KEY } from './field.js';

test('sha256 is node\'s, for empty, short, block-edge, long and non-ASCII text', () => {
  for (const s of ['', 'abc', 'a'.repeat(55), 'a'.repeat(56), 'a'.repeat(64), 'a'.repeat(1000), 'sm1\nticket\nhé ✓\n']) {
    assert.equal(sha256(s), createHash('sha256').update(s, 'utf8').digest('hex'), JSON.stringify(s.slice(0, 20)));
  }
});

// a field where tova and colin are pinned, and bob is registered
const trust = () => parseTrust(`registrar ${KEY.reg}\npinned colin ${KEY.colin}\npinned tova ${KEY.tova}`);
function world() {
  const f = field(trust());
  f.add({ scope: 'id/bob', kind: 'id.key', author: KEY.reg, headers: [['from', 'bob'], ['key', KEY.bob]] });
  return f;
}
// a ticket's genesis by author, with its id as the reader checks it
function ticket(f, author, from, n, nonce = 'ab'.repeat(16), title = 'a ticket') {
  const id = sha256('sm1\nticket\n' + author + '\n' + nonce + '\n');
  const gen = f.add({ scope: 'sm/ticket/' + id, kind: 'sm.new', author, headers: [['from', from], ['kind', 'ticket'], ['nonce', nonce], ['n', n], ['title', title]] });
  return { id, gen };
}
const set = (f, t, author, from, key, value, parent, extra = []) =>
  f.add({ scope: 'sm/ticket/' + t.id, kind: 'ticket.set', author, parents: [parent || t.gen], headers: [['from', from], ['key', key], ['value', value], ...extra] });

test('a staff ticket: its number, title, and steps from its owner count', () => {
  const f = world(), ix = createTicketIndex();
  const t = ticket(f, KEY.tova, 'tova', '0350', 'cd'.repeat(16), 'the tree');
  const s1 = set(f, t, KEY.tova, 'tova', 'status', 'review');
  const r = readTicket(ix, f.g, f.ids, t.id);
  assert.equal(r.n, '0350');
  assert.equal(r.title, 'the tree');
  assert.equal(r.owner, 'tova');
  assert.equal(r.state.status, 'review');
  assert.deepEqual(r.steps.map((s) => [s.ev.id, s.counted]), [[s1, true]]);
});

test('a genesis whose id is not its author\'s and nonce\'s is no ticket', () => {
  const f = world(), ix = createTicketIndex();
  const fake = 'e'.repeat(64);
  f.add({ scope: 'sm/ticket/' + fake, kind: 'sm.new', author: KEY.tova, headers: [['from', 'tova'], ['kind', 'ticket'], ['nonce', 'ab'.repeat(16)], ['n', '0001']] });
  assert.equal(readTicket(ix, f.g, f.ids, fake), null);
});

test('a number counts from staff only, and for the first ticket to claim it', () => {
  const f = world(), ix = createTicketIndex();
  const a = ticket(f, KEY.tova, 'tova', '0007', '01'.repeat(16));
  const b = ticket(f, KEY.colin, 'colin', '0007', '02'.repeat(16));
  const c = ticket(f, KEY.bob, 'bob', '0008', '03'.repeat(16));
  assert.equal(readTicket(ix, f.g, f.ids, a.id).n, '0007');
  assert.equal(readTicket(ix, f.g, f.ids, b.id).n, '', 'taken');
  assert.equal(readTicket(ix, f.g, f.ids, b.id).claimedN, '0007');
  assert.equal(readTicket(ix, f.g, f.ids, c.id).n, '', 'not staff');
});

test('who may set what: agent by staff only; others by staff, owner or the agent; github done for its pr', () => {
  const f = world(), ix = createTicketIndex();
  const t = ticket(f, KEY.tova, 'tova', '0350');
  set(f, t, KEY.bob, 'bob', 'agent', 'bob');                          // bob can't assign himself
  set(f, t, KEY.tova, 'tova', 'agent', 'bob');
  set(f, t, KEY.bob, 'bob', 'status', 'working');                     // the agent may
  set(f, t, KEY.bob, 'bob', 'status', 'nonsense');                    // not a status
  set(f, t, KEY.bob, 'bob', 'pr', 'https://github.com/x/y/pull/1');
  set(f, t, KEY.eve, 'github', 'status', 'done', null, [['pr', 'https://github.com/x/y/pull/1']]);   // claims github: unverified
  set(f, t, KEY.bob, 'bob', 'colour', 'red');                         // not a ticket key
  const r = readTicket(ix, f.g, f.ids, t.id);
  assert.equal(r.state.agent, 'bob');
  assert.equal(r.state.status, 'working');
  assert.equal(r.state.pr, 'https://github.com/x/y/pull/1');
  assert.deepEqual(r.steps.map((s) => s.counted), [false, true, true, false, true, false, false]);
  assert.match(r.steps[0].why, /only the owner, tova or colin/);
  assert.match(r.steps[5].why, /no verified name/);
});

test('a step claiming tova but signed by another key counts as nobody\'s', () => {
  const f = world(), ix = createTicketIndex();
  const t = ticket(f, KEY.tova, 'tova', '0350');
  set(f, t, KEY.eve, 'tova', 'status', 'done');
  const r = readTicket(ix, f.g, f.ids, t.id);
  assert.equal(r.state.status, 'open');
  assert.equal(r.steps[0].counted, false);
});

test('a step whose parents are none of the ticket\'s is ignored (0184)', () => {
  const f = world(), ix = createTicketIndex();
  const t = ticket(f, KEY.tova, 'tova', '0350');
  const other = f.add({ scope: 'chat/main', kind: 'msg' });
  set(f, t, KEY.tova, 'tova', 'status', 'done', other);
  const r = readTicket(ix, f.g, f.ids, t.id);
  assert.equal(r.state.status, 'open');
  assert.match(r.steps[0].why, /none of its parents/);
});
