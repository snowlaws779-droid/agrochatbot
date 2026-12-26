import { expect, test } from 'vitest'
import { visibleReply } from './visibleReply'

test('keeps working controls and prose around broken code', () => {
  expect(visibleReply('Rain < 40%\n```jsx\n<Options items="No" />\n```\n< Wrong />\n{bad()}\n<Options items="Yes" />'))
    .toEqual([{kind:'markdown', text:'Rain < 40%'}, {kind:'component',name:'Options',attributes:{items:['Yes']},children:[]}])
})

test('drops an unfinished code block and invalid components', () => {
  expect(visibleReply('<WeatherNow city="Mars" />\n```js\nconst foo = 1')).toEqual([])
})
