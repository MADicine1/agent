/*
 * 任务墙 Service Worker
 * 作用：把页面和图标存进本地缓存，断网 / 弱网也能打开，并让浏览器认为它是可安装的 App。
 * 改动页面结构或样式后，把下面的 VERSION 加一（v1.0.1、v1.0.2…），用户下次打开就会自动拿到新版。
 */

const VERSION = 'v1.0.0';
const CACHE = 'tasks-wall-' + VERSION;
const OFFLINE_URL = './index.html';

// 首次安装时预缓存的文件（都是相对路径，放在子目录里部署也能用）
const PRECACHE = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-192.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(PRECACHE.map(async (url) => {
      try {
        const res = await fetch(new Request(url, { cache: 'reload' }));
        if (res && (res.ok || res.type === 'opaque')) await cache.put(url, res);
      } catch (e) {
        // 单个文件失败不影响整体安装
      }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => (k === CACHE ? null : caches.delete(k))));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch (e) {
    return;
  }
  // 只管自己站内的资源，外部请求一律不拦
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith(handleNavigate(req));
    return;
  }
  event.respondWith(handleAsset(req));
});

// 打开页面：先走网络，4 秒没响应或断网就用缓存
async function handleNavigate(req) {
  try {
    const fresh = await withTimeout(fetch(req), 4000);
    if (fresh && fresh.ok) {
      const cache = await caches.open(CACHE);
      cache.put(OFFLINE_URL, fresh.clone());
    }
    return fresh;
  } catch (e) {
    const cache = await caches.open(CACHE);
    const cached = (await cache.match(OFFLINE_URL)) || (await cache.match('./'));
    if (cached) return cached;
    return new Response(OFFLINE_HTML, {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8' }
    });
  }
}

// 静态资源：缓存优先，同时顺手更新缓存
async function handleAsset(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res && res.ok && res.type === 'basic') cache.put(req, res.clone());
    return res;
  } catch (e) {
    return new Response('', { status: 504, statusText: 'Offline' });
  }
}

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); }
    );
  });
}

const OFFLINE_HTML = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>任务墙</title>
<style>html,body{height:100%;margin:0;background:#fbfaf7;color:#23211e;
font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;
display:flex;align-items:center;justify-content:center;text-align:center;line-height:1.8}
p{margin:0;font-size:14px;color:#6d6862}b{display:block;font-size:17px;color:#23211e;margin-bottom:8px}</style>
</head><body><div><b>任务墙</b><p>现在没有网络，缓存也还没准备好。<br>连上网再打开一次就好。</p></div></body></html>`;
