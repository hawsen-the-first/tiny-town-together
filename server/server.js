// Tiny Town Together: self-hosted sync server.
// Serves the game (./public) and keeps every player in a town in sync over WebSockets.
// Storage: one SQLite file (DATA_DIR/town.db). Each document is a row (town, col, id) -> JSON,
// matching the game's data model (tiles, players, gifts, claims, unlocks, meta).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT) || 8080;
const DATA_DIR = process.env.DATA_DIR || path.join(import.meta.dirname, 'data');
const PUBLIC_DIR = process.env.PUBLIC_DIR || path.join(import.meta.dirname, 'public');
const ACCESS_KEY = process.env.ACCESS_KEY || '';
const MAX_DOC = 64 * 1024;

fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'town.db'));
db.exec(`PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS docs (town TEXT NOT NULL, col TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY (town, col, id));
  CREATE TABLE IF NOT EXISTS users (namekey TEXT PRIMARY KEY, name TEXT NOT NULL, uid TEXT NOT NULL UNIQUE, created INTEGER NOT NULL, seen INTEGER NOT NULL);`);
const q = {
  all: db.prepare('SELECT col, id, data FROM docs WHERE town = ?'),
  get: db.prepare('SELECT data FROM docs WHERE town = ? AND col = ? AND id = ?'),
  put: db.prepare('INSERT INTO docs (town, col, id, data, updated) VALUES (?, ?, ?, ?, ?) ON CONFLICT (town, col, id) DO UPDATE SET data = excluded.data, updated = excluded.updated'),
  del: db.prepare('DELETE FROM docs WHERE town = ? AND col = ? AND id = ?'),
  count: db.prepare('SELECT COUNT(*) AS n FROM docs WHERE town = ?'),
  userByName: db.prepare('SELECT * FROM users WHERE namekey = ?'),
  userByUid: db.prepare('SELECT * FROM users WHERE uid = ?'),
  userAdd: db.prepare('INSERT INTO users (namekey, name, uid, created, seen) VALUES (?, ?, ?, ?, ?)'),
  userDropUid: db.prepare('DELETE FROM users WHERE uid = ?'),
  userSeen: db.prepare('UPDATE users SET seen = ?, name = ? WHERE namekey = ?'),
  orphanDocs: db.prepare("SELECT town, col, id FROM docs WHERE (col = 'players' AND id = ?) OR (col = 'votes' AND id LIKE ?)"),
  towns: db.prepare('SELECT town, COUNT(*) AS docs, MAX(updated) AS updated FROM docs GROUP BY town'),
};

const COLS = new Set(['tiles', 'players', 'gifts', 'claims', 'unlocks', 'votes', 'decisions', 'expeditions', 'meta']);
const TOPICS = new Set(['wave']);
const ID_RE = /^[A-Za-z0-9_.~:@+-]{1,64}$/;
const TOWN_RE = /^[a-z0-9-]{1,24}$/;
const MAX_DOCS_PER_TOWN = 5000;

// One player per name on this server, matched ignoring case and extra spaces.
const nameKey = n => String(n || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
const cleanName = n => String(n || '').normalize('NFKC').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f]/g, '').trim().replace(/\s+/g, ' ').slice(0, 20);
function login({ name, uid, takeover }) {
  const nm = cleanName(name), k = nameKey(nm), t = Date.now();
  if (!nm) return { ok: false, error: 'Please enter a name' };
  if (!ID_RE.test(String(uid || ''))) return { ok: false, error: 'Bad player id' };
  const row = q.userByName.get(k);
  if (!row) {               // a free name: this device's player now owns it (renaming moves it)
    q.userDropUid.run(uid); q.userAdd.run(k, nm, uid, t, t);
    return { ok: true, uid, name: nm, created: true };
  }
  if (row.uid === uid) { q.userSeen.run(t, nm, k); return { ok: true, uid, name: nm }; }
  if (!takeover) return { ok: false, taken: true, name: row.name };
  q.userSeen.run(t, row.name, k);
  // the identity this device leaves behind: if it never had a name, clear its council seat and votes
  if (uid !== row.uid && !q.userByUid.get(uid)) {
    for (const d of q.orphanDocs.all(uid, '%~' + uid)) { q.del.run(d.town, d.col, d.id); broadcast(d.town, { t: 'del', col: d.col, id: d.id }); }
  }
  return { ok: true, uid: row.uid, name: row.name, tookOver: true };
}
function readJson(req, max = 2048) {
  return new Promise((res, rej) => { let b = ''; req.on('data', c => { b += c; if (b.length > max) { rej(new Error('too big')); req.destroy(); } }); req.on('end', () => { try { res(JSON.parse(b || '{}')); } catch (e) { rej(e); } }); req.on('error', rej); });
}

