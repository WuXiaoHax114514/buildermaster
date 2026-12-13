# BuilderMaster 后端（自建服务器）

零依赖 Node 服务，数据存 `db.json`。客户端所有请求都是 GET，查参数即可。

## 本地 / 自己电脑跑

```bash
ADMIN_KEY=换成你的密钥 PORT=8080 node server.js
```

启动日志会打印 `ADMIN_KEY`，没设就随机生成了一个。想固定就写在环境变量里。

## 免费部署（推荐 Render，全程点鼠标）

1. 打开 https://render.com ，用 GitHub 登录。
2. New → Web Service → 选 `WuXiaoHax114514/buildermaster`。
3. 设置：Root Directory = `server`，Build Command 空，Start Command = `npm start`。
4. Environment 里加一条 `ADMIN_KEY` = 你自己想的密钥（比如 `bm-你的名字-2026`）。
5. 部署完拿到 `https://xxxx.onrender.com`，这就是后端地址。

注意：Render 免费档的磁盘是临时的，重新部署会清空 `db.json`（账号表）。要长期保存就挂一个 1GB 磁盘（Settings → Disks → Mount Path `/opt/render/project/src/server`），或者定期用后台导出。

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
| GET | `/api/admin/cleanup?key=` | 7 天冻结 / 10 天删除 |

服务每 30 分钟自动跑一次清理规则；有称号的账号会被跳过。
