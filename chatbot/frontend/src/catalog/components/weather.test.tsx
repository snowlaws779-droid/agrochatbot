// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, test, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { DayOptions } from './decisions'
import { WeatherChart } from './weather'
import { ChatScreen } from '@/chat/ChatScreen'

test('starts an export and compares the same hour across dates without sending again', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  const root = createRoot(host)
  const send = vi.fn()
  try {
    await act(async () => root.render(<ChatScreen suggestions={false} isReplying={false} exhausted={false} onSend={send} />))
    await act(async () => host.querySelector('button')!.click())
    expect(send).toHaveBeenCalledWith('When is the best day to start this export?')
    await act(async () => root.render(<WeatherChart city="Delhi" factor="rain-amount" days={3} />))
    const select = host.querySelector('select')!
    expect(select.options.length).toBe(25)
    await act(async () => {
      select.value = '9'
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(host.textContent).toContain('Rain in the preceding hour')
    expect(send).toHaveBeenCalledTimes(1)
  } finally {
    await act(async () => root.unmount())
    vi.unstubAllGlobals()
  }
})

test('a date without forecast data cannot be recommended or chosen', () => {
  const html = renderToStaticMarkup(<DayOptions city="Delhi" parts={[
    { attributes: { date: '2099-01-01', verdict: 'best' }, content: 'Ship today' },
  ]} />)
  expect(html).toContain('No forecast')
  expect(html).not.toMatch(/Best|Ship today|Choose|<button/)
})
