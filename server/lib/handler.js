/**
 * BuilderMaster 后端 · Vercel 版（免费、不用绑卡）
 * 路由：所有请求都进这里，路径保持 /api/xxx 不变
 * 数据：存在仓库的 server/db.json 里（用 GitHub API 读写），所以无服务器也不会丢号
 *
 * 必须配的环境变量
 *   ADMIN_KEY   后台密钥（自己定）
 *   GH_TOKEN    GitHub token（repo 权限）
 *   GH_REPO     WuXiaoHax114514/buildermaster
 * 可选
 *   GH_PATH     默认 server/db.json
 *   GH_BRANCH   默认 main
 */
const core = require('./core.js');

const GH_TOKEN = process.env.GH_TOKEN || '';
const GH_REPO = process.env.GH_REPO || '';
const GH_PATH = process.env.GH_PATH || 'server/db.json';
const GH_BRANCH = process.env.GH_BRANCH || 'main';

const apiUrl = () => 'https://api.github.com/repos/' + GH_REPO + '/contents/' + GH_PATH;
const headers = () => ({
  'Authorization': 'Bearer ' + GH_TOKEN,
  'Accept': 'application/vnd.github+json',
  'User-Agent': 'BuilderMaster-backend',
  'Content-Type': 'application/json'
});

async function loadDb() {
  if (!GH_TOKEN || !GH_REPO) return { db: { users: {} }, sha: '' };
  try {
    const r = await fetch(apiUrl() + '?ref=' + GH_BRANCH + '&t=' + Date.now(), { headers: headers() });
    if (!r.ok) return { db: { users: {} }, sha: '' };
    const j = await r.json();
    const txt = Buffer.from(j.content || '', 'base64').toString('utf8');
    const db = JSON.parse(txt || '{}');
    if (!db.users) db.users = {};
    return { db, sha: j.sha || '' };
  } catch (e) {
    return { db: { users: {} }, sha: '' };
  }
}

async function saveDb(db, sha) {
  if (!GH_TOKEN || !GH_REPO) return false;
  try {
    const body = {
      message: 'db: ' + new Date().toISOString(),
      content: Buffer.from(JSON.stringify(db, null, 2)).toString('base64'),
      branch: GH_BRANCH
    };
    if (sha) body.sha = sha;
    const r = await fetch(apiUrl(), { method: 'PUT', headers: headers(), body: JSON.stringify(body) });
    return r.ok;
  } catch (e) {
    return false;
  }
}

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') { res.status(204).end(); return; }

  let url;
  try {
    url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
  } catch (e) {
    res.status(400).json({ ok: false, reason: 'bad url' });
    return;
  }

  /* POST 也接受 JSON，合并到查询参数里，方便后台页面用 */
  if (req.method === 'POST') {
    let body = '';
    await new Promise(resolve => {
      req.on('data', c => { body += c; if (body.length > 1e6) req.destroy(); });
      req.on('end', resolve);
      req.on('error', resolve);
    });
    try {
      const o = JSON.parse(body || '{}');
      for (const k of Object.keys(o)) url.searchParams.set(k, String(o[k]));
    } catch (e) {}
  }

  const { db, sha } = await loadDb();
  let out;
  try {
    out = core.handle(db, url.pathname, url.searchParams);
  } catch (e) {
    res.status(500).json({ ok: false, reason: 'server error: ' + e.message });
    return;
  }
  if (out.dirty) await saveDb(db, sha);
  res.status(out.status).json(out.body);
};