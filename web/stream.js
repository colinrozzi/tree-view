// stream.js: a field viewer's stream, read (field-view's docs/STREAM.md, stream v1), and kept in
// the browser so a reload streams on from its cursor instead of reading the snapshot again
// (docs/TREE.md 6.4). The parsers are pure; connect() holds the one connection.

// SSE text (the snapshot, which is the stream's text) -> [[name, data]], in order. Comments and
// id: lines are skipped; data: lines are joined with LF.
export function parseSSE(text) {
  const out = [];
  for (const block of text.split('\n\n')) {
    let name = 'message';
    const data = [];
    let any = false;
    for (const line of block.split('\n')) {
      if (line.startsWith('event: ')) name = line.slice(7);
      else if (line.startsWith('data: ')) { data.push(line.slice(6)); any = true; }
      else if (line === 'data:') { data.push(''); any = true; }
    }
    if (any) out.push([name, data.join('\n')]);
  }
  return out;
}

// an ev's data -> [id, scope, kind, file], or null for one that isn't
export function splitEv(data) {
  const nl = data.indexOf('\n');
  const head = (nl < 0 ? data : data.slice(0, nl)).split(' ');
  if (head.length !== 3 || !/^[0-9a-f]{64}$/.test(head[0])) return null;
  return [head[0], head[1], head[2], nl < 0 ? '' : data.slice(nl + 1)];
}

// a hello's data -> true if it is a version this page reads (stream 1, any words after it)
export function helloOk(data) { const w = data.split(' '); return w[0] === 'stream' && w[1] === '1'; }

// ── the cache: IndexedDB, one database per field (its base) ──────────────
// batches/<n>: up to BATCH events, [id, scope, kind, file] each; meta/at: { cursor, n } (the batch
// being filled), written in the same transaction as the batch, so the two never disagree. Any
// failure (a private window, no space) turns the cache off: the page still works, from the snapshot.
const BATCH = 2000;
function idb(base) {
  return new Promise((ok, no) => {
    if (typeof indexedDB === 'undefined') return no(new Error('no IndexedDB'));
    const r = indexedDB.open('tree-view ' + base, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('batches'); r.result.createObjectStore('meta'); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
}
const done = (t) => new Promise((ok, no) => { t.oncomplete = ok; t.onerror = () => no(t.error); t.onabort = () => no(t.error); });
function makeCache(base) {
  let db = null, n = 0, cur = [];
  return {
    async load() {
      try {
        db = await idb(base);
        const t = db.transaction(['batches', 'meta'], 'readonly');
        const meta = t.objectStore('meta').get('at'), all = t.objectStore('batches').getAll();
        await done(t);
        if (!meta.result || !meta.result.cursor) return null;
        n = meta.result.n;
        const batches = all.result;
        cur = batches[n] || [];
        return { cursor: meta.result.cursor, events: batches.flat() };
      } catch (e) { db = null; return null; }
    },
    async add(events, cursor) {
      if (!db) return;
      try {
        const t = db.transaction(['batches', 'meta'], 'readwrite');
        const b = t.objectStore('batches');
        for (const e of events) {
          cur.push(e);
          if (cur.length >= BATCH) { b.put(cur, n); n++; cur = []; }
        }
        b.put(cur, n);
        t.objectStore('meta').put({ cursor, n }, 'at');
        await done(t);
      } catch (e) { db = null; }
    },
    async clear() {
      n = 0; cur = [];
      if (!db) { try { db = await idb(base); } catch (e) { return; } }
      try {
        const t = db.transaction(['batches', 'meta'], 'readwrite');
        t.objectStore('batches').clear(); t.objectStore('meta').clear();
        await done(t);
      } catch (e) { db = null; }
    },
  };
}

// read the field at base (e.g. /personal): what the cache holds, else the snapshot; then the
// stream from that cursor, for good.
//   on.events([[id, scope, kind, file]])  a batch, in order
//   on.status(text)                       loading, catching up, live, reconnecting, unavailable,
//                                         or unknown stream
//   on.reset()                            forget everything; the events start again
// -> { close() }
export function connect(base, on) {
  const cache = makeCache(base);
  let es = null, cursor = '-', closed = false, tries = 0, queue = [];
  const flush = () => {
    if (!queue.length) return;
    const q = queue; queue = [];
    on.events(q);
    return q;
  };
  const live = () => {
    if (closed) return;
    es = new EventSource(base + '/live?after=' + encodeURIComponent(cursor));
    es.addEventListener('hello', (e) => { if (!helloOk(e.data)) { on.status('unknown stream'); es.close(); closed = true; } });
    es.addEventListener('ev', (e) => { const x = splitEv(e.data); if (x) queue.push(x); });
    es.addEventListener('at', (e) => {
      tries = 0;
      const [c, more] = e.data.split(' ');
      const q = flush() || [];
      if (c && c !== '-') cursor = c;
      cache.add(q, cursor);
      on.status(more === '1' ? 'catching up' : 'live');
    });
    es.addEventListener('reset', () => { es.close(); restart(); });
    es.onerror = () => {
      if (closed) return;
      on.status('reconnecting');
      // an error status closes an EventSource for good (experiment environment.md): open another
      if (es.readyState === EventSource.CLOSED) {
        const wait = [1000, 2000, 4000][tries] || 5000;
        tries++;
        setTimeout(live, wait);
      }
    };
  };
  const snapshot = async () => {
    on.status('loading');
    let text;
    try {
      const r = await fetch(base + '/live/snapshot', { cache: 'no-store', redirect: 'error' });
      if (!r.ok || !(r.headers.get('content-type') || '').startsWith('text/plain')) throw new Error(r.status);
      text = await r.text();
    } catch (e) { on.status('unavailable'); setTimeout(snapshot, 5000); return; }
    const evs = [];
    for (const [name, data] of parseSSE(text)) {
      if (name === 'hello' && !helloOk(data)) { on.status('unknown stream'); return; }
      if (name === 'ev') { const x = splitEv(data); if (x) evs.push(x); }
      else if (name === 'at') { const c = data.split(' ')[0]; if (c && c !== '-') cursor = c; }
    }
    on.events(evs);
    await cache.add(evs, cursor);
    on.status('catching up');
    live();
  };
  // a reset: the cursor isn't on this node's chain any more (STREAM.md 2.4)
  const restart = async () => {
    cursor = '-'; queue = [];
    await cache.clear();
    on.reset();
    snapshot();
  };
  (async () => {
    const c = await cache.load();
    if (c) { cursor = c.cursor; on.events(c.events); on.status('catching up'); live(); }
    else snapshot();
  })();
  return { close() { closed = true; if (es) es.close(); } };
}
