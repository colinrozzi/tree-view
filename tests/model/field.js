// field.js: small fields built in a test. Ids and keys are made up (64 hex); nothing is signed,
// since the page trusts its viewer for bytes and checks only who (TREE.md 5.3).
import { parseEvent } from '../../web/event.js';
import { createGraph, addEvent } from '../../web/graph.js';
import { createIds, idEvent, refEvent } from '../../web/ids.js';

let n = 0;
export const hex = (c) => c.repeat(64).slice(0, 64);
export function freshId() { n++; return n.toString(16).padStart(64, '0'); }
export const KEY = { reg: hex('a'), colin: hex('c'), colin2: hex('d'), tova: hex('e'), eve: hex('f'), bob: hex('b'), bob2: hex('9') };

// an event: { id?, scope, kind, author?, time?, parents?, headers?: [[k, v]], text? } -> event.js's
export function ev(o) {
  const id = o.id || freshId();
  const head = (o.headers || []).map(([k, v]) => k + ' ' + v).join('\n');
  const body = head + (o.text !== undefined ? '\n\n' + o.text : '');
  const file = 'sig ' + '0'.repeat(128) + '\nfield 1\nauthor ' + (o.author || KEY.colin) + '\nscope ' + o.scope + '\nkind ' + o.kind +
    '\ntime ' + (o.time || 1000) + '\n' + (o.parents || []).map((p) => 'parent ' + p + '\n').join('') + 'body ' + body.length + '\n' + body;
  return parseEvent(id, o.scope, o.kind, file);
}

// a field: the graph and the identities, fed in order, as the page will
export function field(trust) {
  const g = createGraph(), ids = createIds(trust || { registrars: new Set([KEY.reg]), pinned: new Map() });
  const add = (o) => { const e = ev(o); addEvent(g, e); idEvent(ids, e); refEvent(ids, e); return e.id; };
  return { g, ids, add };
}
