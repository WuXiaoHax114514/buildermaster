# BuilderMaster 后端（自建服务器）

零依赖 Node 服务，数据存 `db.json`，可选自动把数据存回 GitHub（免费主机重启不丢号）。
客户端只会 `https.get`，所以所有接口都接受 GET 参数。

## 环境变量

| 变量 | 说明 |
|---|---|
| `PORT` | 端口，托管平台会自动给 |
| `ADMIN_KEY` | 后台密钥，**必须自己设**，不设会随机生成并打印在日志里 |
| `GH_TOKEN` | 可选：GitHub token（repo 权限），用于把 db.json 存回仓库 |
| `GH_REPO` | 可选：`WuXiaoHax114514/buildermaster` |
| `GH_PATH` | 可选：`server/db.json` |
| `DB_FILE` | 可选：本地数据文件路径，默认同目录 db.json |

**强烈建议设 GH_TOKEN**：Render / ClawCloud / Koyeb 这类免费实例重启会清磁盘，设了之后每次改动几秒内自动提交 `server/db.json`，下次启动自动拉回来，账号不会丢。

## render.com 打不开？换这几个（都能读这个仓库一键部署）

按省事程度排：

1. **ClawCloud Run** — https://run.claw.cloud
   GitHub 登录 → Create App → 选这个仓库 → Dockerfile 模式（Root Directory 填 `server`）→ 环境变量加 `ADMIN_KEY`、`GH_TOKEN`、`GH_REPO` → 部署。免费额度每月 5 美元，够用很久。
2. **Zeabur** — https://zeabur.com
   GitHub 登录 → New Project → Deploy from GitHub → 选仓库 → 目录 `server` → 加环境变量 → 部署，会给一个 `xxx.zeabur.app`。
3. **Koyeb** — https://koyeb.com
   注册（免卡）→ Create Service → GitHub → 选仓库 → Work dir `server`，Run command `node server.js`，端口 8080 → 加环境变量。
4. **Sealos** — https://sealos.io （国内公司，访问稳定，需小额充值/试用额度）
5. **自己电脑 + 内网穿透**：本机 `ADMIN_KEY=xxx node server.js`，再用 cpolar / 花生壳 把 8080 映射出去。电脑关了服务就没了，只适合测试。

不管哪个平台，判断成功的标准只有一个：浏览器打开 `https://你的地址/api/health` 能返回
`{"ok":true,"service":"BuilderMaster backend","users":0}`。

## 接上客户端

进游戏 → `建筑菜单` → 「云账户 / 等级 / 称号」→「设置后端地址」，填 `https://你的地址`（结尾不要 `/`）。
后台管理页 https://wuxiaohax114514.github.io/buildermaster/admin.html 里填同一个地址 + `ADMIN_KEY`。

## 接口

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/health` | 存活检查 |
| GET | `/api/register?name=&pass=` | 注册 |
| GET | `/api/login?name=&pass=` | 登录，返回 level/title/created |
| GET | `/api/ping?name=&pass=` | 心跳，更新最后登录 |
| GET | `/api/users` | 公开等级/称号表 |
| GET | `/api/admin/list?key=` | 全部用户 |
| GET | `/api/admin/ban?key=&name=&on=1` | 封禁 / 解封 |
| GET | `/api/admin/freeze?key=&name=&on=1` | 冻结 / 解冻 |
| GET | `/api/admin/title?key=&name=&title=` | 设称号（自动解除封禁冻结） |
| GET | `/api/admin/del?key=&name=` | 删号 |
| GET | `/api/admin/cleanup?key=` | 立即执行 7 天冻结 / 10 天删除 |

服务每 30 分钟自动跑一次清理；有称号的账号永久跳过冻结和删除。