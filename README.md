# ProtoHub — 原型托管与分享平台

上传你的产品原型（HTML / 文件夹 / zip 压缩包），一键生成在线分享链接，发给任何人直接在浏览器里看。适合产品经理、设计师、前端同学向团队和客户交付原型。

## 它能做什么

| 能力 | 说明 |
|---|---|
| 原型上传 | 单个 HTML、整包 zip、直接选文件夹（自动打包）；支持 PDF、Draw.io 原型 |
| 在线预览 | 逐页预览，左侧文件树可展开整个原型目录；Vite/React 源码项目自动构建后展示 |
| 版本管理 | 上传新版本即更新，旧版本全部保留、可随时切回；谁在什么时候更新的，一目了然 |
| 分享控制 | 链接永不变；可设公开 / 密码 / 私密，可设有效期 |
| 允许下载 | 可选开关：开启后分享页出现下载按钮，访问者可下载完整原型（zip，保留目录结构） |
| 成员管理 | 管理员建号发人（默认密码，登录后自行修改）；账号密码一键复制 |
| 访问统计 | 每个原型的访问次数、最近访问时间 |
| 运维友好 | 每个请求带追踪号，浏览器报错与服务器日志可对账；每日自动备份 |

## 技术栈

- 前端：React 19 + TypeScript + Vite + Ant Design v6
- 后端：Node.js + Express + TypeScript
- 数据库：SQLite（单文件，零运维）
- 部署：Docker 单容器（推荐）或 Node 直跑

**为什么用 SQLite**：原型托管属于读多写少的小团队场景，SQLite 免安装、免运维、备份即拷文件。业务代码经 Knex 访问数据库，将来若需多实例部署，改配置即可切换 MySQL / PostgreSQL。

## 快速开始（Docker）

```bash
git clone https://github.com/dingsanjin/protohub.git
cd protohub

# 构建产物
npm install && npm run build
(cd backend && npm install && npm run build)

# 起容器（数据挂载宿主机，容器可随意重建）
docker compose up -d
```

访问 `http://<服务器IP>:8090`，默认管理员账号 `admin / admin123456`（**首次登录后请立即修改**）。

## 快速开始（Node 直跑）

```bash
cd backend
cp .env.example .env   # 按需修改
npm install && npm run build
node dist/index.js
```

## 配置项（backend/.env）

| 变量 | 说明 | 默认 |
|---|---|---|
| `PORT` | 后端端口 | 3000 |
| `NODE_ENV` | production 时使用 prod.sqlite3 | development |
| `JWT_SECRET` | 登录令牌签名密钥，**务必改成随机长串** | — |
| `FILE_STORAGE_PATH` | 原型文件存储目录 | ./uploads |
| `FRONTEND_DIST` | 设置后由后端直接服务前端页面（无 nginx 部署模式） | 不设 |

## 部署更新

`scripts/deploy_update.sh` 支持一键构建 + 上传 + 重启 + 填写自检（SSH 密码等全部走环境变量，不入库）：

```bash
export PROTOHUB_SERVER_HOST=<服务器IP>
export PROTOHUB_SERVER_USER=<用户名>
export PROTOHUB_SERVER_PASS=<密码>
bash scripts/deploy_update.sh
```

## License

MIT
