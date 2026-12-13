/**
 * BuilderMaster 后端 · 自建主机版（Node >= 18，零依赖）
 * 业务逻辑在 lib/core.js，Vercel 版（api/bm.js）用的是同一份
 *
 * 启动
 *   ADMIN_KEY=你的密钥 PORT=8080 node server.js
 * 可选环境变量
 *   GH_TOKEN / GH_REPO / GH_PATH / GH_BRANCH —— 把 db.json 自动存回 GitHub，换机器不丢号
 *   DB_FILE —— 本地数据文件，默认 ./db.json
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const core = require('./lib/core.js');

const PORT = process.env.PORT || 8080;
const DB_FILE = process.env.DB_FILE || path.join(__dirname, 'db.json');
const GH_TOKEN = process.env.GH_TOKEN || '';
const GH_REPO = process.env.GH_REPO || '';
const GH_PATH = process.env.GH_PATH || 'server/db.json';
const GH_BRANCH = process.env.GH_BRANCH || 'main';
const ADMIN_KEY = process.env.ADMIN_KEY || ('bm-admin-' + Math.random().toString(36).slice(2, 10));

let db = { users: {} };
let ghSha = '';

/* ---------- 本地文件 ---------- */
function loadLocal() {
  try {
    const d = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    if (d && d.users) return d;
  } catch (e) {}
  return null;
}
let saveTimer = null;
function saveLocal() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      const tmp = DB_FILE + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
      fs.renameSync(tmp, DB_FILE);
    } catch (e) { console.error('save fail', e.message); }
    ghPush();
  }, 80);
}

/* ---------- GitHub 存档 ---------- */
const ghUrl = () => 'https://api.github.com/repos/' + GH_REPO + '/contents/' + GH_PATH;
const ghHeaders = () => ({
  'Authorization': 'Bearer ' + GH_TOKEN,
  'Accept': 'application/vnd.github+json',
  'User-Agent': 'BuilderMaster-backend',
  'Content-Type': 'application/json'
});
async function ghPull() {
  if (!GH_TOKEN || !GH_REPO) return;
  try {
    const r = await fetch(ghUrl() + '?ref=' + GH_BRANCH + '&t=' + Date.now(), { headers: ghHeaders() });
    if (!r.ok) { console.log('gh pull: 远端还没有存档'); return; }
    const j = await r.json();
    ghSha = j.sha || '';
    const data = JSON.parse(Buffer.from(j.content || '', 'base64').toString('utf8') || '{}');
    if (data && data.users && Object.keys(data.users).length) {
      db = data;
      console.log('gh pull: 已恢复 ' + Object.keys(db.users).length + ' 个账号');
    }
  } catch (e) { console.log('gh pull fail', e.message); }
}
let ghTimer = null;
function ghPush() {
  if (!GH_TOKEN || !GH_REPO) return;
  if (ghTimer) return;
  ghTimer = setTimeout(async () => {
    ghTimer = null;
    try {
      const body = {
        message: 'db: auto save ' + new Date().toISOString(),
        content: Buffer.from(JSON.stringify(db, null, 2)).toString('base64'),
        branch: GH_BRANCH
      };
      if (ghSha) body.sha = ghSha;
      const r = await fetch(ghUrl(), { method: 'PUT', headers: ghHeaders(), body: JSON.stringify(body) });
      const j = await r.json();
      if (j && j.content && j.content.sha) { ghSha = j.content.sha; console.log('gh push ok'); }
      else console.log('gh push', j && j.message);
    } catch (e) { console.log('gh push fail', e.message); }
  }, 1500);
}

/* ---------- HTTP ---------- */
process.env.ADMIN_KEY = ADMIN_KEY;

function send(res, status, obj) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': '*',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(obj));
}

const server = http.createServer((req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' });
    return res.end();
  }
  const host = req.headers.host || 'localhost';
  let url;
  try { url = new URL(req.url, 'http://' + host); } catch (e) { return send(res, 400, { ok: false }); }

  const run = () => {
    const out = core.handle(db, url.pathname, url.searchParams);
    if (out.dirty) saveLocal();
    send(res, out.status, out.body);
  };

  if (req.method === 'POST') {
    let body = '';
    req.on('data', c => { body += c; if (body.length > 1e6) req.destroy(); });
    req.on('end', () => {
      try {
        const o = JSON.parse(body || '{}');
        for (const k of Object.keys(o)) url.searchParams.set(k, String(o[k]));
      } catch (e) {}
      run();
    });
    return;
  }
  run();
});

