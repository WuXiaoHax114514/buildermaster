/**
 * BuilderMaster 后端 v1
 * 零依赖 Node 服务（>=16），数据存 db.json
 * 客户端只会 https.get，所以所有接口都支持 GET 查询参数
 *
 * 启动： ADMIN_KEY=你的密钥 node server.js
 * 端口： PORT 环境变量，默认 8080
 *
 * 接口
 *  GET /api/health
 *  GET /api/register?name=&pass=            注册（失败返回 reason）
 *  GET /api/login?name=&pass=               登录（返回 level/title/banned/frozen/created）
 *  GET /api/ping?name=&pass=                心跳，更新 lastSeen（登录时也会自动更新）
 *  GET /api/users                           公开账号表（只含 level/title，不含密码）
 *  GET /api/admin/list?key=
 *  GET /api/admin/add?key=&name=&pass=
 *  GET /api/admin/del?key=&name=
 *  GET /api/admin/ban?key=&name=&on=1|0&reason=
 *  GET /api/admin/freeze?key=&name=&on=1|0
 *  GET /api/admin/title?key=&name=&title=
 *  GET /api/admin/cleanup?key=              按规则冻结/删除
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 8080;
const ADMIN_KEY = process.env.ADMIN_KEY || 'bm-admin-' + Math.random().toString(36).slice(2, 10);
const DB_FILE = process.env.DB_FILE || path.join(__dirname, 'db.json');

let db = { users: {} };
try { db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); if (!db.users) db.users = {}; } catch (e) {}

let saveTimer = null;
function save() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    const tmp = DB_FILE + '.tmp';
    try { fs.writeFileSync(tmp, JSON.stringify(db, null, 2)); fs.renameSync(tmp, DB_FILE); } catch (e) { console.error('save fail', e.message); }
    try { ghPush(); } catch (e2) {}
  }, 50);
}

const DAY = 86400000;
function levelOf(u) { return Math.max(1, Math.floor((Date.now() - (u.created || Date.now())) / DAY) + 1); }

/* 自动清理：7 天没登录冻结，10 天没登录删除；有称号的跳过 */
function cleanup() {
  let frozen = 0, removed = 0;
  const now = Date.now();
  for (const name of Object.keys(db.users)) {
    const u = db.users[name];
    if (u.title) continue;
    const last = u.lastSeen || u.created || 0;
    if (!last) continue;
    const days = (now - last) / DAY;
    if (days >= 10) { delete db.users[name]; removed++; }
    else if (days >= 7 && !u.frozen) { u.frozen = true; frozen++; }
  }
  if (frozen || removed) save();
  return { frozen, removed };
}
setInterval(cleanup, 30 * 60 * 1000);

function hash(s) { return crypto.createHash('sha256').update('bm:' + String(s)).digest('hex').slice(0, 32); }
function rec(name) { return db.users[name]; }
function validName(n) { return /^[\w\u4e00-\u9fa5]{2,16}$/.test(String(n || '')); }

function publicTable() {
  const out = {};
  for (const n of Object.keys(db.users)) {
    const u = db.users[n];
    out[n] = { level: levelOf(u), title: u.title || '', created: u.created || 0 };
  }
  return out;
}

/* ---------- 可选：数据自动存回 GitHub ----------
   免费主机（Render / ClawCloud / Koyeb / Zeabur）重启会清空磁盘，
   设了 GH_TOKEN + GH_REPO 就会把 db.json 提交回仓库，下次启动自动拉回来。 */
const GH_TOKEN = process.env.GH_TOKEN || '';
const GH_REPO = process.env.GH_REPO || '';       // 形如 WuXiaoHax114514/buildermaster
const GH_PATH = process.env.GH_PATH || 'server/db.json';
const GH_BRANCH = process.env.GH_BRANCH || 'main';
let ghSha = '';

