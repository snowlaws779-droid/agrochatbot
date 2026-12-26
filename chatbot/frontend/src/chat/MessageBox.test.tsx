// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, test, vi } from 'vitest'
import { ChatScreen } from './ChatScreen'

test('only a completed exchange offers a follow-up, hidden while typing', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  const root = createRoot(host)
  const send = vi.fn()
  const suggestion = 'What about tomorrow?'
  const chat = { id: '1', messages: [
    { author: 'user' as const, text: 'How is the weather today?' },
    { author: 'bot' as const, text: 'Forecast', suggestion },
  ] }
  const render = (started = false, enabled = true, busy = false, exhausted = false) => act(async () => {
    root.render(<ChatScreen chat={started ? chat : undefined} suggestions={enabled} isReplying={busy} exhausted={exhausted} onSend={send} />)
  })
  const input = () => host.querySelector('textarea')!
  const tip = () => host.querySelector<HTMLButtonElement>('#prompt-tip')
  const type = (value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input(), value)
    input().dispatchEvent(new Event('input', { bubbles: true }))
  })
  const key = (key: string) => act(async () => {
    input().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  })
  try {
    await render()
    expect(tip()).toBeNull()
    await key('Tab')
    expect(send).not.toHaveBeenCalled()
    await type('How is')
    expect(tip()).toBeNull()
    await type('How is the weather today?')
    await key('Enter')
    expect(send).toHaveBeenCalledWith('How is the weather today?')
    expect(tip()).toBeNull()
    await render(true, true, true)
    expect(tip()).toBeNull()
    await render(true, false)
    expect(tip()).toBeNull()
    await render(true, true, false, true)
    expect(tip()).toBeNull()
    await render(true)
    expect(tip()?.textContent).toContain(suggestion)
    await type('What about')
    expect(tip()).toBeNull()
    await key('Tab')
    expect(send).toHaveBeenCalledTimes(1)
    await type('')
    await key('Tab')
    expect(send).toHaveBeenLastCalledWith(suggestion)
    await act(async () => tip()!.click())
    expect(send).toHaveBeenCalledTimes(3)
    await key('Escape')
    expect(tip()).toBeNull()
    await type('My own question')
    await key('Enter')
    expect(send).toHaveBeenLastCalledWith('My own question')
    await render()
    expect(tip()).toBeNull()
  } finally {
    await act(async () => root.unmount())
    vi.unstubAllGlobals()
  }
})
