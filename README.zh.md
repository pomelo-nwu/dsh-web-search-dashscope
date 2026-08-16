# dsh-web-search-dashscope

[English](README.md) | 中文

由[阿里云 DashScope](https://dashscope.aliyun.com) 支持的 `WebSearchProvider` 插件，用于 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 的 web 能力 seam（`ctx.web`）。它以无状态的 JSON-RPC 2.0 `tools/call`（工具名 `bailian_web_search`）调用 DashScope WebSearch MCP 服务（`POST /api/v1/mcps/WebSearch/mcp`），把工具结果中的扁平 `pages[]` 映射为 seam 规范化的 `WebSearchResult`。

这是一个第三方**实现**插件（见 `dsh-plugin` topic）：它向 `ctx.web` 注册提供方，不拥有 `ctx.web` 键，也不注册面向模型的工具（后者属于 `@deepseek-ai/dsh-tool-web`）。它是函数／命名空间插件（`inject: ['web']`），而非默认导出服务。

## 安装

```sh
npm install dsh-web-search-dashscope
```

## 配置

| 配置键 | 默认值 | 含义 |
|---|---|---|
| `apiKey` | `$DASHSCOPE_API_KEY` | DashScope API 密钥。为空或缺失时提供方不可用。 |
| `baseURL` | `https://dashscope.aliyuncs.com` | 端点基址；追加 `/api/v1/mcps/WebSearch/mcp`。无法解析时提供方不可用。 |
| `count` | （未设置） | 请求不含 `maxResults` 时使用的默认结果数。未设置时不发送默认值。必须是正整数。 |

将它挂载到 `@deepseek-ai/dsh-web` 旁边，并选择它作为搜索提供方：

```yaml
- id: web
  name: '@deepseek-ai/dsh-web'
  config:
    searchProvider: dashscope

- id: web-search-dashscope
  name: 'dsh-web-search-dashscope'
```

## 编程方式使用

```ts
import { Context } from '@deepseek-ai/cordis'
import WebRuntime from '@deepseek-ai/dsh-web'
import * as WebSearchDashScope from 'dsh-web-search-dashscope'

const ctx = new Context()
await ctx.plugin(WebRuntime, { searchProvider: 'dashscope' })
await ctx.plugin(WebSearchDashScope, { apiKey: process.env.DASHSCOPE_API_KEY })
const result = await ctx.web.search({ query: 'DeepSeek Harness', maxResults: 5 })
```

## 映射

DashScope 对 `tools/call` 的应答是一个 MCP 工具结果，其文本内容是携带扁平 `pages[]` 的 JSON 文档，不含生成答案，因此省略 `content`。每个页面映射为 `WebSearchSource`：`url` ← `url`（没有非空白 URL 的页面无法被引用，会被丢弃）、`title` ← `title`、`snippet` ← `snippet`；`hostname`／`hostlogo` 没有对应的 seam 字段，会被丢弃。请求的 `maxResults` 优先于已配置的默认 `count`，并作为工具的 `count` 参数发送；最终上限由 seam 强制执行。JSON-RPC 错误、MCP 工具错误（`isError`）、HTTP 错误、网络失败以及无法解析的响应体以 `WebError` `WEB_PROVIDER_ERROR` 呈现；中止请求以 `WEB_ABORTED` 呈现。HTTP 重定向会在访问 `Location` 指向的目标之前被拒绝。SSE 帧格式的响应（MCP streamable HTTP 传输的另一种合法形态）从其最后一行 `data:` 解码。

## 已知限制

- 没有非空白 URL 的页面会被整个丢弃，因此返回源可能少于请求数量。
- 只公开 `count` 一个工具参数。
- 跳过了 MCP 会话握手 —— 该服务目前接受无状态 `tools/call`；如果 DashScope 开始要求 `initialize`，提供方必须补上握手。
- 只有 `DOMException` 且名为 `AbortError` 时才映射为 `WEB_ABORTED`；携带自定义原因的中止会呈现为 `WEB_PROVIDER_ERROR`。

## 许可证

MIT
