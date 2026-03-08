# Hotpoint Monitor

轻量 AI 热点监控工具（PoC）

功能概览
- 用户输入关键词进行监控
- 定时从多个数据源抓取（RSS / 自定义网站 / Twitter API）
- 使用 OpenRouter 接入 LLM 对抓到的内容进行真假/热点判断与摘要
- 浏览器实时推送（Socket.IO）与邮件通知（SMTP）
- 前端使用 React + Vite，响应式页面

快速启动（开发）
1. 在项目根目录安装依赖：

```bash
npm install
```

2. 安装并启动前端（在 `frontend/` 目录运行）：

```bash
cd frontend
npm install
npm run dev
```

3. 启动后端：

```bash
npm run server
```

环境变量请复制 `.env.example` 为 `.env` 并填写相应密钥。

配置与运行说明（重要）
 - 环境变量：可在 `.env` 中配置以下可选项：
	 - `ARK_API_KEY` 或 `VOLC_API_KEY` — 火山引擎（VolcEngine）Key，用于 GLM-4.7 判定（优先）
	 - `OPENROUTER_API_KEY` — OpenRouter 备选 Key
	 - `REQUEST_TIMEOUT_MS` — 单次 HTTP 请求超时（ms，默认 10000）
	 - `REQUEST_RETRIES` — 请求重试次数（默认 2）
	 - `REQUEST_RETRY_DELAY_MS` — 重试间隔（ms，默认 500）

前端新增：`待验证条目` 面板，会显示单源抓取到的候选条目，允许人工标注为热点或忽略。标注后可触发即时通知。

调试抓取（本地）：
```bash
# 运行一次抓取扫描（会使用当前 keywords 表）
node server/test_scraper.js
# 查看 AI 本地/在线判定示例
node server/test_ai.js
```
