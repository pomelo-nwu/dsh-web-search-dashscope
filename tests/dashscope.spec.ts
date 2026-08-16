import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import WebRuntime from '@deepseek-ai/dsh-web'
import * as dashscopePlugin from '../src/index.js'
import {
  DashScopeSearchProvider,
  DASHSCOPE_PROVIDER_ID,
  extractJsonRpcDocument,
  mapDashScopePage,
  mapDashScopePayload,
} from '../src/index.js'
import type { DashScopeMcpRequest } from '../src/types.js'

const options = { apiKey: 'dashscope-key', baseURL: 'https://dashscope.test' }

function toolResponse(payload: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    result: { content: [{ type: 'text', text: JSON.stringify(payload) }], isError: false },
  }), { status: 200, headers: { 'content-type': 'application/json' }, ...init })
}

function envelopeResponse(envelope: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(envelope), { status: 200, headers: { 'content-type': 'application/json' }, ...init })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('DashScope page mapping', () => {
  it('maps a full page entry', () => {
    expect(mapDashScopePage({
      url: 'https://a.test',
      title: 'A',
      snippet: 'salient sentence',
      hostname: 'a.test',
      hostlogo: 'https://a.test/favicon.ico',
    })).toEqual({ url: 'https://a.test', title: 'A', snippet: 'salient sentence' })
  })

  it('drops a page with no usable URL', () => {
    expect(mapDashScopePage({ title: 'A', snippet: 'hi' })).toBeUndefined()
    expect(mapDashScopePage({ url: null, snippet: 'hi' })).toBeUndefined()
    expect(mapDashScopePage({ url: '  ', snippet: 'hi' })).toBeUndefined()
  })

  it('omits null/empty optional fields rather than emitting them', () => {
    expect(mapDashScopePage({ url: 'https://a.test', title: null, snippet: null }))
      .toEqual({ url: 'https://a.test' })
    expect(mapDashScopePage({ url: 'https://a.test', title: '', snippet: '' }))
      .toEqual({ url: 'https://a.test' })
  })

  it('maps a payload to a result with no content and filtered sources', () => {
    const result = mapDashScopePayload({
      pages: [
        { url: 'https://a.test', snippet: 'one' },
        { title: 'no url' },
        { url: 'https://c.test', title: 'C', snippet: 'three' },
      ],
    })
    expect(result).toEqual({
      sources: [
        { url: 'https://a.test', snippet: 'one' },
        { url: 'https://c.test', title: 'C', snippet: 'three' },
      ],
      truncated: false,
    })
    expect(result.content).toBeUndefined()
  })

  it('tolerates a missing pages array', () => {
    expect(mapDashScopePayload({}).sources).toEqual([])
  })
})

describe('JSON-RPC document extraction', () => {
  it('returns the raw body for JSON or unknown content types', () => {
    expect(extractJsonRpcDocument('{"a":1}', 'application/json')).toBe('{"a":1}')
    expect(extractJsonRpcDocument('{"a":1}', null)).toBe('{"a":1}')
  })

  it('extracts the last data line from an SSE body', () => {
    const sse = 'event: message\ndata: {"a":1}\n\nevent: message\ndata: {"b":2}\n\n'
    expect(extractJsonRpcDocument(sse, 'text/event-stream')).toBe('{"b":2}')
  })

  it('falls back to the raw body when an SSE response carries no data line', () => {
    expect(extractJsonRpcDocument('{"a":1}', 'text/event-stream; charset=utf-8')).toBe('{"a":1}')
  })
})

describe('DashScopeSearchProvider availability', () => {
  it('is unavailable without a key', () => {
    expect(new DashScopeSearchProvider({ ...options, apiKey: '' }).available()).toBe(false)
  })

  it('is available with a key', () => {
    expect(new DashScopeSearchProvider(options).available()).toBe(true)
  })

  it('is misconfigured when the base URL is unparseable', () => {
    expect(new DashScopeSearchProvider({ ...options, baseURL: 'not a url' }).available()).toBe(false)
  })

  it('is misconfigured when count is set but not a positive integer', () => {
    expect(new DashScopeSearchProvider({ ...options, count: -1 }).available()).toBe(false)
    expect(new DashScopeSearchProvider({ ...options, count: 1.5 }).available()).toBe(false)
    expect(new DashScopeSearchProvider({ ...options, count: 5 }).available()).toBe(true)
  })
})

