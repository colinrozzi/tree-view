// ids.js: who wrote an event (docs/TREE.md 5.3) and the refs (5.4). Pure: plain objects grown
// one event at a time, in the stream's order (admission order, never time: SPEC-id 2).
//
// The trust root comes from the host, never from the field: the registrar keys and the protected
// names' pinned keys, as tree-view serves them at <base>/tree/trust (parseTrust). From the id/
// events, SPEC-id section 1 in full (lux):
// - a name's first key counts only when a registrar signed it;
// - after that, an add or a retire counts only when a current key of that name, or a registrar,
//   signed it;
// - a retired key never comes back, and the last key can't be retired;
// - a pinned name's keys are exactly its pinned keys: its id/ events are ignored.
import { isId } from './event.js';

const NAME = /^[a-z0-9._-]{1,64}$/;

// <base>/tree/trust's text -> { registrars: Set(key), pinned: Map(name -> Set(key)), mergers: Set(key) }.
// A merger key (the phones that merge, today tova's and colin's) is the PR reader's (prs.js): only it
// merges a PR, as the desktop's PR_MERGERS. A line it doesn't know is skipped, so a later word can be
// added without breaking an older page.
export function parseTrust(text) {
  const registrars = new Set(), pinned = new Map(), mergers = new Set();
  for (const line of String(text).split('\n')) {
    const w = line.split(' ');
    if (w[0] === 'registrar' && w.length === 2 && isId(w[1])) registrars.add(w[1]);
    else if (w[0] === 'merger' && w.length === 2 && isId(w[1])) mergers.add(w[1]);
    else if (w[0] === 'pinned' && w.length === 3 && NAME.test(w[1]) && isId(w[2])) {
      if (!pinned.has(w[1])) pinned.set(w[1], new Set());
      pinned.get(w[1]).add(w[2]);
    }
  }
  return { registrars, pinned, mergers };
}

// an empty set of identities, from a trust root:
//   names[name]  { cur: Map(key -> label), retired: Map(key -> { time, at } of its retirement) }
//   owner        Map(key -> name): every current key's name, the pinned keys' too
//   refs         Map("<owner> <name>" -> ref): the refs that count (refEvent)
export function createIds(trust) {
  const owner = new Map();
  for (const [name, keys] of trust.pinned) for (const k of keys) owner.set(k, name);
  return { trust, names: {}, owner, refs: new Map() };
}

// whether key is name's for an event claiming time (ms), admitted at `at` (its place in the stream):
// a pinned name's pinned key; else a current key, or a retired one for an event both claiming a time
// before the retirement (the node's own rule, SPEC-id 3) and admitted before it. The second closes
// backdating with a retired key in the tree (lux): a time is a claim, the admission order isn't
export function isKeyOf(ids, name, key, time, at = Infinity) {
  const pin = ids.trust.pinned.get(name);
  if (pin) return pin.has(key);
  const n = ids.names[name];
  if (!n) return false;
  if (n.cur.has(key)) return true;
  const r = n.retired.get(key);
  return !!r && r.time > time && r.at > at;
}

// one id.key or id.retire in id/<name> -> true if it counted. Anything else is ignored.
export function idEvent(ids, ev) {
  if (!ev.scope.startsWith('id/')) return false;
  const name = ev.scope.slice(3);
  if (!NAME.test(name) || ev.h.from !== name || ids.trust.pinned.has(name)) return false;
  const key = ev.h.key;
  if (!isId(key)) return false;
  const n = ids.names[name] || { cur: new Map(), retired: new Map() };
  const byRegistrar = ids.trust.registrars.has(ev.author);
  const byOwn = n.cur.has(ev.author);
  if (ev.kind === 'id.key') {
    if (n.retired.has(key) || n.cur.has(key)) return false;
    // the first key only from a registrar; later ones from a registrar or a current key
    if (!(byRegistrar || (n.cur.size > 0 && byOwn))) return false;
    n.cur.set(key, ev.h.label || '');
    ids.names[name] = n;
    ids.owner.set(key, name);
    return true;
  }
  if (ev.kind === 'id.retire') {
    if (!n.cur.has(key) || n.cur.size === 1) return false;
    if (!(byRegistrar || byOwn)) return false;
    n.cur.delete(key);
    n.retired.set(key, { time: ev.time, at: ev.at === undefined ? Infinity : ev.at });
    ids.owner.delete(key);
    return true;
  }
  return false;
}

// who wrote ev -> { name } when its `from` is a name whose key signed it, else
// { claims: <from or ''>, signer: <the signing key's name, or ''> }
export function whoOf(ids, ev) {
  const from = ev.h.from || '';
  if (from && isKeyOf(ids, from, ev.author, ev.time, ev.at)) return { name: from };
  return { claims: from, signer: ids.owner.get(ev.author) || '' };
}

// one ref.set in ref/<owner> (headers name, target): the newest admitted one per (owner, name)
// counts, and a target of "-" deletes the ref. A ref owned by anyone but "shared" counts only
// when its owner's key signed it (5.4, the same check as whoOf). -> true if it counted
export function refEvent(ids, ev) {
  if (ev.kind !== 'ref.set' || !ev.scope.startsWith('ref/')) return false;
  const owner = ev.scope.slice(4), name = ev.h.name || '', target = ev.h.target || '';
  if (!NAME.test(owner) || !name || !target) return false;
  if (owner !== 'shared' && !isKeyOf(ids, owner, ev.author, ev.time, ev.at)) return false;
  const k = owner + ' ' + name;
  if (target === '-') ids.refs.delete(k);
  else ids.refs.set(k, { owner, name, target, linkable: isId(target), id: ev.id, mover: whoOf(ids, ev), at: ev.at });
  return true;
}

// the refs: shared first, then the newest set first
export function refList(ids) {
  return [...ids.refs.values()].sort((a, b) => (a.owner === 'shared' ? 0 : 1) - (b.owner === 'shared' ? 0 : 1) || b.at - a.at);
}
// a ref's label, from its verified owner and its name only (5.4)
export function refTitle(r) { return r.owner === 'shared' ? r.name : r.owner + "'s " + r.name; }
