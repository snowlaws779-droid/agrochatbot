// @vitest-environment jsdom
import { act, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, test, vi } from 'vitest'
import { AccountGate } from './AccountGate'

const state = vi.hoisted(() => ({ loaded: false, ready: false }))
vi.mock('@clerk/react', () => ({
  ClerkProvider: ({ children }: { children: ReactNode }) => children,
  useAuth: () => ({ isLoaded: state.loaded, isSignedIn: false }),
  SignUp: ({ fallback }: { fallback: ReactNode }) => state.ready ? 'Create account' : fallback,
  SignIn: () => 'Sign in',
}))
vi.mock('./App', () => ({ default: () => null }))

test('sign-up keeps the loader until the form is ready and releases it on errors', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  const root = createRoot(host)
  const original = location.href
  history.replaceState({}, '', '/?auth=signup')
  let resolveConfig!: (response: Response) => void
  const config = new Promise<Response>(resolve => { resolveConfig = resolve })
  vi.stubGlobal('fetch', () => config)
  try {
    const render = () => act(async () => root.render(<AccountGate />))
    await render()
    expect(host.querySelector('.auth-loading')).toBeTruthy()
    await act(async () => resolveConfig(Response.json({ publishableKey: 'pk_test_example' })))
    expect(host.querySelector('.auth-loading')).toBeTruthy()
    state.loaded = true
    await render()
    expect(host.querySelector('.auth-loading')).toBeTruthy()
    state.ready = true
    await render()
    expect(host.textContent).toBe('Create account')
    expect(host.querySelector('.auth-loading')).toBeNull()
    vi.stubGlobal('fetch', async () => Response.json({}, { status: 503 }))
    await act(async () => root.render(<AccountGate key="retry" />))
    expect(host.querySelector('[role=alert]')).toBeTruthy()
    expect(host.querySelector('.auth-loading')).toBeNull()
  } finally {
    await act(async () => root.unmount())
    history.replaceState({}, '', original)
    vi.unstubAllGlobals()
  }
})
