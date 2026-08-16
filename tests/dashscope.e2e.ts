import { describe, expect, it } from 'vitest'
import { DashScopeSearchProvider, DASHSCOPE_DEFAULT_BASE_URL } from '../src/index.js'

/**
 * Real-API smoke for the DashScope search provider. Self-skips without
 * `$DASHSCOPE_API_KEY` (CI has no secrets).
 */
const apiKey = process.env.DASHSCOPE_API_KEY
const maybe = apiKey !== undefined && apiKey.length > 0 ? describe : describe.skip

maybe('DashScopeSearchProvider real API', () => {
  it('returns sources for a live query', async () => {
    // Deliberately not `$DASHSCOPE_BASE_URL`: that variable conventionally
    // points at the OpenAI-compatible endpoint, not the MCP service base.
    const provider = new DashScopeSearchProvider({
      apiKey: apiKey!,
      baseURL: DASHSCOPE_DEFAULT_BASE_URL,
    })
    const result = await provider.search({ query: 'DeepSeek Harness', maxResults: 5 })
    expect(result.sources.length).toBeGreaterThan(0)
    for (const source of result.sources) expect(source.url).toMatch(/^https?:\/\//)
  }, 30_000)
})
