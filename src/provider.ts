/**
 * `DashScopeSearchProvider`: a `WebSearchProvider` backed by the Alibaba Cloud
 * DashScope WebSearch MCP service (a stateless JSON-RPC 2.0 `tools/call` of
 * `bailian_web_search`). It decodes the tool result's JSON text payload, maps
 * each `pages[]` entry to a normalized source, drops entries without a URL,
 * and omits `content` because DashScope returns no generated answer.
 * @module dsh-web-search-dashscope/provider
 */

import { WebError } from '@deepseek-ai/dsh-web'
import type {
  WebSearchProvider,
  WebSearchRequest,
  WebSearchResult,
  WebSearchSource,
} from '@deepseek-ai/dsh-web'
import type {
  DashScopeHttpError,
  DashScopeMcpRequest,
  DashScopeMcpResponse,
  DashScopePage,
  DashScopeSearchPayload,
} from './types.js'

/** Stable id this provider registers under. */
export const DASHSCOPE_PROVIDER_ID = 'dashscope'

/** Default DashScope API base; the WebSearch MCP path is appended. */
export const DASHSCOPE_DEFAULT_BASE_URL = 'https://dashscope.aliyuncs.com'

/** WebSearch MCP endpoint path appended to the base URL. */
export const DASHSCOPE_MCP_PATH = '/api/v1/mcps/WebSearch/mcp'

/** MCP tool name invoked on the WebSearch service. */
export const DASHSCOPE_SEARCH_TOOL = 'bailian_web_search'

/** Attribution header sent on every request. Bump with the package version. */
const USER_AGENT = 'dsh-web-search-dashscope/0.1.0'

/** Resolved provider options (the plugin's `apply` supplies env-var and constant defaults). */
export interface DashScopeSearchProviderOptions {
  /** DashScope API key. Empty/absent makes the provider unavailable. */
  apiKey: string
  /** Endpoint base; the WebSearch MCP path is appended. */
  baseURL: string
  /** Default result count when a request carries no `maxResults`. */
  count?: number
}

/**
 * Map one DashScope page to a normalized source, or `undefined` when it
 * carries no non-blank URL (the seam requires a URL; an entry without one
 * cannot be cited and is dropped).
 */
export function mapDashScopePage(page: DashScopePage): WebSearchSource | undefined {
  if (page.url == null || page.url.trim().length === 0) return undefined
  return {
    url: page.url,
    ...page.title != null && page.title.length > 0 ? { title: page.title } : {},
    ...page.snippet != null && page.snippet.length > 0 ? { snippet: page.snippet } : {},
  }
}

/**
 * Map a decoded search payload to a normalized search result. URL-less
 * entries are dropped ({@link mapDashScopePage}).
 */
export function mapDashScopePayload(payload: DashScopeSearchPayload): WebSearchResult {
  const sources = (payload.pages ?? [])
    .map(mapDashScopePage)
    .filter((source): source is WebSearchSource => source !== undefined)
  // DashScope returns no generated answer, so `content` is omitted. The web service
  // owns the final `maxResults` truncation, so this provider reports `truncated: false`.
  return { sources, truncated: false }
}

/**
 * Extract the JSON-RPC document from a response body. The MCP streamable
 * HTTP transport may answer either plain JSON or an SSE stream whose `data:`
 * lines carry the JSON documents; the last `data:` line holds the response.
 */
export function extractJsonRpcDocument(raw: string, contentType: string | null): string {
  if (contentType === null || !contentType.includes('text/event-stream')) return raw
  const dataLines = raw.split('\n').filter(line => line.startsWith('data:'))
  const last = dataLines[dataLines.length - 1]
  return last === undefined ? raw : last.slice('data:'.length).trim()
}

/** The DashScope-backed search provider; HTTP redirects fail as `WEB_PROVIDER_ERROR`. */
export class DashScopeSearchProvider implements WebSearchProvider {
  readonly id = DASHSCOPE_PROVIDER_ID

  constructor(private readonly options: DashScopeSearchProviderOptions) {}

  available(): boolean {
    return this.options.apiKey.length > 0
      && isValidBaseUrl(this.options.baseURL)
      && (this.options.count === undefined || isPositiveInteger(this.options.count))
  }