const keyOk = k => {
  if (!ACCESS_KEY) return true;
  const a = Buffer.from(String(k || '')), b = Buffer.from(ACCESS_KEY);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

// ---------- static files ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.css': 'text/css' };
function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) { res.writeHead(403).end(); return; }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found'); return; }
    const ext = path.extname(file);
    const headers = { 'content-type': MIME[ext] || 'application/octet-stream', 'x-content-type-options': 'nosniff' };
    if (ext === '.html') {
      // Tell the game it is running against this server, so it syncs here instead of saving on the device.
      buf = Buffer.from(buf.toString().replace('window.TTT_PWA=true;', 'window.TTT_PWA=true;window.TTT_SERVER=true;'));
      headers['cache-control'] = 'no-cache';
    } else if (rel.endsWith('sw.js') || ext === '.webmanifest') headers['cache-control'] = 'no-cache';
    else headers['cache-control'] = 'public, max-age=86400';
    res.writeHead(200, headers).end(buf);
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/healthz') { res.writeHead(200, { 'content-type': 'text/plain' }).end('ok'); return; }
  if (url.pathname === '/api/login' && req.method === 'POST') {
    readJson(req).then(body => {
      if (!keyOk(body.key)) { res.writeHead(401, { 'content-type': 'application/json' }).end('{"ok":false}'); return; }
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(login(body)));
    }).catch(() => { res.writeHead(400).end(); });
    return;
  }
  if (url.pathname === '/api/hello') {
    const ok = keyOk(url.searchParams.get('key'));
    res.writeHead(ok ? 200 : 401, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify({ ok, keyRequired: !!ACCESS_KEY }));
    return;
  }
  if (url.pathname === '/api/export') {
    // Backup: GET /api/export?town=home&key=... returns every document in that town as JSON.
    const town = url.searchParams.get('town') || 'home';
    if (!keyOk(url.searchParams.get('key'))) { res.writeHead(401).end(); return; }
    if (!TOWN_RE.test(town)) { res.writeHead(400).end(); return; }
    const docs = q.all.all(town).map(r => ({ col: r.col, id: r.id, data: JSON.parse(r.data) }));
    res.writeHead(200, { 'content-type': 'application/json', 'content-disposition': `attachment; filename="tiny-town-${town}.json"`, 'cache-control': 'no-store' }).end(JSON.stringify({ town, exportedAt: new Date().toISOString(), docs }, null, 1));
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
  serveStatic(req, res, url.pathname);
});

// ---------- realtime sync ----------
const towns = new Map(); // town -> Set<conn>
const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_DOC + 1024 });

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, 'http://x');
  const town = url.searchParams.get('town') || '', uid = url.searchParams.get('uid') || '';
  if (url.pathname !== '/ws' || !TOWN_RE.test(town) || !ID_RE.test(uid) || !keyOk(url.searchParams.get('key'))) {
    socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n'); socket.destroy(); return;
  }
  wss.handleUpgrade(req, socket, head, ws => onConnection(ws, town, uid));
});

const peersOf = town => [...(towns.get(town) || [])].map(c => ({ peer: c.peer, by: c.uid, presence: c.presence }));
function broadcast(town, msg, except) {
  const s = JSON.stringify(msg);
  for (const c of towns.get(town) || []) if (c !== except && c.ws.readyState === 1) c.ws.send(s);
}

