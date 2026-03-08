# Hotpoint Monitor — 需求与设计

## 背景与目标
在 AI 领域信息更新迅速，用户需要第一时间获取到与指定关键词相关的真实热点信息。本项目旨在做一个轻量级、多源、AI 辅助判定的热点监控工具，提供网页实时通知与邮件通知，并最终封装为 Agent Skill 供其他 AI 调用。

## 需求摘要
- 用户能够手动输入要监控的关键词。
- 系统从多个信息源（RSS、网站抓取、Twitter/X API）定期抓取相关内容。
- 使用 AI（通过 OpenRouter）对抓取到的内容进行真假判定与热点评分/摘要。
- 当判定为热点时，即时推送到用户（浏览器实时通知 + 邮件）。
- 提供响应式 Web 页面展示监控关键词与实时热点。
- 最终将功能封装为 Agent Skills。

## 技术选型（初版）
- 后端：Node.js + Express
- 前端：React + Vite
- 存储：SQLite（轻量，便于 PoC）
- 抓取：RSS、简单 HTML 抓取（cheerio）、Twitter 使用 `twitterapi.io`（如配置）
- AI：OpenRouter（通过 REST API 调用 LLM 做真假/热点判定）
- 通知：Socket.IO（网页实时） + Nodemailer（邮件）
- 定时任务：node-cron

## 系统架构（高层）
- 数据库：`keywords` 表 + `items` 表（用于去重与历史记录）。
- 抓取层：多个 Source（RSS 列表 / 自定义网站 / Twitter） -> 抓取原文/摘要 -> 初步关键词匹配。
- AI 判定层：把候选条目发给 OpenRouter，返回 JSON（is_hot, score, summary）。
- 通知层：若为热点则写入 DB、通过 Socket.IO 广播、通过邮件发送。
- 前端：管理关键词、实时接收热点、展示历史（后续）。

## 数据流
1. 用户在前端添加关键词（POST /api/keywords）。
2. 定时任务遍历关键词，从配置的多个数据源抓取候选条目。
3. 对候选条目执行关键词匹配后调用 OpenRouter 判定。
4. 若返回 `is_hot=true`，写入 DB，广播 Socket.IO，并触发邮件通知。

## 抓取策略与多源
- 默认包含：Hacker News RSS、arXiv（AI）RSS、Reddit 子版块 RSS。可扩展为自定义网站列表。
- 配置 Twitter（`twitterapi.io`）作为社交信号源（需 API key）。
- 抓取频率：PoC 每 2 分钟一次（可配置）。要注意合理速率与礼貌抓取（遵循 robots、设置间隔）。

## AI 判定（OpenRouter）
- 我会使用 OpenRouter 的 Chat/Completions 接口，发送系统 + 用户消息，要求返回严格 JSON：{is_hot, score, summary}。
- 若未配置 `OPENROUTER_API_KEY`，本地运行时会使用一个轻量启发式回退逻辑，便于开发和离线测试。

## Twitter / twitterapi.io
- MCP 查询到 `twitterapi.io` 作为可用的第三方 Twitter API（库 ID: /websites/twitterapi_io）。使用其 `search/tweets` 或相应的搜索端点获取与关键词相关的最近推文（示例：`/api/v1/search/tweets?query=...`）。
- 注意：生产环境需配置 API Key 并处理速率/分页与去重。

## 安全与速率注意
- 抓取应尊重目标站点 robots.txt；对于频率较高的抓取，建议增加队列限速与错误重试策略。
- API Keys（OpenRouter、Twitter、SMTP）通过环境变量注入，不入库。

## 开发与交付计划（短期）
1. 完成 PoC：关键词输入、周期抓取（RSS + Twitter）、OpenRouter 判定、Socket 通知、邮件通知。
2. 前端样式与响应式优化。
3. 增加数据源配置界面与去重策略。
4. 把判定/抓取逻辑封装为可被外部调用的 Agent Skill（REST 接口 + manifest）。

## MCP 检索记录（尝试结果）
- 我已使用 MCP 解析 `twitterapi.io` 的文档索引，发现合适的库 ID: `/websites/twitterapi_io`。尝试获取完整文档时遇到网络检索错误（fetch failed），因此请在你可联网的环境中用 MCP 或直接阅读 `https://twitterapi.io/` 的官方文档以获取最新示例和鉴权方法。
- OpenRouter 文档检索在 MCP 上出现网络问题；当前实现使用通用 REST 调用模式（POST 到 `OPENROUTER_API_URL` 带 Bearer token，消息格式使用 `messages`）。启动时若无 Key，会启用本地启发式回退，便于开发阶段验证整体流程。

---

如需我把此文档翻译成英文版或生成技术实现任务清单（issue 列表），我可以接着生成并推送到仓库中。
