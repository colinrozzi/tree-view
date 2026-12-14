// tickets.js: the ticket reader (TREE.md 5.2, layer 2): a ticket machine's counted state, as the
// desktop's (experiment chat.js ticketMachines) counts it, with one change: "who" is the name
// ids.js verified against id/ (5.3), never the from header. Pure; an index grown with the field.
//
// A ticket is the events of sm/ticket/<id>, in admission order:
// - its genesis: sm.new with headers kind ticket and nonce (32+ hex), and <id> =
//   sha256("sm1\nticket\n<author>\n<nonce>\n"), so nobody can make an event the genesis of someone
//   else's id. A retried genesis (same author and nonce) joins the chain.
// - its number n counts only when the genesis is from staff, and only the first ticket to claim n;
// - ticket.set steps with a parent on the ticket's chain, key status | agent | pr | note:
//   status one of T_STATUSES; agent set only by the owner or staff; any other key by the owner,
//   staff, the current agent, or github setting status done for the ticket's pr.
import { sha256 } from './sha256.js';
import { whoOf } from './ids.js';

export const TICKET_STAFF = ['tova', 'colin'];
export const T_STATUSES = ['open', 'assigned', 'working', 'review', 'done', 'dropped'];
const SCOPE = /^sm\/ticket\/([0-9a-f]{64})$/;

// an index of the ticket events, grown with the field: { n: events seen, by: { id -> [ev] } }
export function createTicketIndex() { return { n: 0, by: {}, numbers: null, numbersAt: -1 }; }
function grow(ix, g) {
  for (; ix.n < g.order.length; ix.n++) {
    const e = g.byId[g.order[ix.n]];
    const m = SCOPE.exec(e.scope);
    if (m) (ix.by[m[1]] || (ix.by[m[1]] = [])).push(e);
  }
}
const nameOf = (ids, e) => whoOf(ids, e).name || '';
// a genesis that is one: its id is sha256 of its author and nonce
function genesisOk(id, e) {
  return e.kind === 'sm.new' && e.h.kind === 'ticket' && /^[0-9a-f]{32,}$/.test(e.h.nonce || '') && /^[0-9a-f]{64}$/.test(e.author) &&
    sha256('sm1\nticket\n' + e.author + '\n' + e.h.nonce + '\n') === id;
}
// which ticket holds each number: the first counted genesis to claim it, in admission order
function numbers(ix, g, ids) {
  if (ix.numbersAt === ix.n) return ix.numbers;
  const firsts = [];
  for (const id in ix.by) { const gen = ix.by[id].find((e) => genesisOk(id, e)); if (gen) firsts.push([id, gen]); }
  firsts.sort((a, b) => a[1].at - b[1].at);
  const held = {};
  for (const [id, gen] of firsts) {
    const n = /^\d{1,6}$/.test(gen.h.n || '') ? String(+gen.h.n).padStart(4, '0') : '';
    if (n && TICKET_STAFF.includes(nameOf(ids, gen)) && !held[n]) held[n] = id;
  }
  ix.numbers = held; ix.numbersAt = ix.n;
  return held;
}

// ticket id -> null (no valid genesis held), or { id, n, claimedN, title, repo, owner, state:
// { status, agent, pr, note }, steps: [{ ev, counted, why }] } (steps: every ticket.set, in order)
export function readTicket(ix, g, ids, id) {
  grow(ix, g);
  const evs = ix.by[id] || [];
  const gen = evs.find((e) => genesisOk(id, e));
  if (!gen) return null;
  const held = numbers(ix, g, ids);
  const claimed = /^\d{1,6}$/.test(gen.h.n || '') ? String(+gen.h.n).padStart(4, '0') : '';
  const owner = nameOf(ids, gen);
  const t = {
    id, n: claimed && held[claimed] === id ? claimed : '', claimedN: claimed, title: gen.h.title || '', repo: gen.h.repo || '',
    owner, state: { status: 'open', agent: '', pr: '', note: '' }, steps: [],
  };
  const chain = new Set([gen.id]);
  for (const e of evs) {
    if (e.at < gen.at) continue;
    if (e.kind === 'sm.new') { if (e.author === gen.author && e.h.nonce === gen.h.nonce) chain.add(e.id); continue; }
    if (e.kind !== 'ticket.set') continue;
    const step = (counted, why) => t.steps.push({ ev: e, counted, why });
    if (!e.parents.some((p) => chain.has(p))) { step(false, "none of its parents is this ticket's"); continue; }
    const k = e.h.key || '', v = (e.h.value || e.text).trim(), who = nameOf(ids, e);
    const staff = !!who && (who === owner || TICKET_STAFF.includes(who));
    let why = '';
    if (!['status', 'agent', 'pr', 'note'].includes(k)) why = 'not a ticket key';
    else if (k === 'status' && !T_STATUSES.includes(v)) why = 'not a status';
    else if (k === 'agent') { if (!staff) why = 'only the owner, tova or colin assign it'; }
    else if (!staff && !(t.state.agent && who === t.state.agent) &&
             !(who === 'github' && k === 'status' && v === 'done' && t.state.pr && e.h.pr === t.state.pr)) {
      why = who ? 'from ' + who + ', not the owner, its agent, tova or colin' : 'from no verified name';
    }
    if (why) { step(false, why); continue; }
    chain.add(e.id);
    t.state[k] = v;
    step(true, '');
  }
  return t;
}
