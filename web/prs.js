// prs.js: the PR reader (TREE.md 5.2, layer 2): a PR machine's counted state, as the desktop's
// (experiment chat.js prMachines) counts it, with "who" the name ids.js verified against id/ (5.3),
// never the from header. Pure; an index grown with the field, as tickets.js.
//
// A PR is the events of sm/pr/<id>, in admission order:
// - its genesis: sm.new with headers kind pr and nonce (32+ hex), and <id> =
//   sha256("sm1\npr\n<author>\n<nonce>\n"). A retried genesis (same author and nonce) joins the chain.
// - its number n counts only from a numberer (PR_NUMBERERS, verified), the first admitted holding it;
// - pr.set steps with a parent on its chain, key status | merged | merge | auto-merge | note:
//   'merged' and 'status merged' only from a merger: a merger key (the host's trust root, never the
//   field) or, off experiment, where GitHub merges, the verified name github; once a merger has
//   merged it, only a merger changes its status; merge and auto-merge only from colin or tova; any
//   other step from its author, colin, tova or a merger.
import { sha256 } from './sha256.js';
import { whoOf } from './ids.js';

export const PR_NUMBERERS = ['tova', 'colin', 'prs'];
export const PR_STATUSES = ['open', 'draft', 'closed', 'merged'];
const SCOPE = /^sm\/pr\/([0-9a-f]{64})$/;
const NAME = /^[a-z0-9._-]{1,64}$/;
const COMMIT = /^[0-9a-f]{40}$/;

// an index of the PR events, grown with the field: { n: events seen, by: { id -> [ev] } }
export function createPrIndex() { return { n: 0, by: {}, numbers: null, numbersAt: -1 }; }
function grow(ix, g) {
  for (; ix.n < g.order.length; ix.n++) {
    const e = g.byId[g.order[ix.n]];
    const m = SCOPE.exec(e.scope);
    if (m) (ix.by[m[1]] || (ix.by[m[1]] = [])).push(e);
  }
}
const nameOf = (ids, e) => whoOf(ids, e).name || '';
function genesisOk(id, e) {
  return e.kind === 'sm.new' && e.h.kind === 'pr' && /^[0-9a-f]{32,}$/.test(e.h.nonce || '') && /^[0-9a-f]{64}$/.test(e.author) &&
    sha256('sm1\npr\n' + e.author + '\n' + e.h.nonce + '\n') === id;
}
const claimOf = (gen) => /^[1-9][0-9]{0,5}$/.test(gen.h.n || '') ? gen.h.n : '';
// which PR holds each number: the first counted genesis to claim it, in admission order
function numbers(ix, ids) {
  if (ix.numbersAt === ix.n) return ix.numbers;
  const firsts = [];
  for (const id in ix.by) { const gen = ix.by[id].find((e) => genesisOk(id, e)); if (gen) firsts.push([id, gen]); }
  firsts.sort((a, b) => a[1].at - b[1].at);
  const held = {};
  for (const [id, gen] of firsts) {
    const n = claimOf(gen);
    if (n && PR_NUMBERERS.includes(nameOf(ids, gen)) && !held[n]) held[n] = id;
  }
  ix.numbers = held; ix.numbersAt = ix.n;
  return held;
}

// PR id -> null (no valid genesis held), or { id, n, claimedN, title, repo, ref, base, ticket, owner,
// author, merged: the newest merge commit a merger set, state: { status, merged, merge, auto-merge,
// note }, steps: [{ ev, counted, why }] } (steps: every pr.set, in order)
export function readPr(ix, g, ids, id) {
  grow(ix, g);
  const evs = ix.by[id] || [];
  const gen = evs.find((e) => genesisOk(id, e));
  if (!gen) return null;
  const held = numbers(ix, ids);
  const claimed = claimOf(gen);
  const owner = nameOf(ids, gen);
  const mergers = ids.trust.mergers || new Set();
  const p = {
    id, n: claimed && held[claimed] === id ? claimed : '', claimedN: claimed, title: gen.h.title || '',
    repo: gen.h.repo || '', ref: gen.h.ref || '', base: gen.h.base || '', ticket: /^\d{4}$/.test(gen.h.ticket || '') ? gen.h.ticket : '',
    // the author it names counts only from a verified owner (a numberer opens PRs for others)
    owner, author: owner && NAME.test(gen.h.author || '') ? gen.h.author : owner, merged: '',
    state: { status: 'open', merged: '', merge: '', 'auto-merge': '', note: '' }, steps: [],
  };
  const chain = new Set([gen.id]);
  let mergerMerged = false;
  for (const e of evs) {
    if (e.at < gen.at) continue;
    if (e.kind === 'sm.new') { if (e.author === gen.author && e.h.nonce === gen.h.nonce) chain.add(e.id); continue; }
    if (e.kind !== 'pr.set') continue;
    const step = (counted, why) => p.steps.push({ ev: e, counted, why });
    if (!e.parents.some((q) => chain.has(q))) { step(false, "none of its parents is this PR's"); continue; }
    const k = e.h.key || '', v = (k === 'note' ? e.text : e.h.value || '').trim(), who = nameOf(ids, e);
    const merger = mergers.has(e.author) || (who === 'github' && p.repo !== 'experiment');
    const merging = k === 'merged' || (k === 'status' && v === 'merged');
    let why = '';
    if (!['status', 'merged', 'merge', 'auto-merge', 'note'].includes(k)) why = 'not a PR key';
    else if (k === 'status' && !PR_STATUSES.includes(v)) why = 'not a status';
    else if ((k === 'merged' || (k === 'merge' && v)) && !COMMIT.test(v)) why = 'not a commit';
    else if (k === 'auto-merge' && v && v !== 'yes') why = "not 'yes' or empty";
    else if (merging) { if (!merger) why = "'" + (k === 'merged' ? 'merged' : 'status merged') + "' counts only from a merger key"; }
    else if (k === 'status' && mergerMerged && !merger) why = 'a merger merged it: only a merger changes its status';
    else if (k === 'merge' || k === 'auto-merge') { if (who !== 'colin' && who !== 'tova') why = 'only colin or tova merge'; }
    else if (!merger && !(who && (who === p.author || who === 'tova' || who === 'colin'))) {
      why = who ? 'from ' + who + ', not its author, tova or colin' : 'from no verified name';
    }
    if (why) { step(false, why); continue; }
    chain.add(e.id);
    p.state[k] = v;
    if (merging) mergerMerged = true;
    if (k === 'merged') p.merged = v;
    if (mergerMerged) p.state.status = 'merged';
    step(true, '');
  }
  return p;
}
