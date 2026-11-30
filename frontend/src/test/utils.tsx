import type { ReactElement } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import { vi } from 'vitest'
import { AuthProvider } from '../auth/auth'
import { I18nProvider } from '../i18n/i18n'
import { SoundProvider } from '../sound/sound'
import { ToastProvider } from '../ui/primitives'

type Reply = { status?: number; json?: unknown; text?: string; headers?: Record<string, string> }
export type Handler = (req: { url: URL; method: string; body: unknown }) => Reply | Promise<Reply>

export interface FetchCall {
  method: string
  path: string
  body: unknown
}

/** Replaces fetch with a table of "METHOD /path" handlers (the path has the /api prefix removed). Records every call. */
export function mockApi(routes: Record<string, Handler>) {
  const calls: FetchCall[] = []
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost')
    const method = (init?.method ?? 'GET').toUpperCase()
    const path = url.pathname.replace(/^\/api/, '')
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    calls.push({ method, path, body })
    const handler = routes[`${method} ${path}`]
    if (!handler) return new Response(JSON.stringify({ detail: `no mock for ${method} ${path}` }), { status: 404 })
    const out = await handler({ url, method, body })
    const payload = out.text !== undefined ? out.text : out.json === undefined ? null : JSON.stringify(out.json)
    return new Response(payload, { status: out.status ?? 200, headers: { 'Content-Type': 'application/json', ...out.headers } })
  })
  vi.stubGlobal('fetch', fn)
  return { calls, fn }
}

export function newClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
}

export function renderApp(ui: ReactElement, opts: { route?: string; client?: QueryClient; language?: string | null; withAuth?: boolean } = {}) {
  const client = opts.client ?? newClient()
  const inner = (
    <I18nProvider language={opts.language ?? null}>
      <SoundProvider>
        <ToastProvider>
          <MemoryRouter initialEntries={[opts.route ?? '/']}>{ui}</MemoryRouter>
        </ToastProvider>
      </SoundProvider>
    </I18nProvider>
  )
  return render(<QueryClientProvider client={client}>{opts.withAuth ? <AuthProvider>{inner}</AuthProvider> : inner}</QueryClientProvider>)
}

export const learner = {
  id: 'u1', name: 'Test Learner', email: 'learner@example.com', picture_url: null, role: 'learner',
  onboarding_completed: true, created_at: '2026-01-01T00:00:00Z', last_active_at: '2026-01-01T00:00:00Z',
}