function onConnection(ws, town, uid) {
  const conn = { ws, town, uid, peer: crypto.randomUUID().slice(0, 12), presence: {}, alive: true, tokens: 40, last: Date.now() };
  if (!towns.has(town)) towns.set(town, new Set());
  towns.get(town).add(conn);
  ws.send(JSON.stringify({ t: 'snap', peer: conn.peer, docs: q.all.all(town).map(r => [r.col, r.id, JSON.parse(r.data)]) }));
  broadcast(town, { t: 'peers', peers: peersOf(town) });

  ws.on('pong', () => { conn.alive = true; });
  ws.on('message', raw => {
    // simple token bucket: ~20 messages/second sustained, bursts of 40
    const t = Date.now(); conn.tokens = Math.min(40, conn.tokens + (t - conn.last) / 50); conn.last = t;
    if (conn.tokens < 1) return; conn.tokens--;
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    const ack = (ok, code) => { if (m.rid) ws.send(JSON.stringify({ t: 'ack', rid: m.rid, ok, code })); };

    if (m.t === 'set' || m.t === 'upd' || m.t === 'del') {
      const { col, id } = m;
      if (!COLS.has(col) || !ID_RE.test(String(id))) return ack(false, 'invalid_argument');
      if (col === 'players' && id !== uid) return ack(false, 'invalid_argument'); // each player writes only their own ledger
      if (col === 'votes' && !String(id).endsWith('~' + uid)) return ack(false, 'invalid_argument'); // and casts only their own vote
      if (col === 'decisions' && m.t !== 'set') return ack(false, 'invalid_argument');
      if (m.t === 'del') { q.del.run(town, col, id); broadcast(town, { t: 'del', col, id }); return ack(true); }
      if (!m.data || typeof m.data !== 'object' || Array.isArray(m.data)) return ack(false, 'invalid_argument');
      let data = m.data;
      const existing = q.get.get(town, col, id);
      if (col === 'decisions' && existing) { // council decisions are permanent: the first one stands
        ws.send(JSON.stringify({ t: 'put', col, id, data: JSON.parse(existing.data) })); return ack(true);
      }
      if (m.t === 'upd') { if (!existing) return ack(false, 'invalid_argument'); data = { ...JSON.parse(existing.data), ...data }; }
      const json = JSON.stringify(data);
      if (json.length > MAX_DOC) return ack(false, 'invalid_argument');
      if (!existing && q.count.get(town).n >= MAX_DOCS_PER_TOWN) return ack(false, 'quota_exceeded');
      q.put.run(town, col, id, json, Date.now());
      broadcast(town, { t: 'put', col, id, data });
      return ack(true);
    }
    if (m.t === 'pres') {
      const json = JSON.stringify(m.data || {});
      if (json.length > 4096 || typeof m.data !== 'object') return;
      conn.presence = m.data;
      broadcast(town, { t: 'peers', peers: peersOf(town) });
      return;
    }
    if (m.t === 'emit' && TOPICS.has(m.topic)) {
      if (JSON.stringify(m.data || {}).length > 4096) return;
      broadcast(town, { t: 'ev', topic: m.topic, data: m.data || {}, by: uid, peer: conn.peer }, conn);
    }
  });
  ws.on('close', () => {
    const set = towns.get(town); set.delete(conn);
    if (!set.size) towns.delete(town); else broadcast(town, { t: 'peers', peers: peersOf(town) });
  });
}

const beat = setInterval(() => {
  for (const set of towns.values()) for (const c of set) {
    if (!c.alive) { c.ws.terminate(); continue; }
    c.alive = false; c.ws.ping();
  }
}, 25000);

server.listen(PORT, () => {
  const t = q.towns.all();
  console.log(`Tiny Town server on :${PORT} · data ${DATA_DIR} · ${t.length} town(s)${ACCESS_KEY ? ' · access key required' : ''}`);
});
const stop = () => { clearInterval(beat); wss.clients.forEach(c => c.close(1001)); server.close(() => { db.close(); process.exit(0); }); setTimeout(() => process.exit(0), 3000).unref(); };
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