describe('DashScopeSearchProvider request mapping', () => {
  it('sends a JSON-RPC tools/call with query, count and bearer auth', async () => {
    const fetchMock = vi.fn(async () => toolResponse({ pages: [{ url: 'https://a.test', snippet: 'hi' }] }))
    vi.stubGlobal('fetch', fetchMock)

    const provider = new DashScopeSearchProvider(options)
    await provider.search({ query: 'hello', maxResults: 5 })

    expect(fetchMock).toHaveBeenCalledOnce()
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://dashscope.test/api/v1/mcps/WebSearch/mcp')
    expect(init).toMatchObject({ method: 'POST', redirect: 'error' })
    expect((init.headers as Record<string, string>)['authorization']).toBe('Bearer dashscope-key')
    expect(JSON.parse(init.body as string)).toEqual({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'bailian_web_search', arguments: { query: 'hello', count: 5 } },
    })
  })

  it('falls back to the configured count when a request omits maxResults', async () => {
    const fetchMock = vi.fn(async () => toolResponse({ pages: [] }))
    vi.stubGlobal('fetch', fetchMock)
    await new DashScopeSearchProvider({ ...options, count: 7 }).search({ query: 'q' })
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect((JSON.parse(init.body as string) as DashScopeMcpRequest).params.arguments).toMatchObject({ count: 7 })
  })

  it('lets a request maxResults win over the configured count', async () => {
    const fetchMock = vi.fn(async () => toolResponse({ pages: [] }))
    vi.stubGlobal('fetch', fetchMock)
    await new DashScopeSearchProvider({ ...options, count: 7 }).search({ query: 'q', maxResults: 2 })
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect((JSON.parse(init.body as string) as DashScopeMcpRequest).params.arguments).toMatchObject({ count: 2 })
  })

  it('omits count when neither maxResults nor a configured default is set', async () => {
    const fetchMock = vi.fn(async () => toolResponse({ pages: [] }))
    vi.stubGlobal('fetch', fetchMock)
    await new DashScopeSearchProvider(options).search({ query: 'q' })
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect((JSON.parse(init.body as string) as DashScopeMcpRequest).params.arguments).not.toHaveProperty('count')
  })

  it('forwards the abort signal', async () => {
    const fetchMock = vi.fn(async () => toolResponse({ pages: [] }))
    vi.stubGlobal('fetch', fetchMock)
    const controller = new AbortController()
    await new DashScopeSearchProvider(options).search({ query: 'q' }, controller.signal)
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(init.signal).toBe(controller.signal)
  })

  it('decodes an SSE-framed JSON-RPC response', async () => {
    const document = JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      result: { content: [{ type: 'text', text: JSON.stringify({ pages: [{ url: 'https://a.test', snippet: 'hi' }] }) }] },
    })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(`event: message\ndata: ${document}\n\n`, {
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
    })))
    const result = await new DashScopeSearchProvider(options).search({ query: 'q' })
    expect(result.sources).toEqual([{ url: 'https://a.test', snippet: 'hi' }])
  })
})

