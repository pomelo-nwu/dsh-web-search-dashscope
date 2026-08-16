/**
 * Wire types for the Alibaba Cloud DashScope WebSearch MCP service
 * (`POST https://dashscope.aliyuncs.com/api/v1/mcps/WebSearch/mcp`). Types
 * only — no runtime code. The service speaks JSON-RPC 2.0 over streamable
 * HTTP; a `tools/call` of `bailian_web_search` answers with an MCP tool
 * result whose text content is a JSON document carrying a flat `pages[]`.
 *
 * @module dsh-web-search-dashscope/types
 */

/** JSON-RPC 2.0 request envelope sent to the MCP endpoint. */
export interface DashScopeMcpRequest {
  jsonrpc: '2.0'
  id: number
  method: 'tools/call'
  params: {
    name: 'bailian_web_search'
    arguments: {
      query: string
      /** DashScope's result-count control; the seam still enforces the bound on return. */
      count?: number
    }
  }
}

/** JSON-RPC 2.0 response envelope returned by the MCP endpoint. */
export interface DashScopeMcpResponse {
  jsonrpc?: '2.0'
  id?: number
  result?: DashScopeToolResult
  error?: { code?: number; message?: string }
}

/** MCP tool result: text content items wrap the search payload as a JSON string. */
export interface DashScopeToolResult {
  content?: Array<{ type?: string; text?: string }>
  isError?: boolean
}

/** The search payload decoded from the tool result's text content. */
export interface DashScopeSearchPayload {
  pages?: DashScopePage[]
  request_id?: string
  status?: number
}

/** One entry of the payload's flat `pages[]`. */
export interface DashScopePage {
  url?: string | null
  title?: string | null
  snippet?: string | null
  hostname?: string | null
  hostlogo?: string | null
}

/** DashScope's HTTP-error response envelope (best-effort; fields vary by failure). */
export interface DashScopeHttpError {
  message?: string
  code?: string
}
