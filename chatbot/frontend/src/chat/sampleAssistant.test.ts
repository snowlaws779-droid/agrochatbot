import { describe, expect, test } from 'vitest'
import { combinations, componentExamples } from '@/catalog/examples'
import { compileReply } from '@/compiler/compile'
import { sampleReply, starterQuestions } from './sampleAssistant'

const exportQuestion = 'When is the best day to start this export?'

describe('the export conversation', () => {
  test('asks for the product, then the city, then recommends days', () => {
    expect(sampleReply([exportQuestion])).toContain('What are you shipping?')
    expect(sampleReply([exportQuestion, 'Fruit'])).toContain('Which city')
    expect(sampleReply([exportQuestion, 'Fruit', 'Hyderabad'])).toContain('<DayOptions city="Hyderabad">')
  })

  test('says so when it has no prepared answer, even in the middle of a chat', () => {
    expect(sampleReply([exportQuestion, 'Fruit', 'Tell me a joke'])).toContain("I don't have a prepared answer")
  })
})

test.each([
  ...starterQuestions.map((question) => [question, sampleReply([question, 'Fruit', 'Delhi'])]),
  ['a chosen day', sampleReply([exportQuestion, 'Fruit', 'Delhi', 'Choose Thursday 31 December'])],
  ['risks', sampleReply(['Delhi', 'What are the risks if it rains?'])],
  ...Object.entries(componentExamples),
  ...combinations.map(({ title, source }) => [title, source]),
])('needs no repairs: %s', (_, source) => {
  expect(compileReply(source).repairs).toEqual([])
})
