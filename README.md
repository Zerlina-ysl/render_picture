# 我的 3D 工位 · 实时陪伴与好友自习室

一个基于 **Three.js + React + Hono** 打造的 3D 微缩工位与实时状态陪伴应用。支持上传书桌照片通过多模态大模型自动重建 3D 场景、在个人博客嵌入只读状态挂件、实时同步 Mac 当前活动状态（关机/休眠自动切换为「💤 休息中」），以及多人好友自习室。

支持 **Cloudflare Workers + D1（零成本免费额度）** 一键部署，也支持本地 Node.js + SQLite 运行。

## 核心特性

- **3D 微缩工位场景**：基于 `@react-three/fiber` 与 `three` 渲染的可交互 3D 书桌房间，支持角色换装、3D 宠物陪伴与自由旋转缩放。
- **AI 识图重建工位**：支持接入任意 OpenAI 兼容格式的多模态视觉模型（Gemini / OpenAI / DeepSeek / 通义千问 / 智谱 / 自定义中转等），上传桌面照片即可生成对应 3D 布局与自检评分。
- **实时状态监听与离线兜底**：配合轻量级 Mac 守护脚本 `scripts/desk-agent.mjs` 上报前台应用状态；电脑关机或休眠超过 5 分钟无心跳时，自动切换为 `💤 休息中`。敏感应用（微信、飞书、1Password、钥匙串等）默认脱敏。
- **博客只读嵌入**：提供专属只读嵌入链接（`/?embed=1&desk=desk_xxx`），访客在博客侧边栏即可实时查看你的 3D 工位与状态，零数据库写入开销。
- **好友自习室**：支持创建/加入房间、同屏查看好友工位状态与专注互动。
- **安全与 BYOK（自带 API Key）**：
  - 生产环境默认 `ALLOW_SERVER_AI_FALLBACK="false"`，访客体验 AI 功能时使用自己的 API Key，杜绝站长额度被盗刷。
  - API Key 默认仅保存在浏览器 `sessionStorage`（关闭标签页即清除），服务端仅做当次请求转发、不落库、不记录日志。
  - 凭证三隔离：公开只读 `embedId`（`desk_...`）、状态上报 `reportToken`（`rpt_...`）、账号恢复 `passcode`（`HOME-...`）互不互通。
  - 内置签名 `HttpOnly` Cookie 会话、SSRF 防护、请求体大小限制、限流与动态 CSP（仅 `?embed=1` 允许被 `iframe` 嵌入）。

## 技术栈

- **前端**：React 18、TypeScript、Vite、Tailwind CSS、Three.js / `@react-three/fiber` / `@react-three/drei`、Zustand
- **后端（Cloudflare 生产）**：Cloudflare Workers + Workers Static Assets + Cloudflare D1 + Hono + Web Crypto API
- **后端（本地开发）**：Node.js + Hono + SQLite（`better-sqlite3`）

## 本地开发

```bash
# 1. 安装依赖
npm install

# 2. 复制环境变量模板（可选，用于本地调试）
cp .env.example .env

# 3. 启动前端（5173）与本地 API 服务（3001）
npm run dev
```

打开浏览器访问 `http://localhost:5173/`。

## 部署到 Cloudflare Workers + D1

项目已内置完整的 Cloudflare Workers 与 D1 配置（`wrangler.jsonc`、`worker/`、`migrations/0001_init.sql`）。

```bash
# 1. 登录 Cloudflare
npx wrangler login

# 2. 创建远程 D1 数据库
npx wrangler d1 create dreamy-workstation-db
# 将返回的 database_id 填入 wrangler.jsonc 的 d1_databases[0].database_id

# 3. 执行远程数据库迁移
npm run cf:db:remote

# 4. 生成并设置生产环境会话签名密钥（切勿提交到仓库）
openssl rand -hex 32 | npx wrangler secret put SESSION_SECRET

# 5. 构建前端并部署 Worker + 静态资源
npm run cf:deploy
```

> **提示**：如面向国内访客，建议在 Cloudflare Dashboard → **Workers & Pages** → `dreamy-workstation` → **Settings → Domains & Routes** 中绑定你自己的子域名（例如 `desk.example.com`），避免 `*.workers.dev` 直连受限。

## 接入个人博客

1. 打开已部署的站点，点击顶部 **「🔗 嵌入与状态同步」**：
   - **博客侧边栏挂件**：复制面板中的 `<iframe>` 代码贴入博客模板，即可展示只读 3D 工位与实时状态。
   - **博客作品/体验入口**：在博客文章或作品列表页直接链接到你的部署域名，访客点击后即可填入自己的 API Key 体验完整功能。

## Mac 实时状态监听

在顶部 **「🔗 嵌入与状态同步」** 面板中复制你的状态上报令牌（`rpt_...`），在 Mac 终端运行：

```bash
node scripts/desk-agent.mjs --server https://你的域名 --token rpt_你的令牌
```

脚本会定期读取当前前台应用并上报至你的服务；当电脑关机或休眠超过 5 分钟后，页面会自动显示 `💤 休息中`。

## 常用脚本

| 命令 | 说明 |
| --- | --- |
| `npm run dev` | 启动本地 Vite 前端与 Node 后端 |
| `npm run build` | 构建生产前端（`dist/`）与编译 Node 服务端 |
| `npm run cf:db:local` | 对本地模拟 D1 执行迁移 |
| `npm run cf:db:remote` | 对远程 Cloudflare D1 执行迁移 |
| `npm run cf:dev` | 使用 Wrangler 本地模拟运行 Worker |
| `npm run cf:dry-run` | 构建并执行 `wrangler deploy --dry-run` 校验 |
| `npm run cf:deploy` | 构建前端并正式部署到 Cloudflare Workers |

## License

MIT
