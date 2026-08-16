/**
 * `dsh-web-search-dashscope`: registers an Alibaba Cloud DashScope-backed
 * `WebSearchProvider` with `ctx.web`. A function/namespace plugin (NOT a
 * default-export service): a search provider does not own the `ctx.web` key —
 * it registers INTO the seam's provider registry. The key is owned by
 * `@deepseek-ai/dsh-web`.
 *
 * @module dsh-web-search-dashscope
 */

import type { Context } from '@deepseek-ai/cordis'
import { launchEnvironmentOf } from '@deepseek-ai/dsh-launch-environment'
import z from '@deepseek-ai/schemastery'
import type {} from '@deepseek-ai/dsh-web'
import {
  DashScopeSearchProvider,
  DASHSCOPE_DEFAULT_BASE_URL,
} from './provider.js'

export {
  DASHSCOPE_DEFAULT_BASE_URL,
  DASHSCOPE_MCP_PATH,
  DASHSCOPE_PROVIDER_ID,
  DASHSCOPE_SEARCH_TOOL,
  DashScopeSearchProvider,
  extractJsonRpcDocument,
  mapDashScopePage,
  mapDashScopePayload,
} from './provider.js'
export type { DashScopeSearchProviderOptions } from './provider.js'
export type * from './types.js'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'web-search-dashscope'

/** The web seam this provider registers into. */
export const inject = ['web']

/** Plugin config (all optional — `apply` fills env-var and constant defaults). */
export interface Config {
  /** DashScope API key. Falls back to `$DASHSCOPE_API_KEY`. Empty → provider unavailable. */
  apiKey?: string
  /** Endpoint base; the WebSearch MCP path is appended. Defaults to the public API. */
  baseURL?: string
  /** Default result count when a request carries no `maxResults`. Omitted = none. */
  count?: number
}

export const Config: z<Config> = z.object({
  apiKey: z.string(),
  baseURL: z.string(),
  count: z.number().step(1).min(1),
})

/** Register the DashScope search provider with `ctx.web`. */
export function apply(ctx: Context, config: Config): void {
  ctx.web.registerSearchProvider(new DashScopeSearchProvider({
    apiKey: config.apiKey ?? launchEnvironmentOf(ctx).get('DASHSCOPE_API_KEY')?.value ?? '',
    baseURL: config.baseURL ?? DASHSCOPE_DEFAULT_BASE_URL,
    ...config.count !== undefined ? { count: config.count } : {},
  }))
}
