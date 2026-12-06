'use strict';
/*
  12 V Akü Şarj Paneli: SQLite sunucusu
  Gereksinim: Node.js 22.13 veya üstü (yerleşik node:sqlite kullanılır, npm paketi gerekmez).
  Çalıştırma:  node server.js
  Ayarlar (isteğe bağlı ortam değişkenleri):
    PORT=3000  HOST=0.0.0.0  DB_PATH=./data/aku.db  ESP32_WS=ws://192.168.1.50/ws
*/
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'aku.db');
const ESP32_WS = process.env.ESP32_WS || '';
// Panel dosyası: PAGE_FILE verilmişse o, yoksa index.html, o da yoksa klasördeki ilk .html dosyası
function findPage() {
  if (process.env.PAGE_FILE) return path.resolve(__dirname, process.env.PAGE_FILE);
  const idx = path.join(__dirname, 'index.html');
  if (fs.existsSync(idx)) return idx;
  const f = fs.readdirSync(__dirname).filter(n => n.toLowerCase().endsWith('.html')).sort()[0];
  return f ? path.join(__dirname, f) : null;
}
const MAX_BODY = 1024 * 1024;

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new DatabaseSync(DB_PATH);
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    start INTEGER NOT NULL UNIQUE,   -- ms (epoch)
    end INTEGER, dur REAL, v0 REAL, v1 REAL, ah REAL, tmax REAL,
    result TEXT NOT NULL DEFAULT 'STOPPED'
  );
  CREATE TABLE IF NOT EXISTS alarms (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts INTEGER NOT NULL,             -- ms (epoch)
    level TEXT NOT NULL, code TEXT NOT NULL DEFAULT '', msg TEXT NOT NULL DEFAULT '',
    src TEXT NOT NULL DEFAULT 'esp32',
    UNIQUE (ts, code, msg)
  );
  CREATE INDEX IF NOT EXISTS idx_alarms_ts ON alarms (ts);
