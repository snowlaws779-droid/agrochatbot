// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, test, vi } from 'vitest'
import { useChats } from './useChats'

test('new chat cancels a pending open and a conflicting save reloads the winning history', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const root = createRoot(document.createElement('div'))
  const token = async () => 'test'
  let finishOpen!: (response: Response) => void
  const pending = new Promise<Response>(resolve => { finishOpen = resolve })
  const history = (position: number, text: string) => Response.json([
    { author: 'user', text: 'Question', position }, { author: 'bot', text },
  ])
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json([{ id: 'one', title: 'First' }]))
    .mockReturnValueOnce(pending)
    .mockResolvedValueOnce(history(0, 'First answer'))
    .mockResolvedValueOnce(Response.json({ detail: 'Reopen this chat.' }, { status: 409 }))
    .mockResolvedValueOnce(history(1, 'Saved in another tab'))
    .mockResolvedValueOnce(history(0, 'First answer'))
  vi.stubGlobal('fetch', fetch)
  let state!: ReturnType<typeof useChats>
  function Screen() {
    state = useChats({ auto_memory: false, suggestions: false }, token)
    return null
  }
  try {
    await act(async () => root.render(<Screen />))
    let opening!: Promise<void>
    await act(async () => { opening = state.open('one') })
    await act(async () => state.startNew())
    await act(async () => { finishOpen(history(0, 'Late reply')); await opening })
    expect(state.openChat).toBeUndefined()
    expect(state.loading).toBe(false)
    await act(async () => state.open('one'))
    await act(async () => state.send('What about tomorrow?'))
    expect(state.openChat?.messages.at(-1)?.text).toBe('Reopen this chat.')
    await act(async () => state.send('Do not send into stale history'))
    expect(fetch).toHaveBeenCalledTimes(4)
    await act(async () => state.open('one'))
    expect(fetch.mock.lastCall?.[0]).toMatch(/chats\/one\?before=1$/)
    expect(state.openChat?.messages.map(m => m.text)).toEqual(['Question', 'First answer', 'Question', 'Saved in another tab'])
  } finally {
    await act(async () => root.unmount())
    vi.unstubAllGlobals()
  }
})
