// machines.js: machines drawn as one card (docs/TREE.md 5.2). Pure.
//
// A machine is the events of one scope sm/<kind>/<64 hex> (tickets, PRs, sessions), or of
// agents/<name> for agent.* kinds. Membership is by scope, which the node's rules guard. deploy/
// and run/ machines, whose membership is a header anyone can write (a request, a proposal), wait
// for their readers (TREE.md 5.2, step 5): until then their events are plain events.
import { mainParent } from './graph.js';

const SM = /^sm\/([a-z]+)\/([0-9a-f]{64})$/;
const AGENT = /^agents\/[a-z0-9][a-z0-9._-]{0,63}$/;

// an event's machine -> its key (the scope), or '' for a plain event
export function machineKey(ev) {
  if (!ev) return '';
  if (SM.test(ev.scope)) return ev.scope;
  if (AGENT.test(ev.scope) && ev.kind.startsWith('agent.')) return ev.scope;
  return '';
}

// a window's events (ids, any order) contracted into cards:
//   rep[id]      the card an event is drawn in: its machine's first event in the window (by the
//                stream's order), or itself for a plain event
//   members[r]   a card's events, oldest first, its nested machines' included
//   own[r]       its own machine's events only
//   inner[r]     the cards nested in it, oldest first
//   outer[r]     the card it is nested in, or ''
// A machine whose first event in the window has a cause that is a step of another machine in the
// window is nested in that machine's card: a ticket holds its PR, a PR its deploy (0223). Nesting
// stops at 50 levels and never makes a loop.
export function contract(g, ids) {
  const sorted = [...ids].filter((id) => g.byId[id]).sort((a, b) => g.byId[a].at - g.byId[b].at);
  const rep = {}, own = {}, first = {};
  for (const id of sorted) {
    const k = machineKey(g.byId[id]);
    if (!k) { rep[id] = id; own[id] = [id]; continue; }
    if (!first[k]) first[k] = id;
    rep[id] = first[k];
    (own[first[k]] || (own[first[k]] = [])).push(id);
  }
  const outer = {}, inner = {};
  for (const r of Object.values(first)) {
    const c = g.causeOf[r];
    const host = c && rep[c] && machineKey(g.byId[c]) ? rep[c] : '';
    if (!host || host === r) continue;
    // no loop, and no deeper than 50
    let x = host, depth = 0, loop = false;
    while (x && depth < 50) { if (x === r) { loop = true; break; } x = outer[x] || ''; depth++; }
    if (loop || depth >= 50) continue;
    outer[r] = host;
    (inner[host] || (inner[host] = [])).push(r);
  }
  for (const r in inner) inner[r].sort((a, b) => g.byId[a].at - g.byId[b].at);
  // every card's members, its nested ones' included
  const members = {};
  const gather = (r, out, seen) => {
    if (seen.has(r)) return out;
    seen.add(r);
    for (const id of own[r] || []) out.push(id);
    for (const i of inner[r] || []) gather(i, out, seen);
    return out;
  };
  for (const r in own) members[r] = gather(r, [], new Set()).sort((a, b) => g.byId[a].at - g.byId[b].at);
  // a nested card's events are drawn in its outermost card
  const top = (r) => { let x = r, n = 0; while (outer[x] && n < 50) { x = outer[x]; n++; } return x; };
  const drawn = {};
  for (const id of sorted) drawn[id] = top(rep[id]);
  return { rep, own, members, inner, outer, drawn };
}

// the edges between cards: each drawn card's main parent among cards (its first member's main
// parent that is drawn in another card), and its other parents among cards
//   mainOf(g, id) -> id or '' (graph.js's mainParent, or one that stops at the window)
export function cardEdges(g, c, mainOf = mainParent) {
  const parent = {}, others = {};
  const cards = Object.keys(c.members).filter((r) => !c.outer[r]);
  for (const r of cards) {
    let p = '';
    const o = new Set();
    for (const m of c.members[r]) {
      const q = mainOf(g, m);
      const cq = q && c.drawn[q];
      if (cq && cq !== r && !p) p = cq;
      for (const u of g.up[m] || []) { const cu = c.drawn[u.id]; if (cu && cu !== r) o.add(cu); }
    }
    o.delete(p);
    parent[r] = p;
    others[r] = [...o];
  }
  return { cards, parent, others };
}

// a generic card (5.2, layer 1): what each step claims and who claimed it, never a counted state
//   who(ev) -> ids.js's whoOf for that event
// -> { key, kind, short, title, steps: [{ id, kind, who, headers: [[k, v]] }] }
export function genericCard(g, key, ownIds, who) {
  const m = SM.exec(key);
  const kind = m ? m[1] : 'agent';
  const short = m ? m[2].slice(0, 8) : key.slice(7);
  const evs = ownIds.map((id) => g.byId[id]);
  const gen = evs.find((e) => e.kind === 'sm.new') || evs[0];
  return {
    key, kind, short,
    title: (gen && gen.h.title) || '',
    steps: evs.map((e) => ({
      id: e.id, kind: e.kind, who: who(e),
      headers: Object.entries(e.h).filter(([k]) => k !== 'from' && k !== 'cause' && k !== 'main'),
    })),
  };
}
