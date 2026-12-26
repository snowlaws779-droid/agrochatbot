import type { Chat } from './useChats'

export const starters = [
  'When is the best day to start this export?',
  'How is the weather today?',
  'What equipment should we get ready this week?',
]

export function suggest(chat?: Chat) {
  const question = chat?.messages.at(-2)
  const reply = chat?.messages.at(-1)
  if (question?.author !== 'user' || !question.text.trim()) return ''
  if (reply?.author !== 'bot' || reply.failed || !reply.text.trim()) return ''
  return reply.suggestion?.trim() ?? ''
}