  async search(request: WebSearchRequest, signal?: AbortSignal): Promise<WebSearchResult> {
    // A per-request bound wins over the configured default; either may be absent.
    const count = request.maxResults ?? this.options.count
    const body: DashScopeMcpRequest = {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: DASHSCOPE_SEARCH_TOOL,
        arguments: { query: request.query, ...count !== undefined ? { count } : {} },
      },
    }

    let response: Response
    try {
      response = await fetch(`${this.options.baseURL}${DASHSCOPE_MCP_PATH}`, {
        method: 'POST',
        redirect: 'error',
        headers: {
          'authorization': `Bearer ${this.options.apiKey}`,
          'content-type': 'application/json',
          'accept': 'application/json, text/event-stream',
          'user-agent': USER_AGENT,
        },
        body: JSON.stringify(body),
        ...signal !== undefined ? { signal } : {},
      })
    } catch (error: unknown) {
      if (isAbortError(error)) throw new WebError('DashScope search aborted', 'WEB_ABORTED', { cause: error })
      throw new WebError(`DashScope search request failed: ${String(error)}`, 'WEB_PROVIDER_ERROR', { cause: error })
    }

    if (!response.ok) {
      const status = response.status
      let message = `DashScope API error (HTTP ${status})`
      try {
        const parsed = await response.json() as DashScopeHttpError
        if (parsed.message !== undefined && parsed.message.length > 0) message = parsed.message
      } catch (error: unknown) {
        // An abort fired mid-body must surface as WEB_ABORTED, not be swallowed
        // into a generic HTTP-error message — cancellation is not a provider
        // error (the seam's cancellation contract).
        if (isAbortError(error)) throw new WebError('DashScope search aborted', 'WEB_ABORTED', { cause: error })
        // Otherwise: the HTTP status is already captured in `message` above; a
        // malformed/non-JSON error body (normal for gateway 5xx/429s) can only
        // cost a richer provider message, never the real error.
      }
      throw new WebError(message, 'WEB_PROVIDER_ERROR')
    }

    let payload: DashScopeSearchPayload
    try {
      const raw = await response.text()
      const envelope = JSON.parse(
        extractJsonRpcDocument(raw, response.headers.get('content-type')),
      ) as DashScopeMcpResponse
      payload = decodeToolResult(envelope)
    } catch (error: unknown) {
      if (isAbortError(error)) throw new WebError('DashScope search aborted', 'WEB_ABORTED', { cause: error })
      if (error instanceof WebError) throw error
      throw new WebError(`DashScope returned an unprocessable response body: ${String(error)}`, 'WEB_PROVIDER_ERROR', { cause: error })
    }
    return mapDashScopePayload(payload)
  }
}

/**
 * Decode a JSON-RPC envelope into the search payload, surfacing JSON-RPC and
 * MCP tool errors as `WEB_PROVIDER_ERROR`.
 */
function decodeToolResult(envelope: DashScopeMcpResponse): DashScopeSearchPayload {
  if (envelope.error !== undefined) {
    throw new WebError(
      `DashScope MCP error (${envelope.error.code ?? 'unknown'}): ${envelope.error.message ?? 'no message'}`,
      'WEB_PROVIDER_ERROR',
    )
  }
  const text = envelope.result?.content?.find(item => item.type === 'text' && item.text !== undefined)?.text
  if (envelope.result?.isError === true) {
    throw new WebError(`DashScope search failed: ${text ?? 'no error detail'}`, 'WEB_PROVIDER_ERROR')
  }
  if (text === undefined) {
    throw new WebError('DashScope returned an unprocessable response body: no text content', 'WEB_PROVIDER_ERROR')
  }
  return JSON.parse(text) as DashScopeSearchPayload
}

/** True when `baseURL` parses as an absolute URL (a cheap local config check). */
function isValidBaseUrl(baseURL: string): boolean {
  return URL.canParse(baseURL)
}

/** True for a request limit that can be sent to DashScope (a positive whole number). */
function isPositiveInteger(value: number): boolean {
  return Number.isInteger(value) && value > 0
}

/** True for a fetch/`AbortSignal` abort, surfaced as `WEB_ABORTED`. */
function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError'
}
