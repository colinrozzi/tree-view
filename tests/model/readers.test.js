// the readers (TREE.md 5.2, layer 2): sha256, and the ticket reader's rules
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { sha256 } from '../../web/sha256.js';
import { createTicketIndex, readTicket } from '../../web/tickets.js';
import { createPrIndex, readPr } from '../../web/prs.js';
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

// ── the PR reader ─────────────────────────────────────────────────────────
const MERGER = hex2('7');
function hex2(c) { return c.repeat(64); }
const prTrust = () => parseTrust(`registrar ${KEY.reg}\npinned colin ${KEY.colin}\npinned tova ${KEY.tova}\nmerger ${MERGER}`);
function prWorld() {
  const f = field(prTrust());
  f.add({ scope: 'id/bob', kind: 'id.key', author: KEY.reg, headers: [['from', 'bob'], ['key', KEY.bob]] });
  return f;
}
function pr(f, author, from, n, extra = [], nonce = 'ab'.repeat(16)) {
  const id = sha256('sm1\npr\n' + author + '\n' + nonce + '\n');
  const gen = f.add({ scope: 'sm/pr/' + id, kind: 'sm.new', author, headers: [['from', from], ['kind', 'pr'], ['nonce', nonce], ['n', n], ['title', 'a PR'], ...(extra.some(([k]) => k === 'repo') ? [] : [['repo', 'experiment']]), ...extra] });
  return { id, gen };
}
const pset = (f, p, author, from, key, value, parent) =>
  f.add({ scope: 'sm/pr/' + p.id, kind: 'pr.set', author, parents: [parent || p.gen], headers: [['from', from], ['key', key], ...(key === 'note' ? [] : [['value', value]])], ...(key === 'note' ? { text: value } : {}) });

test('trust: a merger line is read; a bad one is skipped', () => {
  const t = parseTrust(`merger ${MERGER}\nmerger nothex\nmerger ${MERGER} extra`);
  assert.deepEqual([...t.mergers], [MERGER]);
});

test('a PR opened by a numberer for its author: number, title, ticket, author', () => {
  const f = prWorld(), ix = createPrIndex();
  const p = pr(f, KEY.tova, 'tova', '41', [['author', 'bob'], ['ticket', '0350'], ['ref', 'tree'], ['base', 'master']]);
  const r = readPr(ix, f.g, f.ids, p.id);
  assert.equal(r.n, '41');
  assert.equal(r.author, 'bob');
  assert.equal(r.ticket, '0350');
  assert.equal(r.state.status, 'open');
  assert.equal(readPr(ix, f.g, f.ids, 'e'.repeat(64)), null);
});

test('a PR number counts from a verified numberer only, and the first to claim it', () => {
  const f = prWorld(), ix = createPrIndex();
  const a = pr(f, KEY.tova, 'tova', '7', [], '01'.repeat(16));
  const b = pr(f, KEY.colin, 'colin', '7', [], '02'.repeat(16));
  const c = pr(f, KEY.bob, 'bob', '8', [], '03'.repeat(16));
  const d = pr(f, KEY.eve, 'prs', '9', [], '04'.repeat(16));     // claims prs, not its key
  assert.equal(readPr(ix, f.g, f.ids, a.id).n, '7');
  assert.equal(readPr(ix, f.g, f.ids, b.id).n, '');
  assert.equal(readPr(ix, f.g, f.ids, c.id).n, '');
  assert.equal(readPr(ix, f.g, f.ids, d.id).n, '');
  assert.equal(readPr(ix, f.g, f.ids, d.id).author, '', 'no verified owner names no author');
});

test('merged only from a merger key; then only a merger changes its status', () => {
  const f = prWorld(), ix = createPrIndex();
  const p = pr(f, KEY.tova, 'tova', '41', [['author', 'bob']]);
  const sha = '1'.repeat(40);
  pset(f, p, KEY.bob, 'bob', 'status', 'draft');                      // its author may
  pset(f, p, KEY.tova, 'tova', 'merged', sha);                        // tova's name, not a merger key
  pset(f, p, KEY.bob, 'bob', 'merge', sha);                           // only colin or tova merge
  pset(f, p, MERGER, 'tova', 'merged', sha);                          // the merger key
  pset(f, p, KEY.bob, 'bob', 'status', 'open');                       // too late
  pset(f, p, KEY.bob, 'bob', 'note', 'thanks');                       // a note still counts
  pset(f, p, KEY.eve, 'eve', 'note', 'hi');                           // not its author
  const r = readPr(ix, f.g, f.ids, p.id);
  assert.equal(r.state.status, 'merged');
  assert.equal(r.merged, sha);
  assert.equal(r.state.note, 'thanks');
  assert.deepEqual(r.steps.map((s) => s.counted), [true, false, false, true, false, true, false]);
  assert.match(r.steps[1].why, /merger key/);
  assert.match(r.steps[2].why, /only colin or tova/);
  assert.match(r.steps[4].why, /only a merger/);
});

test('github merges off experiment only, by its verified name', () => {
  const gh = hex2('6');
  const f = field(parseTrust(`registrar ${KEY.reg}\npinned tova ${KEY.tova}\npinned github ${gh}`)), ix = createPrIndex();
  const a = pr(f, KEY.tova, 'tova', '1', [['repo', 'wisp']], '05'.repeat(16));
  const b = pr(f, KEY.tova, 'tova', '2', [], '06'.repeat(16));
  pset(f, a, gh, 'github', 'status', 'merged');
  pset(f, b, gh, 'github', 'status', 'merged');
  pset(f, a, KEY.eve, 'github', 'status', 'merged');
  assert.equal(readPr(ix, f.g, f.ids, a.id).repo, 'wisp');
  assert.equal(readPr(ix, f.g, f.ids, a.id).state.status, 'merged');
  assert.equal(readPr(ix, f.g, f.ids, b.id).state.status, 'open');
});
