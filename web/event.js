// event.js: one event, as the stream sends it (field-view's docs/STREAM.md 2.2), read into a plain
// object. Pure: no DOM, no state (docs/TREE.md 7.2).

const HEX64 = /^[0-9a-f]{64}$/;

// whether s is an event id: 64 lowercase hex. Every link the page builds is from one (TREE.md 5.5)
export function isId(s) { return typeof s === 'string' && HEX64.test(s); }

// a body's header lines, up to its first blank line, and the text after it. A header is
// "<key> <value>" (or a bare key, value ""); the first of a key wins, as the desktop reads them
// (experiment chat.js headers()). all[key] holds every value, for a reader that must count them.
export function headers(body) {
  const i = body.indexOf('\n\n');
  const head = i < 0 ? body : body.slice(0, i);
  const h = {}, all = {};
  for (const line of head.split('\n')) {
    if (!line) continue;
    const j = line.indexOf(' ');
    const k = j < 0 ? line : line.slice(0, j), v = j < 0 ? '' : line.slice(j + 1);
    if (!Object.hasOwn(h, k)) h[k] = v;
    (all[k] || (all[k] = [])).push(v);
  }
  return { h, all, text: i < 0 ? '' : body.slice(i + 2) };
}

// the node's file for an event ("sig <hex>\n" and its canonical text, SPEC-node 2.5) -> an event:
// { id, scope, kind, sig, author, time, parents, links, body, h, all, text }. The stream's
// id, scope and kind are kept as the stream said them. Nothing here checks the signature or the
// id: the node did, and the page trusts its viewer (TREE.md 5.3 is about who, not about bytes).
export function parseEvent(id, scope, kind, file) {
  let sig = '', text = file;
  if (file.startsWith('sig ')) {
    const nl = file.indexOf('\n');
    sig = nl < 0 ? file.slice(4) : file.slice(4, nl);
    text = nl < 0 ? '' : file.slice(nl + 1);
  }
  const b = text.indexOf('\nbody ');
  const meta = b < 0 ? text : text.slice(0, b);
  let body = '';
  if (b >= 0) {
    const nl = text.indexOf('\n', b + 1);
    body = nl < 0 ? '' : text.slice(nl + 1);
  }
  let author = '', time = 0;
  const parents = [], links = [];
  for (const line of meta.split('\n')) {
    if (line.startsWith('author ')) author = line.slice(7);
    else if (line.startsWith('time ')) time = Number(line.slice(5)) || 0;
    else if (line.startsWith('parent ')) { const p = line.slice(7); if (isId(p)) parents.push(p); }   // checked here, once (lux)
    else if (line.startsWith('link ')) links.push(line.slice(5));
  }
  const { h, all, text: rest } = headers(body);
  return { id, scope, kind, sig, author, time, parents, links, body, h, all, text: rest };
}