function ghRequest(method, body, cb) {
  const https = require('https');
  const opts = {
    hostname: 'api.github.com',
    path: '/repos/' + GH_REPO + '/contents/' + GH_PATH + (method === 'GET' ? '?ref=' + GH_BRANCH : ''),
    method: method,
    headers: {
      'Authorization': 'Bearer ' + GH_TOKEN,
      'Accept': 'application/vnd.github+json',
      'User-Agent': 'BuilderMaster-backend'
    }
  };
  const req = https.request(opts, res => {
    let d = '';
    res.on('data', c => d += c);
    res.on('end', () => { try { cb(null, JSON.parse(d)); } catch (e) { cb(e); } });
  });
  req.on('error', e => cb(e));
  if (body) req.write(JSON.stringify(body));
  req.end();
}

function ghPull() {
  if (!GH_TOKEN || !GH_REPO) return;
  ghRequest('GET', null, (err, j) => {
    if (err || !j || !j.content) { console.log('gh pull: 没有远端存档，从空表开始'); return; }
    try {
      const txt = Buffer.from(j.content, 'base64').toString('utf8');
      const data = JSON.parse(txt);
      if (data && data.users && Object.keys(data.users).length) {
        db = data;
        ghSha = j.sha || '';
        console.log('gh pull: 已恢复 ' + Object.keys(db.users).length + ' 个账号');
      }
      ghSha = j.sha || ghSha;
    } catch (e) { console.log('gh pull fail', e.message); }
  });
}

let ghTimer = null;
function ghPush() {
  if (!GH_TOKEN || !GH_REPO) return;
  if (ghTimer) return;
  ghTimer = setTimeout(() => {
    ghTimer = null;
    const content = Buffer.from(JSON.stringify(db, null, 2)).toString('base64');
    ghRequest('PUT', { message: 'db: auto save ' + new Date().toISOString(), content, sha: ghSha || undefined, branch: GH_BRANCH }, (err, j) => {
      if (err) { console.log('gh push fail', err.message); return; }
      if (j && j.content && j.content.sha) { ghSha = j.content.sha; console.log('gh push ok'); }
      else if (j && j.message) { console.log('gh push', j.message); }
    });
  }, 4000);
}

