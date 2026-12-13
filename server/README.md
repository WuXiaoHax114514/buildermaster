# BuilderMaster 后端

零依赖 Node 服务，业务逻辑在 `lib/core.js`，两种部署方式共用同一份代码：

- **Vercel**（推荐）：免费、**不用绑卡**，根目录 `api/bm.js` + `vercel.json` 已配好
- **自建主机**：`server/server.js`，任何能跑 Node 18+ 的机器都行

数据存在仓库的 `server/db.json`，通过 GitHub API 读写，所以无服务器平台也不会丢账号。

## 一、Vercel 部署（5 步）

1. 打开 https://vercel.com ，用 GitHub 登录（免费，无需银行卡）
2. Add New → Project → 选仓库 `WuXiaoHax114514/buildermaster` → Import
3. 配置页：
   - Framework Preset：`Other`
   - Root Directory：保持仓库根目录（**不要**改成 server）
   - Build Command、Output Directory：全部留空
4. 展开 Environment Variables，加三条：

   | Key | Value |
   |---|---|
   | `ADMIN_KEY` | 你自己定的密钥，如 `bm-wuxiao-2026` |
   | `GH_TOKEN` | 有 repo 权限的 GitHub token |
   | `GH_REPO` | `WuXiaoHax114514/buildermaster` |

5. Deploy。完成后的地址形如 `https://buildermaster-xxxx.vercel.app`

**验证**：浏览器打开 `https://你的地址/api/health`，返回
`{"ok":true,"service":"BuilderMaster backend","users":0}` 就成功。

> 说明：仓库里还有官网的 `index.html`，Vercel 会把官网也一起部署一份，这不影响接口，反而多一个国内能打开的镜像站。

## 二、自建主机

```bash
cd server
ADMIN_KEY=你的密钥 PORT=8080 GH_TOKEN=ghp_xxx GH_REPO=WuXiaoHax114514/buildermaster node server.js
```

启动日志会打印 `ADMIN_KEY`（没设就随机生成）。也可以 `docker build -t bm-api . && docker run -p 8080:8080 -e ADMIN_KEY=xxx bm-api`。

## 三、接到客户端

进游戏 → `建筑菜单` → 「云账户 / 等级 / 称号」→「设置后端地址」，填 `https://你的地址`（结尾不要 `/`）。
后台页 https://wuxiaohax114514.github.io/buildermaster/admin.html 里填同一个地址 + `ADMIN_KEY`。

## 四、接口（全部支持 GET）

| 路径 | 说明 |
|---|---|
| `/api/health` | 存活检查 |
| `/api/register?name=&pass=` | 注册 |
| `/api/login?name=&pass=` | 登录，返回 level/title/created |
| `/api/ping?name=&pass=` | 心跳，更新最后登录 |
| `/api/users` | 公开等级/称号表 |
| `/api/admin/list?key=` | 全部用户 |
| `/api/admin/ban?key=&name=&on=1` | 封禁 / 解封 |
| `/api/admin/freeze?key=&name=&on=1` | 冻结 / 解冻 |
| `/api/admin/title?key=&name=&title=` | 设称号（自动解除封禁冻结） |
| `/api/admin/del?key=&name=` | 删号 |
| `/api/admin/cleanup?key=` | 立即执行 7 天冻结 / 10 天删除 |

服务器每 30 分钟自动跑一次清理；有称号的账号永久跳过冻结和删除。