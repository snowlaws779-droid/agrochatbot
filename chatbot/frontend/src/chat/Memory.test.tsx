// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, test, vi } from 'vitest'
import { Settings } from './Memory'
import { askClaude } from './api'

vi.mock('@clerk/react', () => ({ UserButton: () => null }))

test('memory controls both chat directions while saved notes can still be removed', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const token = async () => 'test'
  const calls: string[] = []
  const flags: boolean[] = []
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    const path = new URL(url, location.href).pathname
    calls.push((options.method ?? 'GET') + ' ' + path)
    if (path === '/chat') {
      flags.push(JSON.parse(String(options.body)).auto_memory)
      return Response.json({ reply: 'OK', forecasts: {} })
    }
    return Response.json(options.method === 'DELETE' ? [] : [{ id: 'a', text: 'I usually ship rice' }])
  })
  function Panel() {
    const [preferences, update] = useState({ auto_memory: true, suggestions: false })
    return <Settings token={token} preferences={preferences} revision={0} update={next => {
      update(next)
      void askClaude('Next shipment', [], 'chat', next, token)
    }} />
  }
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  const click = (selector: string) => act(async () => document.querySelector<HTMLElement>(selector)!.click())
  try {
    await act(async () => root.render(<Panel />))
    await click('button')
    expect(document.querySelector('textarea')).toBeNull()
    expect(document.body.textContent).not.toContain('Save memory')
    const toggle = '[role="switch"][aria-label="Use memory"]'
    await click(toggle)
    expect(document.body.textContent).toContain('I usually ship rice')
    await click('[aria-label="Forget I usually ship rice"]')
    expect(document.body.textContent).not.toContain('I usually ship rice')
    await click(toggle)
    expect(flags).toEqual([false, true])
    expect(calls).toEqual(['GET /memories', 'POST /chat', 'DELETE /memories/a', 'POST /chat'])
  } finally {
    await act(async () => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  }
})
