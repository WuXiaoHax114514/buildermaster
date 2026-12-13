/**
 * BuilderMaster 后端核心逻辑（纯函数，不碰文件系统）
 * 被 server.js（自建主机）和 api/index.js（Vercel / 腾讯云等无服务器）共用
 *
 * handle(db, path, q) -> { status, body, dirty }
 *   db: { users: { name: {...} } }，会被就地修改
 *   path: '/api/login' 这种
 *   q: URLSearchParams 或普通对象
 */
const crypto = require('crypto');

const DAY = 86400000;

function hash(s) {
  return crypto.createHash('sha256').update('bm:' + String(s)).digest('hex').slice(0, 32);
}
function validName(n) { return /^[\w\u4e00-\u9fa5]{2,16}$/.test(String(n || '')); }
function levelOf(u) { return Math.max(1, Math.floor((Date.now() - (u.created || Date.now())) / DAY) + 1); }
function publicTable(db) {
  const out = {};
  for (const n of Object.keys(db.users)) {
    const u = db.users[n];
    out[n] = { level: levelOf(u), title: u.title || '', created: u.created || 0 };
  }
  return out;
}
/* 7 天冻结 / 10 天删除，有称号的跳过 */
function cleanup(db) {
  let frozen = 0, removed = 0;
  for (const name of Object.keys(db.users)) {
    const u = db.users[name];
    if (u.title) continue;
    const last = u.lastSeen || u.created || 0;
    if (!last) continue;
    const days = (Date.now() - last) / DAY;
    if (days >= 10) { delete db.users[name]; removed++; }
    else if (days >= 7 && !u.frozen) { u.frozen = true; frozen++; }
  }
  return { frozen, removed };
}

function get(q, k) {
  if (!q) return '';
  if (typeof q.get === 'function') return q.get(k) || '';
  return q[k] === undefined || q[k] === null ? '' : String(q[k]);
}

module.exports = { hash, validName, levelOf, publicTable, cleanup, DAY };

module.exports.handle = function (db, path, q) {
  if (!db.users) db.users = {};
  const p = String(path || '/').replace(/\/+$/, '') || '/';
  const name = get(q, 'name').trim();
  const pass = get(q, 'pass');
  const key = get(q, 'key');
  const adminKey = process.env.ADMIN_KEY || '';
  const users = db.users;

  if (p === '/' || p === '/api/health') {
    return { status: 200, body: { ok: true, service: 'BuilderMaster backend', users: Object.keys(users).length, mode: 'serverless' } };
  }
  if (p === '/api/users') return { status: 200, body: { ok: true, users: publicTable(db) } };

  if (p === '/api/register') {
    if (!validName(name)) return { status: 400, body: { ok: false, reason: '用户名 2-16 位，只能是字母/数字/下划线/中文' } };
    if (String(pass).length < 4) return { status: 400, body: { ok: false, reason: '密码至少 4 位' } };
    const old = users[name];
    if (old) {
      if (old.pass && old.pass !== hash(pass)) return { status: 409, body: { ok: false, reason: '这个名字已经有人注册了' } };
      old.lastSeen = Date.now();
      if (!old.pass) old.pass = hash(pass);
      return { status: 200, body: { ok: true, existed: true, created: old.created, level: levelOf(old), title: old.title || '' }, dirty: true };
    }
    users[name] = { pass: hash(pass), created: Date.now(), lastSeen: Date.now(), title: '', banned: false, frozen: false };
    return { status: 200, body: { ok: true, created: users[name].created, level: 1, title: '' }, dirty: true };
  }

  if (p === '/api/login') {
    const u = users[name];
    if (!u) return { status: 404, body: { ok: false, reason: '没有这个账号，先注册' } };
    if (u.pass && u.pass !== hash(pass)) return { status: 403, body: { ok: false, reason: '密码不对' } };
    if (u.banned) return { status: 403, body: { ok: false, reason: '账号已被封禁：' + (u.reason || '违规'), banned: true } };
    if (u.frozen && !u.title) return { status: 403, body: { ok: false, reason: '账号已被冻结（太久没登录），找管理员解冻', frozen: true } };
    u.lastSeen = Date.now();
    if (!u.pass) u.pass = hash(pass);
    return { status: 200, body: { ok: true, name, level: levelOf(u), title: u.title || '', created: u.created }, dirty: true };
  }

  if (p === '/api/ping') {
    const u = users[name];
    if (!u) return { status: 404, body: { ok: false, reason: 'no user' } };
    if (u.pass && u.pass !== hash(pass)) return { status: 403, body: { ok: false, reason: 'bad pass' } };
    if (u.banned) return { status: 403, body: { ok: false, reason: u.reason || 'banned', banned: true } };
    u.lastSeen = Date.now();
    const online = Object.keys(users).filter(n => Date.now() - (users[n].lastSeen || 0) < 5 * 60000).length;
    return { status: 200, body: { ok: true, level: levelOf(u), title: u.title || '', online }, dirty: true };
  }

  if (p.indexOf('/api/admin/') === 0) {
    if (!adminKey || key !== adminKey) return { status: 401, body: { ok: false, reason: 'ADMIN_KEY 不对' } };
    const op = p.slice('/api/admin/'.length);
    if (op === 'list') {
      const list = Object.keys(users).map(n => {
        const u = users[n];
        return { name: n, created: u.created || 0, lastSeen: u.lastSeen || 0, level: levelOf(u), title: u.title || '', banned: !!u.banned, frozen: !!u.frozen, reason: u.reason || '' };
      }).sort((a, b) => b.lastSeen - a.lastSeen);
      return { status: 200, body: { ok: true, users: list } };
    }
    if (op === 'add') {
      if (!validName(name)) return { status: 400, body: { ok: false, reason: '名字不合法' } };
      if (users[name]) return { status: 409, body: { ok: false, reason: '已存在' } };
      users[name] = { pass: pass ? hash(pass) : '', created: Date.now(), lastSeen: 0, title: '', banned: false, frozen: false };
      return { status: 200, body: { ok: true }, dirty: true };
    }
    if (op === 'del') { delete users[name]; return { status: 200, body: { ok: true }, dirty: true }; }
    if (op === 'ban') {
      const u = users[name]; if (!u) return { status: 404, body: { ok: false, reason: '没有这个用户' } };
      u.banned = get(q, 'on') !== '0';
      u.reason = get(q, 'reason') || '';
      if (u.banned) u.frozen = false;
      return { status: 200, body: { ok: true, banned: u.banned }, dirty: true };
    }
    if (op === 'freeze') {
      const u = users[name]; if (!u) return { status: 404, body: { ok: false, reason: '没有这个用户' } };
      u.frozen = get(q, 'on') !== '0';
      return { status: 200, body: { ok: true, frozen: u.frozen }, dirty: true };
    }
    if (op === 'title') {
      const u = users[name]; if (!u) return { status: 404, body: { ok: false, reason: '没有这个用户' } };
      u.title = String(get(q, 'title') || '').slice(0, 16);
      if (u.title) { u.banned = false; u.frozen = false; }
      return { status: 200, body: { ok: true, title: u.title }, dirty: true };
    }
    if (op === 'cleanup') {
      const r = cleanup(db);
      return { status: 200, body: { ok: true, frozen: r.frozen, removed: r.removed }, dirty: !!(r.frozen || r.removed) };
    }
    return { status: 404, body: { ok: false, reason: 'unknown admin op' } };
  }

  return { status: 404, body: { ok: false, reason: 'not found' } };
};