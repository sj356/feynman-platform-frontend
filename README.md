# 费曼学习平台

基于 AI 的个性化学习平台：把「费曼学习法」的完整闭环搬到线上——**录入知识点 → 用自己的话复述（AI 评分）→ 出题自测 → 错题重做 → 学习报告 → 知识可视化**，并额外提供知识库 RAG 问答、AI 拆解、AI 笔记等能力。

---

## 一、功能总览

| 模块 | 路由 | 说明 |
|---|---|---|
| 知识点管理 | `/`、`/kp/new`、`/kp/edit/:id` | 增删改查、状态标记（未开始 / 学习中 / 待复习 / 已掌握） |
| 费曼复述 | `/feynman/:id` | 录音转文字 / 文字输入，AI 按「准确度、完整性、通俗度」打分并给建议 |
| 测验 | `/quiz/:id` | 单选、多选、判断、简答四种题型，AI 生成 + AI 判分 |
| 综合测评 | `/exam` | 跨知识点批量组卷，结束后统一评分、更新掌握状态 |
| 错题本 | `/wrong-book` | 错题收录、AI 讲解、一键重做 |
| 错题重做 | `/retry` | 只做错题，答对后自动移出本 |
| 学习历史 | `/history` | 每次复述与测验的得分、时间线 |
| 学习报告 | `/report` | 统计概览、掌握度分布、薄弱点 |
| AI 拆解 | `/ai-breakdown` | 输入大主题 → 自动拆成可学习的子知识点并批量入库 |
| AI 笔记 | `/ai-note` | 选中知识点 → 生成结构化笔记 / 思维导图文本，可保存为新知识点 |
| AI 助教 | `/ai-chat` | 围绕单个知识点多轮问答 |
| 知识库问答（RAG） | `/agent` | 私有知识点向量检索 + 大模型流式回答（SSE 逐字输出） |
| 知识图谱 | `/graph` | ECharts 力导向图，边由「正文引用其他知识点标题」生成 |
| 3D 地球 | `/3d-world` | Three.js 地球 + 知识点标记（偏「地理/空间」隐喻） |
| 知识宇宙 | `/universe` | d3-force-3d 力导向 + 星轨/星云视觉（偏「关系网络」隐喻） |

> `/3d-world` 与 `/universe` 的区别：前者是"一颗地球表面撒点"的空间视角，后者是"三维力导向关系网络 + 星系视觉"，面向的是两种不同的可视化叙事。

---

## 二、技术栈

**前端**：React 19、Vite 8、React Router 7、Axios、Three.js、d3-force-3d、ECharts、React Markdown + KaTeX + Mermaid、DOMPurify、vite-plugin-pwa
**后端**：Node.js、Express 5、Mongoose、JWT、bcryptjs、LangChain（百度千帆向量检索 / 火山方舟对话）、百度语音识别
**部署**：Nginx + Docker Compose、Electron（桌面端）、PWA（可安装）

---

## 三、目录结构

```
feynman-platform/
├── feynman-platform-frontend/          前端
│   ├── src/
│   │   ├── api/axios.js                统一请求封装（token 注入、401 处理、AI 超时）
│   │   ├── components/                 Layout / ProtectedRoute
│   │   ├── context/AuthContext.jsx     全局登录态
│   │   ├── pages/                      各功能页面（共 20 个）
│   │   ├── utils/toast.js              轻提示（替代系统 alert）
│   │   └── main.jsx                    路由入口（Web 用 BrowserRouter，桌面端用 HashRouter）
│   ├── electron.js                     Electron 主进程
│   ├── vite.config.js                  Vite + PWA + /api 代理
│   └── nginx.conf / Dockerfile          容器化
└── feynman-platform-backend/           后端
    ├── index.js                        入口：CORS、健康检查、路由挂载、404/错误兜底
    ├── routes/                         users / knowledgePoints / ai / audio / records / statistics / graph
    ├── controllers/baiduAiController.js AI 能力（出题、评分、拆解、笔记、RAG 流式）
    ├── services/vectorStoreService.js   向量库（HNSW）构建、检索、增量重建
    ├── models/                         User / KnowledgePoint / StudyRecord
    └── .env.example                    环境变量模板
```

---

## 四、快速开始

### 1. 后端

```bash
cd feynman-platform-backend
npm install
# 复制环境变量模板并填写真实值
cp .env.example .env
npm start          # 或 node index.js，默认 http://127.0.0.1:3000
```

启动后访问 `http://127.0.0.1:3000/api/health`，返回 `{"status":"ok","db":"connected"}` 即表示数据库连通。

### 2. 前端

```bash
cd feynman-platform-frontend
npm install
npm run dev        # http://127.0.0.1:5173
```

开发态 `/api` 由 Vite 代理到 `127.0.0.1:3000`，无需单独配跨域。

### 3. 演示数据建议

图谱与知识宇宙的连线，来自 **「知识点正文里是否提到其他知识点的标题」**。想让可视化不空，录入时让几条知识点互相引用即可。

---

## 五、构建与部署

```bash
npm run build                       # 产物在 dist/
npm run preview                     # 本地预览打包结果
npm run electron:dev                # 桌面端开发调试
npm run electron:build              # 打包桌面安装包（输出到 release/）
```

Docker（需在项目根目录执行）：

```bash
docker compose up -d --build        # 前端 8080，后端内部 3000
```

---

## 六、常见问题

| 现象 | 原因 / 处理 |
|---|---|
| 页面显示旧版本 | PWA 有 Service Worker 缓存：DevTools → Application → Unregister SW + Clear site data，再硬刷新 |
| 后端启动报 DNS / ECONNREFUSED | Atlas 的 SRV 解析失败，`index.js` 已内置公共 DNS 兜底 |
| 桌面端点任意功能白屏 | 桌面端必须走 HashRouter（已处理），且接口需绝对地址（已处理） |
| AI 接口超时 | 已统一放宽到 60 秒；演示时建议单次题量 ≤ 5 题 |
| 401 反复跳登录 | token 过期，重新登录即可；桌面端会跳 `index.html#/login` |
| 543 端口被占用 | `npm run dev` 前先确认没有残留 vite 进程 |

---

## 七、代码约定

- 所有需要登录的接口都在后端加 `auth` 中间件，前端路由由 `ProtectedRoute` 包裹
- 用户输入渲染成富文本时**必须**经过 DOMPurify（已在 Home / AiNote / Agent 页处理）
- 数据库连接串、密钥等敏感信息只放 `.env`，不进代码、不进仓库
- 新增页面：在 `pages/` 建文件 → `App.jsx` 注册路由 →（可选）`Layout.jsx` 顶部快捷入口
