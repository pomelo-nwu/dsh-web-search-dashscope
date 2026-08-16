# dsh-web-search-dashscope

English | [中文](README.zh.md)

An [Alibaba Cloud DashScope](https://dashscope.aliyun.com)-backed `WebSearchProvider` plugin for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)'s web capability seam (`ctx.web`). It calls the DashScope WebSearch MCP service (`POST /api/v1/mcps/WebSearch/mcp`) with a stateless JSON-RPC 2.0 `tools/call` of `bailian_web_search` and maps the tool result's flat `pages[]` into the seam's normalized `WebSearchResult`.

This is a third-party **implementation** plugin (see the `dsh-plugin` topic): it registers a provider into `ctx.web`; it does not own the `ctx.web` key and does not register a model-facing tool (that is `@deepseek-ai/dsh-tool-web`). It is a function/namespace plugin (`inject: ['web']`), not a default-export service.

## Install

```sh
npm install dsh-web-search-dashscope
```

## Config

| Key | Default | Meaning |
|---|---|---|
| `apiKey` | `$DASHSCOPE_API_KEY` | DashScope API key. Empty/absent makes the provider unavailable. |
| `baseURL` | `https://dashscope.aliyuncs.com` | Endpoint base; `/api/v1/mcps/WebSearch/mcp` is appended. An unparseable value makes the provider unavailable. |
| `count` | (unset) | Default result count when a request carries no `maxResults`. Unset sends no default. Must be a positive integer. |

Mount it next to `@deepseek-ai/dsh-web` and select it as the search provider:

```yaml
- id: web
  name: '@deepseek-ai/dsh-web'
  config:
    searchProvider: dashscope

- id: web-search-dashscope
  name: 'dsh-web-search-dashscope'
```

## Programmatic use

```ts
import { Context } from '@deepseek-ai/cordis'
import WebRuntime from '@deepseek-ai/dsh-web'
import * as WebSearchDashScope from 'dsh-web-search-dashscope'

const ctx = new Context()
await ctx.plugin(WebRuntime, { searchProvider: 'dashscope' })
await ctx.plugin(WebSearchDashScope, { apiKey: process.env.DASHSCOPE_API_KEY })
const result = await ctx.web.search({ query: 'DeepSeek Harness', maxResults: 5 })
```

## Mapping

DashScope answers a `tools/call` with an MCP tool result whose text content is a JSON document carrying a flat `pages[]` and no generated answer, so `content` is omitted. Each page maps to a `WebSearchSource`: `url` ← `url` (a page with no non-blank URL cannot be cited and is dropped), `title` ← `title`, `snippet` ← `snippet`; `hostname`/`hostlogo` have no seam field and are discarded. A request's `maxResults` wins over the configured `count` default and is sent as the tool's `count` argument; the final bound is enforced by the seam. JSON-RPC errors, MCP tool errors (`isError`), HTTP errors, network failures, and unparseable bodies surface as `WebError` `WEB_PROVIDER_ERROR`; an aborted request surfaces as `WEB_ABORTED`. HTTP redirects are rejected before the `Location` target is contacted. An SSE-framed response (the MCP streamable HTTP transport's other legal shape) is decoded from its last `data:` line.

## Known limitations

- A page with no non-blank URL is dropped entirely, so fewer sources than the requested count can return.
- Only `count` is exposed as a tool argument.
- The MCP session handshake is skipped — the service accepts a stateless `tools/call` today; if DashScope starts requiring `initialize`, the provider must grow the handshake.
- Only a `DOMException` named `AbortError` maps to `WEB_ABORTED`; an abort carrying a custom reason surfaces as `WEB_PROVIDER_ERROR`.

## License

MIT