function send(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': '*',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function handle(url, res) {
  const p = url.pathname.replace(/\/+$/, '') || '/';
  const q = url.searchParams;
  const name = (q.get('name') || '').trim();
  const pass = q.get('pass') || '';
  const key = q.get('key') || '';

  if (p === '/' || p === '/api/health') return send(res, 200, { ok: true, service: 'BuilderMaster backend', users: Object.keys(db.users).length });

  if (p === '/api/users') return send(res, 200, { ok: true, users: publicTable() });

  if (p === '/api/register') {
    if (!validName(name)) return send(res, 400, { ok: false, reason: '用户名 2-16 位，只能是字母/数字/下划线/中文' });
    if (String(pass).length < 4) return send(res, 400, { ok: false, reason: '密码至少 4 位' });
    const old = rec(name);
    if (old) {
      if (old.pass !== hash(pass)) return send(res, 409, { ok: false, reason: '这个名字已经有人注册了' });
      old.lastSeen = Date.now();
      save();
      return send(res, 200, { ok: true, existed: true, level: levelOf(old), title: old.title || '', created: old.created, banned: !!old.banned, frozen: !!old.frozen });
    }
    db.users[name] = { pass: hash(pass), created: Date.now(), lastSeen: Date.now(), title: '', banned: false, frozen: false };
    save();
    return send(res, 200, { ok: true, created: db.users[name].created, level: 1, title: '' });
  }

  if (p === '/api/login') {
    const u = rec(name);
    if (!u) return send(res, 404, { ok: false, reason: '没有这个账号，先注册' });
    if (u.pass !== hash(pass)) return send(res, 403, { ok: false, reason: '密码不对' });
    if (u.banned) return send(res, 403, { ok: false, reason: '账号已被封禁：' + (u.reason || '违规'), banned: true });
    if (u.frozen && !u.title) return send(res, 403, { ok: false, reason: '账号已被冻结（太久没登录），联系管理员解冻', frozen: true });
    u.lastSeen = Date.now();
    save();
    return send(res, 200, { ok: true, name, level: levelOf(u), title: u.title || '', created: u.created, badges: u.badges || [] });
  }

  if (p === '/api/ping') {
    const u = rec(name);
    if (!u) return send(res, 404, { ok: false, reason: 'no user' });
    if (u.pass !== hash(pass)) return send(res, 403, { ok: false, reason: 'bad pass' });
    if (u.banned) return send(res, 403, { ok: false, reason: u.reason || 'banned', banned: true });
    u.lastSeen = Date.now();
    save();
    return send(res, 200, { ok: true, level: levelOf(u), title: u.title || '', online: Object.keys(db.users).filter(n => Date.now() - (db.users[n].lastSeen || 0) < 5 * 60000).length });
  }

  if (p.startsWith('/api/admin/')) {
    if (key !== ADMIN_KEY) return send(res, 401, { ok: false, reason: 'admin key 不对' });
    const op = p.slice('/api/admin/'.length);
    if (op === 'list') {
      const list = Object.keys(db.users).map(n => {
        const u = db.users[n];
        return { name: n, created: u.created || 0, lastSeen: u.lastSeen || 0, level: levelOf(u), title: u.title || '', banned: !!u.banned, frozen: !!u.frozen, reason: u.reason || '' };
      }).sort((a, b) => b.lastSeen - a.lastSeen);
      return send(res, 200, { ok: true, users: list });
    }
    if (op === 'add') {
      if (!validName(name)) return send(res, 400, { ok: false, reason: '名字不合法' });
      if (db.users[name]) return send(res, 409, { ok: false, reason: '已存在' });
      db.users[name] = { pass: pass ? hash(pass) : '', created: Date.now(), lastSeen: 0, title: '', banned: false, frozen: false };
      save();
      return send(res, 200, { ok: true });
    }
    if (op === 'del') { delete db.users[name]; save(); return send(res, 200, { ok: true }); }
    if (op === 'ban') {
      const u = rec(name); if (!u) return send(res, 404, { ok: false, reason: '没有这个用户' });
      u.banned = q.get('on') !== '0';
      u.reason = q.get('reason') || '';
      if (u.banned) u.frozen = false;
      save(); return send(res, 200, { ok: true, banned: u.banned });
    }
    if (op === 'freeze') {
      const u = rec(name); if (!u) return send(res, 404, { ok: false, reason: '没有这个用户' });
      u.frozen = q.get('on') !== '0';
      save(); return send(res, 200, { ok: true, frozen: u.frozen });
    }
    if (op === 'title') {
      const u = rec(name); if (!u) return send(res, 404, { ok: false, reason: '没有这个用户' });
      u.title = String(q.get('title') || '').slice(0, 16);
      if (u.title) { u.banned = false; u.frozen = false; }
      save(); return send(res, 200, { ok: true, title: u.title });
    }
    if (op === 'cleanup') { const r = cleanup(); return send(res, 200, { ok: true, ...r }); }
    return send(res, 404, { ok: false, reason: 'unknown admin op' });
  }

  send(res, 404, { ok: false, reason: 'not found' });
}

http.createServer((req, res) => {
  if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' }); return res.end(); }
  const host = req.headers.host || 'localhost';
  let url;
  try { url = new URL(req.url, 'http://' + host); } catch (e) { return send(res, 400, { ok: false }); }
  if (req.method === 'POST') {
    let body = '';
    req.on('data', c => { body += c; if (body.length > 1e6) req.destroy(); });
    req.on('end', () => {
      try {
        const o = JSON.parse(body || '{}');
        for (const k of Object.keys(o)) if (k !== 'key') url.searchParams.set(k, String(o[k]));
        if (o.key) url.searchParams.set('key', String(o.key));
      } catch (e) {}
      handle(url, res);
    });
    return;
  }
  handle(url, res);
}).listen(PORT, () => {
  console.log('BuilderMaster backend listening on :' + PORT);
  console.log('ADMIN_KEY = ' + ADMIN_KEY);
});

ghPull();