describe('DashScopeSearchProvider error handling', () => {
  it('maps an HTTP error to WEB_PROVIDER_ERROR with the provider message', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => envelopeResponse({ message: 'Invalid API-key provided.', code: 'InvalidApiKey' }, { status: 401 })))
    await expect(new DashScopeSearchProvider(options).search({ query: 'q' }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_ERROR', message: 'Invalid API-key provided.' }))
  })

  it('keeps a status-line message when the error body is not JSON', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('gateway down', { status: 502 })))
    await expect(new DashScopeSearchProvider(options).search({ query: 'q' }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_ERROR', message: 'DashScope API error (HTTP 502)' }))
  })

  it('keeps the status-line message when the JSON error body carries no detail', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => envelopeResponse({}, { status: 500 })))
    await expect(new DashScopeSearchProvider(options).search({ query: 'q' }))
      .rejects.toThrow(expect.objectContaining({ message: 'DashScope API error (HTTP 500)' }))
  })

  it('maps a network failure to WEB_PROVIDER_ERROR', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('connection refused'))))
    await expect(new DashScopeSearchProvider(options).search({ query: 'q' }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_ERROR' }))
  })

  it('maps an abort to WEB_ABORTED', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new DOMException('aborted', 'AbortError'))))
    await expect(new DashScopeSearchProvider(options).search({ query: 'q' }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_ABORTED' }))
  })

  it('maps a JSON-RPC error to WEB_PROVIDER_ERROR with the error detail', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => envelopeResponse({ jsonrpc: '2.0', id: 1, error: { code: -32602, message: 'invalid params' } })))
    await expect(new DashScopeSearchProvider(options).search({ query: 'q' }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_ERROR', message: 'DashScope MCP error (-32602): invalid params' }))
  })

  it('maps a detail-less JSON-RPC error without inventing fields', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => envelopeResponse({ jsonrpc: '2.0', id: 1, error: {} })))
    await expect(new DashScopeSearchProvider(options).search({ query: 'q' }))
      .rejects.toThrow(expect.objectContaining({ message: 'DashScope MCP error (unknown): no message' }))
  })

  it('maps an MCP tool error result to WEB_PROVIDER_ERROR with its text', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => envelopeResponse({
      jsonrpc: '2.0',
      id: 1,
      result: { content: [{ type: 'text', text: 'quota exceeded' }], isError: true },
    })))
    await expect(new DashScopeSearchProvider(options).search({ query: 'q' }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_ERROR', message: 'DashScope search failed: quota exceeded' }))
  })

  it('maps a text-less MCP tool error result to WEB_PROVIDER_ERROR', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => envelopeResponse({ jsonrpc: '2.0', id: 1, result: { content: [], isError: true } })))
    await expect(new DashScopeSearchProvider(options).search({ query: 'q' }))
      .rejects.toThrow(expect.objectContaining({ message: 'DashScope search failed: no error detail' }))
  })

  it('maps a result with no text content to WEB_PROVIDER_ERROR', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => envelopeResponse({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'image' }] } })))
    await expect(new DashScopeSearchProvider(options).search({ query: 'q' }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_ERROR', message: 'DashScope returned an unprocessable response body: no text content' }))
  })

  it('maps an unparseable success body to WEB_PROVIDER_ERROR', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('not json', { status: 200 })))
    await expect(new DashScopeSearchProvider(options).search({ query: 'q' }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_ERROR' }))
  })

  it('maps an unparseable inner text payload to WEB_PROVIDER_ERROR', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => envelopeResponse({
      jsonrpc: '2.0',
      id: 1,
      result: { content: [{ type: 'text', text: 'not json' }] },
    })))
    await expect(new DashScopeSearchProvider(options).search({ query: 'q' }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_ERROR' }))
  })

  it('surfaces an abort during success-body read as WEB_ABORTED, not provider error', async () => {
    const body = {
      text: () => Promise.reject(new DOMException('aborted', 'AbortError')),
      ok: true,
      status: 200,
      headers: new Headers(),
    }
    vi.stubGlobal('fetch', vi.fn(async () => body as unknown as Response))
    await expect(new DashScopeSearchProvider(options).search({ query: 'q' }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_ABORTED' }))
  })

  it('surfaces an abort during error-body parse as WEB_ABORTED', async () => {
    const body = { json: () => Promise.reject(new DOMException('aborted', 'AbortError')), ok: false, status: 500 }
    vi.stubGlobal('fetch', vi.fn(async () => body as unknown as Response))
    await expect(new DashScopeSearchProvider(options).search({ query: 'q' }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_ABORTED' }))
  })
})

describe('web-search-dashscope plugin registration', () => {
  it('registers the provider into ctx.web (HMR-safe)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => toolResponse({ pages: [] })))
    const ctx = new Context()
    await ctx.plugin(WebRuntime, { searchProvider: DASHSCOPE_PROVIDER_ID })
    const fiber = await ctx.plugin(dashscopePlugin, { apiKey: 'dashscope-key' })
    await expect(ctx.web.search({ query: 'q' })).resolves.toMatchObject({ sources: [], truncated: false })
    await fiber.dispose()
    await expect(ctx.web.search({ query: 'q' }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_CONFIGURED_MISSING' }))
  })

  it('has no default export (namespace plugin export shape)', () => {
    expect('default' in dashscopePlugin).toBe(false)
  })

  it('threads baseURL and count config into the request', async () => {
    const fetchMock = vi.fn(async () => toolResponse({ pages: [] }))
    vi.stubGlobal('fetch', fetchMock)
    const ctx = new Context()
    await ctx.plugin(WebRuntime, { searchProvider: DASHSCOPE_PROVIDER_ID })
    const fiber = await ctx.plugin(dashscopePlugin, { apiKey: 'dashscope-key', baseURL: 'https://dashscope-intl.test', count: 9 })
    await ctx.web.search({ query: 'q' })
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://dashscope-intl.test/api/v1/mcps/WebSearch/mcp')
    expect((JSON.parse(init.body as string) as DashScopeMcpRequest).params.arguments).toMatchObject({ count: 9 })
    await fiber.dispose()
  })

  it('falls back to $DASHSCOPE_API_KEY and the default base URL when config omits them', async () => {
    const prev = process.env.DASHSCOPE_API_KEY
    process.env.DASHSCOPE_API_KEY = 'env-key'
    try {
      const fetchMock = vi.fn(async () => toolResponse({ pages: [] }))
      vi.stubGlobal('fetch', fetchMock)
      const ctx = new Context()
      await ctx.plugin(WebRuntime, { searchProvider: DASHSCOPE_PROVIDER_ID })
      const fiber = await ctx.plugin(dashscopePlugin, {})
      await ctx.web.search({ query: 'q' })
      const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
      expect(url).toBe('https://dashscope.aliyuncs.com/api/v1/mcps/WebSearch/mcp')
      expect((init.headers as Record<string, string>)['authorization']).toBe('Bearer env-key')
      await fiber.dispose()
    } finally {
      if (prev === undefined) delete process.env.DASHSCOPE_API_KEY
      else process.env.DASHSCOPE_API_KEY = prev
    }
  })

  it('is unavailable when neither config nor env supplies a key', async () => {
    const prev = process.env.DASHSCOPE_API_KEY
    delete process.env.DASHSCOPE_API_KEY
    try {
      const ctx = new Context()
      await ctx.plugin(WebRuntime, { searchProvider: DASHSCOPE_PROVIDER_ID })
      await ctx.plugin(dashscopePlugin, {})
      await expect(ctx.web.search({ query: 'q' }))
        .rejects.toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_CONFIGURED_UNAVAILABLE' }))
    } finally {
      if (prev !== undefined) process.env.DASHSCOPE_API_KEY = prev
    }
  })
})