/* ---------- 同步到 rentry 页面（国内能直连，客户端离线读它） ---------- */
const RENTRY_SLUG = process.env.RENTRY_SLUG || 'bm-users';
const RENTRY_CODE = process.env.RENTRY_CODE || '';
async function pushRentry() {
  if (!RENTRY_CODE) return;
  const snap = {};
  for (const n of Object.keys(db.users)) {
    const u = db.users[n];
    snap[n] = { level: core.levelOf(u), title: u.title || '', created: u.created || 0, banned: !!u.banned, frozen: !!u.frozen };
  }
  const ua = 'Mozilla/5.0 (BuilderMaster backend)';
  try {
    const r1 = await fetch('https://rentry.org/' + RENTRY_SLUG + '/edit', { headers: { 'User-Agent': ua } });
    const html = await r1.text();
    let cookie = '';
    try {
      const sc = r1.headers.getSetCookie ? r1.headers.getSetCookie() : [r1.headers.get('set-cookie') || ''];
      cookie = sc.map(c => String(c).split(';')[0]).filter(Boolean).join('; ');
    } catch (e) {}
    const m = /name="csrfmiddlewaretoken" value="([^"]+)"/.exec(html);
    if (!m) { console.log('rentry: 拿不到 csrf'); return; }
    const body = new URLSearchParams({
      csrfmiddlewaretoken: m[1],
      edit_code: RENTRY_CODE,
      text: JSON.stringify({ users: snap })
    });
    const r2 = await fetch('https://rentry.org/' + RENTRY_SLUG + '/edit', {
      method: 'POST',
      headers: { 'User-Agent': ua, 'Cookie': cookie, 'Referer': 'https://rentry.org/' + RENTRY_SLUG + '/edit', 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      redirect: 'manual'
    });
    console.log(r2.status < 400 ? 'rentry 账号表已更新（' + Object.keys(snap).length + ' 个）' : 'rentry 更新失败 ' + r2.status);
  } catch (e) { console.log('rentry fail', e.message); }
}

/* ---------- 退出时把账号表写回仓库 users.json（客户端离线就用这份） ---------- */
async function publishSnapshot() {
  if (!GH_TOKEN || !GH_REPO) return;
  const snap = {};
  for (const n of Object.keys(db.users)) {
    const u = db.users[n];
    snap[n] = { level: core.levelOf(u), title: u.title || '', created: u.created || 0, banned: !!u.banned, frozen: !!u.frozen };
  }
  const url = 'https://api.github.com/repos/' + GH_REPO + '/contents/users.json';
  try {
    let sha = '';
    const g = await fetch(url + '?ref=' + GH_BRANCH, { headers: ghHeaders() });
    if (g.ok) { const j = await g.json(); sha = j.sha || ''; }
    const body = {
      message: 'snapshot: ' + new Date().toISOString(),
      content: Buffer.from(JSON.stringify(snap, null, 2)).toString('base64'),
      branch: GH_BRANCH
    };
    if (sha) body.sha = sha;
    const r = await fetch(url, { method: 'PUT', headers: ghHeaders(), body: JSON.stringify(body) });
    console.log(r.ok ? '账号表快照已写回 users.json（' + Object.keys(snap).length + ' 个账号）' : '快照写回失败 ' + r.status);
  } catch (e) { console.log('snapshot fail', e.message); }
}

let closing = false;
async function shutdown(sig) {
  if (closing) return;
  closing = true;
  console.log('收到 ' + sig + '，保存数据并导出快照…');
  try { fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2)); } catch (e) {}
  await publishSnapshot();
  await pushRentry();
  process.exit(0);
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

server.listen(PORT, async () => {
  console.log('BuilderMaster backend listening on :' + PORT);
  console.log('ADMIN_KEY = ' + ADMIN_KEY);
  const local = loadLocal();
  if (local && Object.keys(local.users).length) {
    db = local;
    console.log('本地存档：' + Object.keys(db.users).length + ' 个账号');
  }
  await ghPull();
  setInterval(() => {
    const r = core.cleanup(db);
    if (r.frozen || r.removed) {
      console.log('自动清理：冻结 ' + r.frozen + '，删除 ' + r.removed);
      saveLocal();
    }
  }, 30 * 60 * 1000);
});