// graph.js: the field's edges and each event's main parent (docs/TREE.md section 2). Pure: a
// graph is a plain object grown one event at a time by addEvent, in the stream's order; nothing
// here touches the DOM or keeps state of its own (TREE.md 7.2).
import { isId } from './event.js';

// a machine's genesis: its cause, if it has one, is where it grew from (0184, 0344)
const GENESIS = /^(sm\.new|chat\.branch|deploy\.request|run\.propose)$/;
// the geneses whose cause is their main parent (TREE.md 2.2 rule 2)
const HANG_BY_CAUSE = /^(sm\.new|deploy\.request|run\.propose)$/;

// an empty graph:
//   byId[id]     the event (event.js), with at: its place in the stream's order
//   order        ids, in the stream's order
//   up[id]       [{ id, via }]: its edges to events held, via 'parent' or 'cause'
//   down[id]     [id]: the events held with an edge to it
//   causeOf[id]  its cause, once known; dupCause[id] when it named two (they count as none)
//   wait[q]      [[child, via]]: edges to q, an event not held yet (a late one, or one a scope
//                filter hides); linked when q arrives
//   genWait[q]   [child]: geneses whose one parent q isn't held yet, so whether q is their cause
//                (a parent in another scope) is judged when it arrives (0219)
export function createGraph() {
  return { byId: {}, order: [], up: {}, down: {}, causeOf: {}, dupCause: {}, wait: {}, genWait: {} };
}

function link(g, child, q, via) {
  const ups = g.up[child] || (g.up[child] = []);
  if (child === q || ups.some((p) => p.id === q)) return;
  ups.push({ id: q, via });
  (g.down[q] || (g.down[q] = [])).push(child);
}
function edge(g, child, q, via) {
  if (g.byId[q]) link(g, child, q, via);
  else (g.wait[q] || (g.wait[q] = [])).push([child, via]);
}

// add one event (event.js's parseEvent) -> true, or false for one already held (a reconnect
// repeats up to a page, STREAM.md 3)
export function addEvent(g, ev) {
  const id = ev.id;
  if (g.byId[id]) return false;
  ev.at = g.order.length;
  g.byId[id] = ev;
  g.order.push(id);

  // its cause: one `cause <id>` header (two count as none, so every reader agrees: lux), or for a
  // genesis with one parent in another scope, that parent
  const cs = (ev.all.cause || []).filter(isId);
  if (cs.length === 1) g.causeOf[id] = cs[0];
  else if (cs.length > 1) g.dupCause[id] = true;
  else if (GENESIS.test(ev.kind) && ev.parents.length === 1) {
    const p = ev.parents[0];
    if (g.byId[p]) { if (g.byId[p].scope !== ev.scope) g.causeOf[id] = p; }
    else (g.genWait[p] || (g.genWait[p] = [])).push(id);
  }
  // geneses that came before this, their one parent
  for (const k of g.genWait[id] || []) if (!g.causeOf[k] && g.byId[k].scope !== ev.scope) g.causeOf[k] = id;
  delete g.genWait[id];

  // its edges: each parent, as a cause if it is one; a cause that isn't a parent, too. Both wait
  // when their other end isn't held (TREE.md 2.1: the desktop dropped a late cause)
  const cause = g.causeOf[id];
  for (const p of ev.parents) if (isId(p)) edge(g, id, p, p === cause ? 'cause' : 'parent');
  if (cause && !ev.parents.includes(cause)) edge(g, id, cause, 'cause');
  // edges that waited for this one (a genesis judged just now links as a cause)
  for (const [k, via] of g.wait[id] || []) link(g, k, id, g.causeOf[k] === id ? 'cause' : via);
  delete g.wait[id];
  return true;
}

// the one parent an event hangs from (TREE.md 2.2), among the events held -> its id, or '':
// 1. a `main <id>` header naming one of its parents (0233);
// 2. for sm.new, deploy.request and run.propose, its cause (a sequence parent, 0344, is drawn
//    dashed instead);
// 3. its first parent edge; 4. its cause.
// A function of the event and the graph only, never of a window, so it hangs the same way from
// any anchor.
export function mainParent(g, id) {
  const ev = g.byId[id], ups = g.up[id] || [];
  if (!ev || !ups.length) return '';
  const m = ev.h.main;
  if (m && ups.some((p) => p.id === m)) return m;
  if (HANG_BY_CAUSE.test(ev.kind)) {
    const c = ups.find((p) => p.via === 'cause');
    if (c) return c.id;
  }
  const p = ups.find((u) => u.via === 'parent');
  if (p) return p.id;
  return ups[0].id;
}

// its other edges, the ones drawn dashed: every edge but the main parent's
export function otherParents(g, id) {
  const m = mainParent(g, id);
  return (g.up[id] || []).filter((p) => p.id !== m).map((p) => p.id);
}
