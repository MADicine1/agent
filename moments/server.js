'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT || 5230);
const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const DB_FILE = path.join(DATA_DIR, 'notes.json');
const PUBLIC_DIR = path.join(ROOT, 'public');

const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'moments2026';
const MAX_BODY = 15 * 1024 * 1024;
const SESSION_TTL = 30 * 24 * 3600 * 1000;

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const sessions = new Map();

function loadNotes() {
  try {
    return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch {
    return [];
  }
}

let notes = loadNotes();

function saveNotes() {
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(notes, null, 2));
  fs.renameSync(tmp, DB_FILE);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

function sendJson(res, code, data) {
  const body = JSON.stringify(data);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('BAD_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function getToken(req) {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) return auth.slice(7);
  return null;
}

function isAuthed(req) {
  const token = getToken(req);
  if (!token) return false;
  const exp = sessions.get(token);
  if (!exp) return false;
  if (Date.now() > exp) {
    sessions.delete(token);
    return false;
  }
  return true;
}

function extractTags(text) {
  const found = new Set();
  const re = /(?:^|\s)#([^\s#.,，。!?！？、]{1,24})/g;
  let m;
  while ((m = re.exec(text)) !== null) found.add(m[1]);
  return [...found];
}

function serveStatic(req, res, pathname) {
  let rel = pathname === '/' ? '/index.html' : pathname;
  let filePath = path.join(PUBLIC_DIR, rel);

  if (rel.startsWith('/uploads/')) {
    filePath = path.join(DATA_DIR, rel);
  }

  const resolved = path.resolve(filePath);
  const allowed = [path.resolve(PUBLIC_DIR), path.resolve(UPLOAD_DIR)];
  if (!allowed.some((base) => resolved === base || resolved.startsWith(base + path.sep))) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(resolved, (err, buf) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    const ext = path.extname(resolved).toLowerCase();
    const isUpload = resolved.startsWith(path.resolve(UPLOAD_DIR));
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': isUpload ? 'public, max-age=31536000, immutable' : 'no-cache'
    });
    res.end(buf);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
  const pathname = decodeURIComponent(url.pathname);

  if (!pathname.startsWith('/api/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405);
      res.end('Method not allowed');
      return;
    }
    return serveStatic(req, res, pathname);
  }

  try {
    if (pathname === '/api/login' && req.method === 'POST') {
      const body = await readBody(req);
      const pwd = String(body.password || '');
      const a = Buffer.from(pwd);
      const b = Buffer.from(ADMIN_PASSWORD);
      const ok = a.length === b.length && crypto.timingSafeEqual(a, b);
      if (!ok) {
        await new Promise((r) => setTimeout(r, 400));
        return sendJson(res, 401, { error: '密码不对' });
      }
      const token = crypto.randomBytes(24).toString('hex');
      sessions.set(token, Date.now() + SESSION_TTL);
      return sendJson(res, 200, { token });
    }

    if (pathname === '/api/me' && req.method === 'GET') {
      return sendJson(res, 200, { authed: isAuthed(req) });
    }

    if (pathname === '/api/logout' && req.method === 'POST') {
      const token = getToken(req);
      if (token) sessions.delete(token);
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/notes' && req.method === 'GET') {
      const q = (url.searchParams.get('tag') || '').trim();
      let list = notes.slice().sort((x, y) => y.createdAt - x.createdAt);
      if (q) list = list.filter((n) => (n.tags || []).includes(q));
      return sendJson(res, 200, { notes: list });
    }

    if (pathname === '/api/notes' && req.method === 'POST') {
      if (!isAuthed(req)) return sendJson(res, 401, { error: '请先登录' });
      const body = await readBody(req);
      const text = String(body.text || '').trim();
      const images = Array.isArray(body.images) ? body.images.slice(0, 9) : [];
      if (!text && images.length === 0) {
        return sendJson(res, 400, { error: '内容不能为空' });
      }
      if (text.length > 20000) return sendJson(res, 400, { error: '内容太长了' });
      const note = {
        id: crypto.randomBytes(8).toString('hex'),
        text,
        images,
        tags: extractTags(text),
        createdAt: Date.now()
      };
      notes.push(note);
      saveNotes();
      return sendJson(res, 200, { note });
    }

    if (pathname.startsWith('/api/notes/') && req.method === 'DELETE') {
      if (!isAuthed(req)) return sendJson(res, 401, { error: '请先登录' });
      const id = pathname.split('/').pop();
      const idx = notes.findIndex((n) => n.id === id);
      if (idx === -1) return sendJson(res, 404, { error: '不存在' });
      const [removed] = notes.splice(idx, 1);
      saveNotes();
      for (const img of removed.images || []) {
        const p = path.join(DATA_DIR, img);
        fs.unlink(p, () => {});
      }
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/upload' && req.method === 'POST') {
      if (!isAuthed(req)) return sendJson(res, 401, { error: '请先登录' });
      const body = await readBody(req);
      const dataUrl = String(body.data || '');
      const m = /^data:image\/(jpeg|png|webp);base64,(.+)$/.exec(dataUrl);
      if (!m) return sendJson(res, 400, { error: '图片格式不支持' });
      const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
      const buf = Buffer.from(m[2], 'base64');
      if (buf.length > 8 * 1024 * 1024) return sendJson(res, 400, { error: '图片太大' });
      const name = Date.now().toString(36) + '-' + crypto.randomBytes(4).toString('hex') + '.' + ext;
      fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
      return sendJson(res, 200, { url: '/uploads/' + name, bytes: buf.length });
    }

    return sendJson(res, 404, { error: 'Not found' });
  } catch (e) {
    if (e.message === 'PAYLOAD_TOO_LARGE') return sendJson(res, 413, { error: '内容太大' });
    if (e.message === 'BAD_JSON') return sendJson(res, 400, { error: '请求格式错误' });
    console.error(e);
    return sendJson(res, 500, { error: '服务器错误' });
  }
});

setInterval(() => {
  const now = Date.now();
  for (const [k, exp] of sessions) if (now > exp) sessions.delete(k);
}, 3600 * 1000).unref();

const BIND = process.env.HOST || '0.0.0.0';

server.listen(PORT, BIND, () => {
  console.log('moments running on http://' + BIND + ':' + PORT);
  console.log('data dir: ' + DATA_DIR);
  console.log('admin password: ' + (process.env.ADMIN_PASSWORD ? '(from env)' : ADMIN_PASSWORD + '  <-- 请修改'));
});
