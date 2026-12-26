import type { Message } from './useChats'
import type { Preferences } from './Memory'

export type Token = () => Promise<string | null>
export class ApiError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export class SessionError extends Error {
  constructor() {
    super('Please sign in again.')
  }
}
const localApi = import.meta.env.VITE_LOCAL_API_PORT === '8001' ? 'http://127.0.0.1:8001' : 'http://127.0.0.1:8000'
export type Reference = {
  kind: 'produce' | 'bulletin' | 'missing' | 'referral'
  text: string
  urls?: string[]
  checked?: string
}

export async function request<T>(path: string, token?: Token, options: RequestInit = {}): Promise<T> {
  const headers = new Headers()
  if (options.body) headers.set('Content-Type', 'application/json')
  if (token) {
    const session = await token()
    if (!session) throw new SessionError()
    headers.set('Authorization', 'Bearer ' + session)
  }
  const api = ['localhost', '127.0.0.1'].includes(window.location.hostname) ? localApi : '/api'
  const response = await fetch(api + path, { ...options, headers })
  if (response.status === 401 && token) throw new SessionError()
  const data = await response.json()
  if (!response.ok) throw new ApiError(response.status, typeof data.detail === 'string' ? data.detail : 'Request failed.')
  return data
}

// Page by immutable turn position so a concurrent reply cannot shift the next page.
export async function chatHistory(id: string, token: Token) {
  const pages: Message[][] = []
  let before: number | undefined
  do {
    const query = before === undefined ? '' : '?before=' + before
    const page: (Message & { position?: number })[] = await request('/chats/' + id + query, token)
    const next = page[0]?.position
    if (next !== undefined && before !== undefined && next >= before) throw new Error('Invalid history order.')
    pages.push(page)
    before = next
  } while (before)
  return pages.reverse().flat()
}

function recentHistory(messages: Message[]) {
  const history = []
  for (let i = messages.length - 1; i > 0 && history.length < 6; i -= 2) {
    const answer = messages[i]
    if (!answer.failed && answer.text) {
      history.push({ user: messages[i - 1].text, assistant: answer.text.slice(0, 6000) })
    }
  }
  return history.reverse()
}

export async function askClaude(message: string, messages: Message[], chatId: string, preferences: Preferences, token?: Token) {
  const data = await request<{ reply: string; forecasts: import('@/weather/context').Snapshots; suggestion?: string; saved_memory?: string; memory_failed?: boolean; reference?: Reference }>('/chat', token, {
    method: 'POST',
    body: JSON.stringify(token ? { message, chat_id: chatId, ...preferences } : { message, history: recentHistory(messages), suggestions: preferences.suggestions }),
    signal: AbortSignal.timeout(95000),
  })
  if (typeof data.reply !== 'string' || !data.reply.trim()) {
    throw new Error('Could not get a reply. Try a shorter question.')
  }
  return data
}
