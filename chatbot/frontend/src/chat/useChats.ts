import { useEffect, useRef, useState } from 'react'
import { sampleReply, streamSampleReply } from './sampleAssistant'
import type { Snapshots } from '@/weather/context'
import { ApiError, askClaude, chatHistory, request, type Reference, type Token } from './api'
import type { Preferences } from './Memory'

export const demo = new URLSearchParams(window.location.search).has('demo')
export type Message = { author: 'user' | 'bot'; text: string; failed?: boolean; conflict?: boolean; forecasts?: Snapshots; suggestion?: string; notice?: string; reference?: Reference }
export type Chat = { id: string; title?: string; messages: Message[] }

/** Past chats to fill the list in the preview. */
const sampleChats: Chat[] = demo ? [
  ['How is the weather today?', 'Delhi'],
  ['When should we ship fruit from Delhi?'],
].map((userMessages, index) => ({ id: `sample-${index}`, messages: writeChat(userMessages) })) : []

export function useChats(preferences: Preferences, token?: Token) {
  const [revision, setRevision] = useState(0)
  const [chats, setChats] = useState<Chat[]>(sampleChats)
  const [openChatId, setOpenChatId] = useState<string>()
  const [replyingChatId, setReplyingChatId] = useState<string>()
  const [loadError, setLoadError] = useState('')
  const [loading, setLoading] = useState(false)
  const navigation = useRef(0)
  useEffect(() => {
    if (!token) return
    let active = true
    request<{id: string; title: string}[]>('/chats', token).then(rows => {
      if (active) setChats(current => {
        const known = new Set(current.map(chat => chat.id))
        return [...current, ...rows.filter(row => !known.has(row.id)).map(row => ({ ...row, messages: [] }))]
      })
    }).catch(() => { if (active) setLoadError('Could not load chat history.') })
    return () => { active = false }
  }, [token])

  function startNew() {
    navigation.current++
    setLoading(false)
    setLoadError('')
    setOpenChatId(undefined)
  }

  async function open(id: string) {
    const version = ++navigation.current
    setLoadError('')
    const last = chats.find(chat => chat.id === id)?.messages.at(-1)
    if (token && (!last || last.conflict)) {
      setLoading(true)
      try {
        const saved = await chatHistory(id, token)
        if (version !== navigation.current) return
        updateMessages(id, () => saved)
      } catch {
        if (version === navigation.current) {
          setLoadError('Could not open that chat.')
          setLoading(false)
        }
        return
      }
    }
    setLoading(false)
    setOpenChatId(id)
  }
  const openChat = chats.find((chat) => chat.id === openChatId)

  async function rename(id: string, title: string) {
    if (token) {
      await request('/chats/' + id, token, { method: 'PATCH', body: JSON.stringify({ title }) })
    }
    setChats(all => all.map(chat => chat.id === id ? { ...chat, title } : chat))
  }

  function updateMessages(chatId: string, update: (messages: Message[]) => Message[]) {
    setChats((all) => all.map((chat) => (chat.id === chatId ? { ...chat, messages: update(chat.messages) } : chat)))
  }

  async function send(text: string) {
    if (replyingChatId || loading || openChat?.messages.at(-1)?.conflict) return
    const chat = openChat ?? { id: crypto.randomUUID(), messages: [] }
    if (!openChat) {
      setChats((all) => [chat, ...all])
      setOpenChatId(chat.id)
    }
    setReplyingChatId(chat.id)
    updateMessages(chat.id, (messages) => [...messages, { author: 'user', text }, { author: 'bot', text: '' }])

    function setReply(reply: Omit<Message, 'author'>) {
      updateMessages(chat.id, messages => [...messages.slice(0, -1), { author: 'bot', ...reply }])
    }
    try {
      if (demo) {
        const questions = chat.messages.filter(m => m.author === 'user').map(m => m.text)
        let answer = ''
        for await (const piece of streamSampleReply([...questions, text])) {
          answer += piece
          setReply({ text: answer })
        }
      } else {
        const data = await askClaude(text, chat.messages, chat.id, preferences, token)
        if (data.saved_memory) setRevision(n => n + 1)
        const notice = data.saved_memory
          ? 'Saved to long-term memory · ' + data.saved_memory
          : data.memory_failed ? 'Could not save a memory.' : undefined
        setReply({ text: data.reply, forecasts: data.forecasts, suggestion: data.suggestion, notice, reference: data.reference })
      }
    } catch (error) {
      const text = error instanceof Error && !(error instanceof TypeError)
        ? error.message : 'Cannot reach the chat service. Please try again.'
      setReply({ text, failed: true, conflict: error instanceof ApiError && error.status === 409 })
    } finally {
      setReplyingChatId(undefined)
    }
  }

  return {
    chats, revision,
    openChat,
    loadError, loading, isReplying: replyingChatId !== undefined || loading,
    send,
    open, rename,
    startNew,
  }
}

function writeChat(userMessages: string[]): Message[] {
  return userMessages.flatMap((text, index): Message[] => [
    { author: 'user', text },
    { author: 'bot', text: sampleReply(userMessages.slice(0, index + 1)) },
  ])
}
