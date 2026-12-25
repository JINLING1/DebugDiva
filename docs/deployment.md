# Cloudflare Pages 部署

项目使用 Cloudflare Pages 托管前端，并通过 Pages Functions 提供聊天、文件解析、图片理解和会话摘要接口。

## 构建配置

- 构建命令：`pnpm build`
- 输出目录：`dist`
- Node.js：22.13+ 或 24+

`wrangler.toml` 声明 Pages 构建产物目录和百炼 OpenAI 兼容接口地址。

## 服务端配置

在 Cloudflare Pages 的 Variables and Secrets 中配置：

- Secret：`DEEPSEEK_API_KEY`
- Secret：`DASHSCOPE_API_KEY`
- Secret：`SILICONFLOW_API_KEY`（文档检索向量化；未配置时检索自动退回 BM25）
- Variable：`DEEPSEEK_BASE_URL=https://api.deepseek.com`
- Variable：`DASHSCOPE_BASE_URL=https://dashscope.aliyuncs.com/compatible-mode/v1`
- Variable（可选）：`RAG_EMBEDDING_PROVIDER=siliconflow`，可改为 `dashscope` 使用百炼 `text-embedding-v4`
- Variable（可选）：`RAG_RERANK_PROVIDER`，默认与 `RAG_EMBEDDING_PROVIDER` 相同；硅基流动使用 `BAAI/bge-reranker-v2-m3`，百炼使用 `qwen3-rerank`（重排序不可用时检索自动退回 RRF 顺序）
- Variable（可选）：`RAG_REWRITE_MODEL`，检索查询改写使用的硅基流动对话模型，默认 `THUDM/GLM-4-9B-0414`（免费）；复用 `SILICONFLOW_API_KEY`，改写失败或超时（2.5 秒）时只用原问题检索
- Variable（可选）：`DASHSCOPE_RERANK_URL`，百炼重排序接口地址，默认 `https://dashscope.aliyuncs.com/compatible-api/v1/reranks`

图片理解使用百炼 `qwen3.6-flash`，无需配置 Cloudflare Workers AI binding。百炼 API Key 必须与 Base URL 所属地域匹配。

所有服务端密钥都不应使用 `VITE_` 或 `PUBLIC_` 前缀。

修改 Variables 或 Secrets 后，需要重新部署项目。

## 接口保护与限流

`functions/api/_middleware.ts` 在所有接口之前执行，不需要额外配置即可生效：

- **同源校验**：`Origin` 缺失或与站点域名不同的 POST 返回 403。它能挡住其他网站盗用接口和随手的脚本调用，但请求头可以伪造，真正的费用保护依赖下面的限流。
- **限流**：按“单 IP 每分钟 / 单 IP 每天 / 全站每天”三级计数，各接口分别计算，上限见 `functions/_shared/apiGuard.ts` 的 `ROUTE_POLICIES`。每天按 UTC 0 点（北京时间 8 点）重置。
- 数据库只保存 IP 的带密钥哈希（每天更换），不保存原始 IP。

### 启用 D1 全局计数（生产环境必须做）

Pages Functions 不支持 Workers 的 Rate Limiting binding，因此用 D1 计数。**没有绑定 D1 时只在单个 Workers 实例内计数**，多实例之间不共享、重启即清零，不能当作费用上限。

1. 创建数据库：`npx wrangler@4 d1 create debugdiva-rate-limit`
2. 把输出的 `database_id` 填入 `wrangler.toml`，并取消 `[[d1_databases]]` 一段的注释。
3. **先建表再部署**：`npx wrangler@4 d1 migrations apply RATE_LIMIT_DB --remote`
4. 重新部署。

绑定 D1 后如果数据库不可用（包括漏掉第 3 步），聊天、摘要和图片分析会返回 503，避免在无法计数时产生费用；其余免费接口退回实例内计数。

可选 Secret：`RATE_LIMIT_SALT`，IP 哈希使用的密钥；未设置时使用 `DEEPSEEK_API_KEY`；两者都没有时每个实例使用随机值，单 IP 限制无法跨实例累计。

限流之外，仍建议在 DeepSeek 和百炼控制台设置消费上限或余额提醒。

本地 `pnpm dev` 不经过该中间件，不受限流影响。

## 安全响应头

`public/_headers` 为页面设置 CSP、禁止被其他网站嵌入等响应头。如果以后要加载第三方脚本、字体或图片，需要同步调整其中的 CSP。
