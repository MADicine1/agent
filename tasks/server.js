'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT || 5231);
const BIND = process.env.HOST || '127.0.0.1';
const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, 'data');
const DB_FILE = path.join(DATA_DIR, 'tasks.json');
const PUBLIC_DIR = path.join(ROOT, 'public');

const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'tasks2026';
const MAX_BODY = 2 * 1024 * 1024;
const SESSION_TTL = 30 * 24 * 3600 * 1000;

fs.mkdirSync(DATA_DIR, { recursive: true });

const sessions = new Map();

function loadTasks() {
  try {
    const list = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    return list.map((t) => Object.assign({ kind: 'main' }, t));
  } catch {
    return [];
  }
}

let tasks = loadTasks();

function saveTasks() {
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(tasks, null, 2));
  fs.renameSync(tmp, DB_FILE);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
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
        reject(new Error('TOO_LARGE'));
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

function serveStatic(req, res, pathname) {
  const rel = pathname === '/' ? '/index.html' : pathname;
  const resolved = path.resolve(path.join(PUBLIC_DIR, rel));
  const base = path.resolve(PUBLIC_DIR);
  if (resolved !== base && !resolved.startsWith(base + path.sep)) {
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
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600'
    });
    res.end(buf);
  });
}

function normalizeTags(input) {
  if (Array.isArray(input)) {
    return input.map((t) => String(t).trim()).filter(Boolean).slice(0, 6);
  }
  return String(input || '')
    .split(/[,，\s]+/)
    .map((t) => t.replace(/^#/, '').trim())
    .filter(Boolean)
    .slice(0, 6);
}

function cleanTask(body, existing) {
  const base = existing || {
    id: crypto.randomBytes(8).toString('hex'),
    createdAt: Date.now(),
    done: false,
    doneAt: null,
    kind: 'main',
    subtasks: []
  };
  const t = Object.assign({}, base);

  if (body.kind !== undefined) {
    t.kind = body.kind === 'side' ? 'side' : 'main';
  }

  if (body.title !== undefined) t.title = String(body.title).slice(0, 200);
  if (body.note !== undefined) t.note = String(body.note).slice(0, 4000);
  if (body.priority !== undefined) {
    t.priority = ['high', 'med', 'low'].includes(body.priority) ? body.priority : 'med';
  }
  if (body.tags !== undefined) t.tags = normalizeTags(body.tags);
  if (body.due !== undefined) {
    const d = String(body.due || '').trim();
    t.due = /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null;
  }
  if (body.subtasks !== undefined && Array.isArray(body.subtasks)) {
    t.subtasks = body.subtasks.slice(0, 30).map((s) => ({
      id: s.id || crypto.randomBytes(4).toString('hex'),
      text: String(s.text || '').slice(0, 200),
      done: !!s.done
    }));
  }
  if (body.done !== undefined) {
    const next = !!body.done;
    if (next !== t.done) t.doneAt = next ? Date.now() : null;
    t.done = next;
  }
  t.updatedAt = Date.now();
  return t;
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
      const pwd = Buffer.from(String(body.password || ''));
      const real = Buffer.from(ADMIN_PASSWORD);
      const ok = pwd.length === real.length && crypto.timingSafeEqual(pwd, real);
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

    if (pathname === '/api/tasks' && req.method === 'GET') {
      if (!isAuthed(req)) return sendJson(res, 401, { error: '请先登录' });
      return sendJson(res, 200, { tasks });
    }

    if (pathname === '/api/tasks' && req.method === 'POST') {
      if (!isAuthed(req)) return sendJson(res, 401, { error: '请先登录' });
      const body = await readBody(req);
      if (!String(body.title || '').trim()) return sendJson(res, 400, { error: '标题不能为空' });
      const task = cleanTask(body, null);
      task.title = String(body.title).trim().slice(0, 200);
      tasks.push(task);
      saveTasks();
      return sendJson(res, 200, { task });
    }

    if (pathname.startsWith('/api/tasks/') && (req.method === 'PATCH' || req.method === 'DELETE')) {
      if (!isAuthed(req)) return sendJson(res, 401, { error: '请先登录' });
      const id = pathname.split('/').pop();
      const idx = tasks.findIndex((t) => t.id === id);
      if (idx === -1) return sendJson(res, 404, { error: '任务不存在' });

      if (req.method === 'DELETE') {
        tasks.splice(idx, 1);
        saveTasks();
        return sendJson(res, 200, { ok: true });
      }

      const body = await readBody(req);
      const updated = cleanTask(body, tasks[idx]);
      if (!updated.title || !String(updated.title).trim()) {
        updated.title = tasks[idx].title;
      }
      tasks[idx] = updated;
      saveTasks();
      return sendJson(res, 200, { task: updated });
    }

    return sendJson(res, 404, { error: 'Not found' });
  } catch (e) {
    if (e.message === 'TOO_LARGE') return sendJson(res, 413, { error: '内容太大' });
    if (e.message === 'BAD_JSON') return sendJson(res, 400, { error: '请求格式错误' });
    console.error(e);
    return sendJson(res, 500, { error: '服务器错误' });
  }
});

setInterval(() => {
  const now = Date.now();
  for (const [k, exp] of sessions) if (now > exp) sessions.delete(k);
}, 3600 * 1000).unref();

server.listen(PORT, BIND, () => {
  console.log('tasks running on http://' + BIND + ':' + PORT);
  console.log('data: ' + DB_FILE);
});