`);

const insSession = db.prepare(
  'INSERT OR IGNORE INTO sessions (start, end, dur, v0, v1, ah, tmax, result) VALUES (?,?,?,?,?,?,?,?)');
const insAlarm = db.prepare(
  'INSERT OR IGNORE INTO alarms (ts, level, code, msg, src) VALUES (?,?,?,?,?)');
const selSessions = db.prepare(
  'SELECT start, end, dur, v0, v1, ah, tmax, result FROM (SELECT * FROM sessions ORDER BY start DESC LIMIT ?) ORDER BY start ASC');
const selAlarms = db.prepare(
  'SELECT ts, level, code, msg, src FROM (SELECT * FROM alarms ORDER BY ts DESC LIMIT ?) ORDER BY ts ASC');

const numOrNull = x => (x === null || x === undefined || x === '' || !Number.isFinite(Number(x))) ? null : Number(x);
const txt = (x, n) => String(x == null ? '' : x).slice(0, n);

function saveSession(s) {
  const start = numOrNull(s && s.start);
  if (start === null || start < 1e12) return 0;
  const result = ['DONE', 'STOPPED', 'FAULT'].includes(s.result) ? s.result : 'STOPPED';
  return Number(insSession.run(start, numOrNull(s.end), numOrNull(s.dur), numOrNull(s.v0),
    numOrNull(s.v1), numOrNull(s.ah), numOrNull(s.tmax), result).changes);
}
function saveAlarm(a) {
  const ts = numOrNull(a && a.ts);
  if (ts === null || ts < 1e12) return 0;
  const level = ['crit', 'warn', 'info'].includes(a.level) ? a.level : 'info';
  return Number(insAlarm.run(ts, level, txt(a.code, 64), txt(a.msg, 500), txt(a.src || 'esp32', 16)).changes);
}

function history() {
  return { sessions: selSessions.all(200), alarms: selAlarms.all(300) };
}

function importAll(body) {
  let s = 0, a = 0;
  db.exec('BEGIN');
  try {
    for (const x of (Array.isArray(body.sessions) ? body.sessions : []).slice(0, 500)) s += saveSession(x);
    for (const x of (Array.isArray(body.alarms) ? body.alarms : []).slice(0, 1000)) a += saveAlarm(x);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return { sessions: s, alarms: a };
}

function json(res, code, obj) {
  const b = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(b);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > MAX_BODY) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

// ---------- Tüm kayıtlar: sayfa ve CSV ----------
const allSessions = db.prepare('SELECT start, end, dur, v0, v1, ah, tmax, result FROM sessions ORDER BY start DESC LIMIT ?');
const allAlarms = db.prepare('SELECT ts, level, code, msg, src FROM alarms ORDER BY ts DESC LIMIT ?');
const cntSessions = db.prepare('SELECT COUNT(*) AS n FROM sessions');
const cntAlarms = db.prepare('SELECT COUNT(*) AS n FROM alarms');
const RESULT_TR = { DONE: 'Tamamlandı', STOPPED: 'Kullanıcı durdurdu', FAULT: 'Hata ile durdu' };
const LEVEL_TR = { crit: 'Kritik', warn: 'Uyarı', info: 'Bilgi' };

const p2 = n => String(n).padStart(2, '0');
function fmtDate(ms) {
  if (ms === null || ms === undefined) return '';
  const d = new Date(ms);
  return p2(d.getDate()) + '.' + p2(d.getMonth() + 1) + '.' + d.getFullYear() + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes()) + ':' + p2(d.getSeconds());
}
const fmtNum = (x, n) => (x === null || x === undefined) ? '' : Number(x).toFixed(n).replace('.', ',');
const esc = x => String(x == null ? '' : x).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function csvCell(x) {
  let t = String(x == null ? '' : x);
  if (/^[=+\-@\t\r]/.test(t)) t = "'" + t;          // Excel formül enjeksiyonuna karşı
  return /[;"\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
}
function sessionRows() {
  return allSessions.all(-1).map(s => [fmtDate(s.start), fmtDate(s.end), s.dur === null ? '' : Math.round(s.dur),
    fmtNum(s.v0, 2), fmtNum(s.v1, 2), fmtNum(s.ah, 2), fmtNum(s.tmax, 1), RESULT_TR[s.result] || s.result]);
}
function alarmRows() {
  return allAlarms.all(-1).map(a => [fmtDate(a.ts), LEVEL_TR[a.level] || a.level, a.code, a.msg, a.src]);
}
const S_HEAD = ['Başlangıç', 'Bitiş', 'Süre (sn)', 'Başl. V', 'Bitiş V', 'Yüklenen Ah', 'Maks. °C', 'Sonuç'];
const A_HEAD = ['Zaman', 'Seviye', 'Kod', 'Mesaj', 'Kaynak'];
function sendCsv(res, name, head, rows) {
  const body = '\ufeff' + [head].concat(rows).map(r => r.map(csvCell).join(';')).join('\r\n') + '\r\n';
  res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="' + name + '"', 'Cache-Control': 'no-store' });
  res.end(body);
}
function table(head, rows) {
  if (!rows.length) return '<p class="empty">Henüz kayıt yok.</p>';
  return '<div class="wrap"><table><thead><tr>' + head.map(h => '<th>' + esc(h) + '</th>').join('') + '</tr></thead><tbody>' +
    rows.map(r => '<tr>' + r.map(c => '<td>' + esc(c) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>';
}
function recordsPage() {
  const LIMIT = 1000;
  const ns = cntSessions.get().n, na = cntAlarms.get().n;
  const sr = allSessions.all(LIMIT).map(s => [fmtDate(s.start), fmtDate(s.end), s.dur === null ? '' : Math.round(s.dur),
    fmtNum(s.v0, 2), fmtNum(s.v1, 2), fmtNum(s.ah, 2), fmtNum(s.tmax, 1), RESULT_TR[s.result] || s.result]);
  const ar = allAlarms.all(LIMIT).map(a => [fmtDate(a.ts), LEVEL_TR[a.level] || a.level, a.code, a.msg, a.src]);
  const note = n => n > LIMIT ? ' (en yeni ' + LIMIT + ' kayıt gösteriliyor, hepsi için CSV indirin)' : '';
  return '<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Tüm kayıtlar</title><style>' +
    ':root{color-scheme:light dark;--bg:#f5f6f7;--surface:#fff;--ink:#1c2024;--mute:#5d6670;--line:#d8dde2;--accent:#0b6bcb}' +
    '@media(prefers-color-scheme:dark){:root{--bg:#14171a;--surface:#1d2125;--ink:#e8ebee;--mute:#9aa4ae;--line:#323a42;--accent:#5aa9ff}}' +
    'body{margin:0;padding:16px;font:15px/1.45 system-ui,sans-serif;background:var(--bg);color:var(--ink)}' +
    'main{max-width:1100px;margin:0 auto}h1{font-size:22px;margin:0 0 4px}h2{font-size:17px;margin:28px 0 8px}' +
    'a{color:var(--accent)}.bar{display:flex;gap:14px;flex-wrap:wrap;margin:8px 0}.mute{color:var(--mute)}' +
    '.wrap{overflow-x:auto;background:var(--surface);border:1px solid var(--line);border-radius:6px}' +
    'table{border-collapse:collapse;width:100%;white-space:nowrap}th,td{padding:8px 12px;text-align:left;border-bottom:1px solid var(--line)}' +
    'th{font-weight:600;color:var(--mute)}tr:last-child td{border-bottom:0}.empty{color:var(--mute)}' +
    '</style></head><body><main><h1>Tüm kayıtlar</h1>' +
    '<div class="bar"><a href="/">← Panele dön</a><span class="mute">Veritabanı: ' + esc(DB_PATH) + '</span></div>' +
    '<h2>Şarj oturumları (' + ns + ')' + note(ns) + '</h2>' +
    '<div class="bar"><a href="/api/sessions.csv" download>Tümünü CSV indir</a></div>' + table(S_HEAD, sr) +
    '<h2>Alarmlar (' + na + ')' + note(na) + '</h2>' +
    '<div class="bar"><a href="/api/alarms.csv" download>Tümünü CSV indir</a></div>' + table(A_HEAD, ar) +
    '</main></body></html>';
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      // Panel dosyasına sunucu ayarlarını ekleyerek gönder
      const cfg = '<script>window.AKU_CFG=' + JSON.stringify({ wsUrl: ESP32_WS, proxyWs: Boolean(ESP32_WS), db: true }).replace(/</g, '\\u003c') + ';</script>';
      const page = findPage();
      if (!page || !fs.existsSync(page)) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('Panel dosyasi (.html) bulunamadi. server.js ile ayni klasore koyun.');
      }
      const html = fs.readFileSync(page, 'utf8').replace('</head>', cfg + '</head>');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(html);
    }
    if (req.method === 'GET' && url.pathname === '/kayitlar') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(recordsPage());
    }
    if (req.method === 'GET' && url.pathname === '/api/sessions.csv') return sendCsv(res, 'sarj-oturumlari.csv', S_HEAD, sessionRows());
    if (req.method === 'GET' && url.pathname === '/api/alarms.csv') return sendCsv(res, 'alarmlar.csv', A_HEAD, alarmRows());
    if (req.method === 'GET' && url.pathname === '/api/history') return json(res, 200, history());
    if (req.method === 'POST' && url.pathname === '/api/import') return json(res, 200, { ok: true, added: importAll(await readBody(req)) });
    json(res, 404, { error: 'not found' });
  } catch (e) {
    console.error(e);
    json(res, 400, { error: 'bad request' });
  }
});

// ---------- WebSocket köprüsü (/ws -> ESP32_WS) ----------
function wsSendFrame(socket, opcode, payload) {
  if (socket.destroyed || !socket.writable) return;
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), 'utf8');
  const len = data.length;
  let hdr;
  if (len < 126) {
    hdr = Buffer.allocUnsafe(2);
    hdr[0] = 0x80 | (opcode & 0x0f);
    hdr[1] = len;
  } else if (len < 65536) {
    hdr = Buffer.allocUnsafe(4);
    hdr[0] = 0x80 | (opcode & 0x0f);
    hdr[1] = 126;
    hdr.writeUInt16BE(len, 2);
  } else {
    hdr = Buffer.allocUnsafe(10);
    hdr[0] = 0x80 | (opcode & 0x0f);
    hdr[1] = 127;
    hdr.writeBigUInt64BE(BigInt(len), 2);
  }
  socket.write(Buffer.concat([hdr, data]));
}

function wsClose(socket, code = 1000, reason = '') {
  if (socket.destroyed || !socket.writable) return;
  const r = Buffer.from(String(reason).slice(0, 120), 'utf8');
  const b = Buffer.allocUnsafe(2 + r.length);
  b.writeUInt16BE(code, 0);
  r.copy(b, 2);
  wsSendFrame(socket, 0x8, b);
  socket.end();
}

function wsParseFrames(state, chunk, onFrame) {
  state.buf = state.buf.length ? Buffer.concat([state.buf, chunk]) : chunk;
  while (state.buf.length >= 2) {
    const b0 = state.buf[0], b1 = state.buf[1];
    const fin = (b0 & 0x80) !== 0;
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    let len = b1 & 0x7f;
    let off = 2;
    if (len === 126) {
      if (state.buf.length < off + 2) break;
      len = state.buf.readUInt16BE(off);
      off += 2;
    } else if (len === 127) {
      if (state.buf.length < off + 8) break;
      const big = state.buf.readBigUInt64BE(off);
      if (big > BigInt(MAX_BODY)) throw new Error('ws frame too large');
      len = Number(big);
      off += 8;
    }
    const maskOff = off;
    if (masked) off += 4;
    if (state.buf.length < off + len) break;
    let payload = Buffer.from(state.buf.subarray(off, off + len));
    if (masked) {
      const mask = state.buf.subarray(maskOff, maskOff + 4);
      for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
    }
    state.buf = state.buf.subarray(off + len);

    if (opcode >= 0x8) {
      onFrame(opcode, payload);
      continue;
    }
    if (opcode !== 0x0) {
      state.msgOp = opcode;
      state.frags = [payload];
      state.fragLen = payload.length;
    } else {
      state.frags.push(payload);
      state.fragLen += payload.length;
      if (state.fragLen > MAX_BODY) throw new Error('ws message too large');
    }
    if (fin) {
      const full = state.frags.length === 1 ? state.frags[0] : Buffer.concat(state.frags);
      const op = state.msgOp || 0x1;
      state.frags = [];
      state.fragLen = 0;
      onFrame(op, full);
    }
  }
}

server.on('upgrade', (req, socket) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname !== '/ws') {
    socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
    return socket.destroy();
  }
  const key = req.headers['sec-websocket-key'];
  if (!key || String(req.headers.upgrade || '').toLowerCase() !== 'websocket') {
    socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    return socket.destroy();
  }
  const accept = crypto.createHash('sha1').update(String(key).trim() + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\n' +
    'Connection: Upgrade\r\n' +
    'Sec-WebSocket-Accept: ' + accept + '\r\n\r\n'
  );

  const qTarget = url.searchParams.get('target');
  const isLoopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(socket.remoteAddress);
  const rawTarget = (qTarget && (!ESP32_WS || isLoopback)) ? qTarget.trim() : ESP32_WS;
  let targetUrl = '';
  try {
    if (rawTarget) {
      const u = new URL(rawTarget);
      if (u.protocol === 'ws:' || u.protocol === 'wss:') targetUrl = u.toString();
    }
  } catch (e) {}

  if (!targetUrl) {
    wsSendFrame(socket, 0x1, JSON.stringify({
      type: 'alarm', level: 'crit', code: 'PROXY_AYAR',
      msg: 'Sunucuda ESP32_WS adresi tanımlı değil. Örn: ESP32_WS=ws://192.168.4.1/ws'
    }));
    return wsClose(socket, 1008, 'ESP32_WS not configured');
  }

  let upstream = null;
  let closed = false;
  const pending = [];
  const state = { buf: Buffer.alloc(0), frags: [], fragLen: 0, msgOp: 0x1 };

  const cleanup = () => {
    if (closed) return;
    closed = true;
    if (upstream) {
      try { if (upstream.readyState === WebSocket.OPEN || upstream.readyState === WebSocket.CONNECTING) upstream.close(); } catch (e) {}
      upstream = null;
    }
    if (!socket.destroyed) socket.destroy();
  };

  try {
    upstream = new WebSocket(targetUrl);
  } catch (e) {
    wsClose(socket, 1011, 'Invalid ESP32_WS');
    return cleanup();
  }

  upstream.onopen = () => {
    while (pending.length && upstream && upstream.readyState === WebSocket.OPEN) {
      upstream.send(pending.shift());
    }
  };
  upstream.onmessage = async (ev) => {
    if (closed || socket.destroyed) return;
    if (typeof ev.data === 'string') {
      wsSendFrame(socket, 0x1, ev.data);
    } else if (ev.data instanceof ArrayBuffer) {
      wsSendFrame(socket, 0x2, Buffer.from(ev.data));
    } else if (ev.data && typeof ev.data.arrayBuffer === 'function') {
      wsSendFrame(socket, 0x2, Buffer.from(await ev.data.arrayBuffer()));
    }
  };
  upstream.onclose = (ev) => {
    if (closed) return;
    wsClose(socket, ev && ev.code >= 1000 && ev.code <= 4999 ? ev.code : 1000, (ev && ev.reason) || '');
    cleanup();
  };
  upstream.onerror = () => {
    if (closed) return;
    wsClose(socket, 1011, 'ESP32 baglanti hatasi');
    cleanup();
  };

  socket.on('data', (chunk) => {
    try {
      wsParseFrames(state, chunk, (op, payload) => {
        if (op === 0x8) {
          wsClose(socket, 1000, '');
          cleanup();
        } else if (op === 0x9) {
          wsSendFrame(socket, 0xA, payload);
        } else if (op === 0x1 || op === 0x2) {
          const msg = op === 0x1 ? payload.toString('utf8') : payload;
          if (upstream && upstream.readyState === WebSocket.OPEN) upstream.send(msg);
          else if (pending.length < 32) pending.push(msg);
        }
      });
    } catch (e) {
      wsClose(socket, 1002, 'Protocol error');
      cleanup();
    }
  });
  socket.on('close', cleanup);
  socket.on('error', cleanup);
});

server.listen(PORT, HOST, () => {
  console.log('Panel: http://localhost:' + PORT + '  (dosya: ' + (findPage() || 'BULUNAMADI') + ', veritabanı: ' + DB_PATH + ')');
});
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { server.close(); db.close(); process.exit(0); });
