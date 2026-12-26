import { expect, test } from 'vitest'
import { suggest } from './suggest'

const question = { author: 'user' as const, text: 'Weather in Delhi?' }
const reply = { author: 'bot' as const, text: 'Forecast', suggestion: 'What about tomorrow?' }

test('requires an actual message in this chat', () => {
  expect(suggest()).toBe('')
  expect(suggest({ id: '1', title: 'Weather in Delhi?', messages: [] })).toBe('')
  expect(suggest({ id: '1', messages: [reply] })).toBe('')
  expect(suggest({ id: '1', messages: [question] })).toBe('')
})

test('only uses a follow-up from the latest completed reply', () => {
  const messages = [question, reply]
  expect(suggest({ id: '1', messages })).toBe(reply.suggestion)
  for (const last of [{ ...reply, text: '' }, { ...reply, failed: true }, { ...reply, suggestion: undefined }]) {
    expect(suggest({ id: '1', messages: [...messages, question, last] })).toBe('')
  }
})

test('a new message immediately retires the preceding suggestion', () => {
  expect(suggest({ id: '1', messages: [question, reply, question] })).toBe('')
})
