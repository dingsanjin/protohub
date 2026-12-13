<div align="center">

# ProtoHub

**把原型文件变成一条链接，发给谁都能直接看**

自部署的原型托管与分享平台 · 产品经理的自用利器

[快速开始](#快速开始) · [功能一览](#功能一览) · [部署说明](#部署与环境依赖)

</div>

---

## 它解决什么问题

产品经理们应该都经历过这些瞬间：

- 把原型文件用微信发给同事——**文件被压缩、打不开、版本混乱**，对方问"这是最新的吗"你心里也没底
- 用 Axure 画的图想给客户看，对方**没装 Axure Runtime**，只能远程演示
- 原型放在 Axure Cloud / 第三方托管平台——**付费、限空间，原型数据在别人手里**，客户访问还要看平台脸色
- 团队几个人各自传各自的原型，**没有统一的"原型仓库"**，找上周的版本要翻聊天记录

**ProtoHub 的答案**：在自己服务器上跑一个原型库。上传 HTML（单个文件 / 整个文件夹 / zip 包），秒得一条**永不变化的分享链接**，谁点开都能在浏览器里直接看——不用装任何软件，不用注册账号。原型更新了传个新版本，链接不变、历史版本全保留。

> AI 时代画原型越来越快——v0、Bolt、Cursor 生成的都是 HTML。原型产量的爆发，让"托管 + 分享"成了每支产品团队的刚需。ProtoHub 就是为这个场景做的。

## 产品定位

对标 **Axure Cloud（AxShare）、蓝湖、摹客** 这类原型托管/协作平台，核心差异一句话：**跑在你自己的服务器上**。

| | Axure Cloud / 第三方托管 | ProtoHub |
|---|---|---|
| 数据归属 | 平台方 | **你的服务器，你的磁盘** |
| 费用 | 订阅制 / 按空间计费 | **零费用**（一台自己的服务器） |
| 访问控制 | 平台账号体系 | 公开 / 密码 / 私密自选，可设有效期 |
| 链接稳定性 | 受平台政策影响 | 链接永不变化，删除才失效 |
| 部署位置 | 平台云 | 公司内网 / 个人公网服务器均可 |

适合：**不想把原型交给第三方平台**、希望团队有个内部原型库、或者只是想随时甩一条链接给同事看原型的任何人。

## 页面展示

**原型管理后台**——上传、版本、分享、访问统计，一站搞定：

![管理后台](docs/images/01-dashboard.png)

**上传即所得**——单个 HTML、zip 包、或直接选整个文件夹；支持 PDF / Draw.io；可同时设置分享方式与"允许下载"：

![上传](docs/images/02-upload.png)

**在线预览**——左侧文件树展示原型完整目录，右侧逐页浏览；Vite / React 源码项目上传后自动构建再展示：

![在线预览](docs/images/03-preview.png)

**版本管理**——传新版本即"更新"，旧版本全部保留，可随时切回、对比、删除：

![版本管理](docs/images/04-versions.png)

**分享控制**——公开 / 密码 / 私密三档 + 有效期 + 允许下载开关；链接生成后永不变化：

![分享设置](docs/images/05-share.png)

## 功能一览

| 能力 | 说明 |
|---|---|
| 原型上传 | 单个 HTML、整包 zip、直接选文件夹（自动打包）；支持 PDF、Draw.io |
| Axure 支持 | 在 Axure 中导出 HTML（发布 → 生成 HTML 文件）后上传，完整交互可用；`.rp` 源文件暂不支持直传 |
| 在线预览 | 逐页浏览 + 左侧原型目录树；Vite/React 源码项目自动 `npm install + build` |
| 版本管理 | 新版本即更新、旧版本可切回/删除；每次更新时间留痕 |
| 分享控制 | 公开 / 密码 / 私密，可设有效期；分享链接永不变化 |
| 允许下载 | 开关式配置：开启后分享页出现下载按钮，访问者可下载完整原型（zip 保留目录结构） |
| 成员管理 | 管理员建号（默认密码，登录后自行修改）；账号密码一键复制发人 |
| 访问统计 | 每个原型的访问次数与最近访问时间 |
| 运维友好 | 报错带追踪号可与服务器日志对账；每日自动备份；Docker 一键部署 |

## 部署与环境依赖

**先说清楚依赖**：ProtoHub **必须部署在一台服务器上**（公司内网服务器、云服务器均可），**分享链接由这台服务器生成**——`http://<你的服务器地址>/p/<原型ID>`。这意味着：

- 服务器在线，链接才有效；服务器关机/迁移，链接随之失效
- 部署在公司内网 → 链接仅内网（VPN）可访问；部署在公网服务器 → 任何人可访问
- 原型文件和数据库都存在这台服务器的磁盘上，**服务器磁盘就是你的数据家底**（有每日自动备份兜底）

### 快速开始（Docker，推荐）

```bash
git clone https://github.com/dingsanjin/protohub.git
cd protohub

# 构建产物
npm install && npm run build
(cd backend && npm install && npm run build)

# 起容器（数据挂载宿主机，容器可随意重建）
docker compose up -d
```

访问 `http://<服务器IP>:8090`，默认管理员 `admin / admin123456`（**首次登录后请立即修改**）。

### 快速开始（Node 直跑）

```bash
cd backend
cp .env.example .env   # 按需修改
npm install && npm run build
node dist/index.js
```

### 配置项（backend/.env）

| 变量 | 说明 | 默认 |
|---|---|---|
| `PORT` | 后端端口 | 3000 |
| `NODE_ENV` | production 时使用 prod.sqlite3 | development |
| `JWT_SECRET` | 登录令牌签名密钥，**务必改成随机长串** | — |
| `FILE_STORAGE_PATH` | 原型文件存储目录 | ./uploads |
| `FRONTEND_DIST` | 设置后由后端同端口直接服务前端页面（无 nginx 部署模式） | 不设 |

### 更新部署

`scripts/deploy_update.sh` 一键完成构建 + 上传 + 重启 + 自检（服务器地址、密码全部走环境变量，不入库）：

```bash
export PROTOHUB_SERVER_HOST=<服务器IP>
export PROTOHUB_SERVER_USER=<用户名>
export PROTOHUB_SERVER_PASS=<密码>
bash scripts/deploy_update.sh
```

## 技术栈

- 前端：React 19 + TypeScript + Vite + Ant Design v6
- 后端：Node.js + Express + TypeScript
- 数据库：SQLite（单文件，零运维）——原型托管是读多写少的小团队场景，SQLite 免安装免运维、备份即拷文件；业务代码经 Knex 访问数据库，将来需要多实例部署时改配置即可切换 MySQL / PostgreSQL

## License

MIT
