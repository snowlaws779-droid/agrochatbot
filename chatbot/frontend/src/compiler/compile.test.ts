import { describe, expect, test } from 'vitest'
import { compileReply, type ComponentNode, type ReplyNode } from './compile'

const text = (words: string): ReplyNode => ({ kind: 'markdown', text: words })
const component = (
  name: ComponentNode['name'],
  attributes: ComponentNode['attributes'] = {},
  children: ReplyNode[] = [],
): ReplyNode => ({ kind: 'component', name, attributes, children })

const delhiChart = component('WeatherChart', { city: 'Delhi', factor: 'rain-chance' })

describe('a well-formed reply', () => {
  test('keeps text and components in order, with nothing to repair', () => {
    expect(
      compileReply('Friday looks **best**.\n<WeatherChart city="Delhi" factor="rain-chance" />\nGood luck.'),
    ).toEqual({ nodes: [text('Friday looks **best**.'), delhiChart, text('Good luck.')], repairs: [] })
  })

  test('nests components and removes the indent of their text', () => {
    const reply = '<Card title="Plan">\n    First line\n    - a point\n    <Row>\n      <WeatherNow city="Delhi" />\n    </Row>\n</Card>'
    expect(compileReply(reply)).toEqual({
      nodes: [
        component('Card', { title: 'Plan' }, [
          text('First line\n- a point'),
          component('Row', {}, [component('WeatherNow', { city: 'Delhi' })]),
        ]),
      ],
      repairs: [],
    })
  })

  test.each([
    ['quotes', '<WeekForecast city="Delhi" days="5" />'],
    ['single quotes', "<WeekForecast city='Delhi' days='5' />"],
    ['braces', '<WeekForecast city={"Delhi"} days={5} />'],
    ['no quotes', '<WeekForecast city=Delhi days=5/>'],
  ])('reads attributes written with %s', (_, reply) => {
    expect(compileReply(reply).nodes).toEqual([component('WeekForecast', { city: 'Delhi', days: 5 })])
  })

  test.each(['<Options items="Fruit, Grain" />', '<Options items={["Fruit", "Grain"]} />'])(
    'reads a list from %s',
    (reply) => {
      expect(compileReply(reply).nodes).toEqual([component('Options', { items: ['Fruit', 'Grain'] })])
    },
  )

  test('leaves ordinary "less than" signs and HTML alone', () => {
    const reply = 'Rain < 40% is fine, <b>really</b>.'
    expect(compileReply(reply)).toEqual({ nodes: [text(reply)], repairs: [] })
  })
})

describe('repairing structure', () => {
  test('completes a tag that was cut off', () => {
    expect(compileReply('<WeatherChart city="Delhi" factor="rain-chance"')).toEqual({
      nodes: [delhiChart],
      repairs: ['Completed <WeatherChart>, which was cut off.'],
    })
  })

  test('closes a tag that was left open', () => {
    expect(compileReply('<Card title="Plan">Leave early.')).toEqual({
      nodes: [component('Card', { title: 'Plan' }, [text('Leave early.')])],
      repairs: ['Closed <Card>, which had no closing tag.'],
    })
  })

  test('closes one tab when the next one starts', () => {
    expect(compileReply('<Tabs><Tab label="A">one<Tab label="B">two</Tabs>').nodes).toEqual([
      component('Tabs', {}, [component('Tab', { label: 'A' }, [text('one')]), component('Tab', { label: 'B' }, [text('two')])]),
    ])
  })

  test('ignores a closing tag that was never opened', () => {
    expect(compileReply('Hello</Card> there').nodes).toEqual([text('Hello'), text('there')])
  })

  test('a forgotten quote does not swallow the rest of the reply', () => {
    expect(compileReply('<Card title="Plan>\nLeave early.\n</Card>\nBye.').nodes).toEqual([
      text('Leave early.'),
      text('Bye.'),
    ])
  })
})

describe('skipping what is not allowed', () => {
  test('skips an unknown component but keeps the rest', () => {
    expect(compileReply('Before <MagicMap zoom={3} /> after')).toEqual({
      nodes: [text('Before'), text('after')],
      repairs: ['Skipped <MagicMap>, which is not in the catalogue.'],
    })
  })

  test('keeps the contents of an unknown component', () => {
    expect(compileReply('<Fancy>Leave early.</Fancy>').nodes).toEqual([text('Leave early.')])
  })

  test.each([
    ['a city we do not cover', '<WeatherNow city="Mumbai" />', 'Skipped <WeatherNow>, because "Mumbai" is not a valid city.'],
    ['a missing city', '<WeatherNow />', 'Skipped <WeatherNow>, because it has no city.'],
    ['a date that does not exist', '<HourlyForecast city="Delhi" date="2026-02-30" />', 'Skipped <HourlyForecast>, because "2026-02-30" is not a valid date.'],
  ])('never guesses: skips %s', (_, reply, repair) => {
    expect(compileReply(`Text stays. ${reply}`)).toEqual({ nodes: [text('Text stays.')], repairs: [repair] })
  })

  test('ignores a wrong optional value and an attribute that does not exist', () => {
    expect(compileReply('<WeekForecast city="Delhi" days={30} onClick={() => steal({})} />')).toEqual({
      nodes: [component('WeekForecast', { city: 'Delhi' })],
      repairs: [
        'Ignored days="30" on <WeekForecast>, which is not a valid value.',
        'Ignored onClick on <WeekForecast>, which does not exist.',
      ],
    })
  })

  test('skips a part that is outside its container, or inside a skipped one', () => {
    const option = '<DayOption date="2026-12-31" verdict="best">Dry.</DayOption>'
    expect(compileReply(option).nodes).toEqual([text('Dry.')])
    expect(compileReply(`<DayOptions city="Mumbai">${option}</DayOptions>`).nodes).toEqual([text('Dry.')])
  })

  test('skips stray content in a container that only takes certain parts', () => {
    expect(compileReply('<Tabs>stray<Tab label="A">one</Tab></Tabs>').nodes).toEqual([
      component('Tabs', {}, [component('Tab', { label: 'A' }, [text('one')])]),
    ])
  })
})

test('while a reply is still arriving, no piece of a tag is ever shown as text', () => {
  const reply = 'Best day:\n<Card title="Plan"><WeekForecast city="Delhi" days={5} /><Options items="Yes, No" /></Card>\nDone.'
  const allText = (nodes: ReplyNode[]): string =>
    nodes.map((node) => (node.kind === 'markdown' ? node.text : allText(node.children))).join('')

  for (let length = 0; length <= reply.length; length += 1) {
    expect(allText(compileReply(reply.slice(0, length)).nodes)).not.toMatch(/[<>{}="]/)
  }
})
