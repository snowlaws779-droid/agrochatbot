// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, test, vi } from 'vitest'
import { UsageStatus } from './Usage'
import { useUsage } from './useUsage'
import { ChatScreen } from './ChatScreen'

test('daily dollar budget refreshes after sending and unlocks after midnight', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.useFakeTimers()
  let remaining = 0.981
  const token = async () => 'session'
  const send = vi.fn()
  vi.stubGlobal('fetch', async () => Response.json({
    remainingUsd: remaining, limitUsd: 1, resetsAt: new Date(Date.now() + 1000).toISOString(),
  }))
  function Screen({ busy }: { busy: boolean }) {
    const usage = useUsage(token, busy)
    return <><UsageStatus usage={usage} /><ChatScreen suggestions isReplying={busy}
      exhausted={usage?.remainingUsd === 0} onSend={send} /></>
  }
  const host = document.createElement('div')
  const root = createRoot(host)
  const render = (busy: boolean) => act(async () => root.render(<Screen busy={busy} />))
  try {
    await render(false)
    const meter = () => host.querySelector('[role=meter]')!
    const arc = () => Number(meter().querySelector('[pathLength]')?.getAttribute('stroke-dashoffset'))
    expect(meter().previousElementSibling?.textContent).toBe('Usage')
    expect(meter().textContent).toBe('98%')
    expect(host.textContent).not.toContain('$')
    expect(arc()).toBeCloseTo(1.9)
    await render(true)
    remaining = 0.002
    await render(false)
    expect(meter().textContent).toBe('<1%')
    await render(true)
    remaining = 0
    await render(false)
    expect(host.textContent).toContain('Daily limit reached')
    expect(meter().textContent).toBe('0%')
    expect(arc()).toBe(100)
    expect(meter().querySelector('[pathLength]')?.getAttribute('visibility')).toBe('hidden')
    expect(host.querySelector('#prompt-tip')).toBeNull()
    const input = host.querySelector('textarea')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, 'Hello')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const button = host.querySelector<HTMLButtonElement>('button[type=submit]')!
    expect(button.disabled).toBe(true)
    remaining = 1
    await act(async () => { await vi.advanceTimersByTimeAsync(2100) })
    expect(meter().textContent).toBe('100%')
    expect(arc()).toBe(0)
    expect(meter().querySelector('[pathLength]')?.hasAttribute('stroke-dasharray')).toBe(false)
    expect(button.disabled).toBe(false)
  } finally {
    await act(async () => root.unmount())
    vi.useRealTimers()
    vi.unstubAllGlobals()
  }
})
