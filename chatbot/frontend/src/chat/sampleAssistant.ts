import { cities, getForecast, longDate, type City, type Day } from '@/weather/forecast'

/**
 * The offline demo streams prepared replies. Live chat receives a completed answer from FastAPI.
 */
const PIECE_LENGTH = 12
const PIECE_DELAY_MS = 16

export async function* streamSampleReply(userMessages: string[]): AsyncGenerator<string> {
  const reply = sampleReply(userMessages)
  for (let start = 0; start < reply.length; start += PIECE_LENGTH) {
    await new Promise((resolve) => setTimeout(resolve, PIECE_DELAY_MS))
    yield reply.slice(start, start + PIECE_LENGTH)
  }
}

export const starterQuestions = [
  'When is the best day to start this export?',
  'How is the weather today?',
  'When should we ship grain from Hyderabad?',
  'What should we get ready for this week’s weather?',
]

type Known = { city?: City; product?: string; days: Day[]; latest: string }
type Topic = { keywords: RegExp; needs: ('product' | 'city')[]; reply: (known: Required<Known>) => string }

const productNames = /\b(fruit|vegetables|grain)\b/i

// Checked from top to bottom, so the narrower topics come first.
const topics: Topic[] = [
  { keywords: /ready|equipment|checklist/i, needs: ['city'], reply: equipmentReply },
  { keywords: /risk|during the rain|what could happen/i, needs: ['city'], reply: riskReply },
  { keywords: /which.*city|compare.*cit/i, needs: [], reply: cityReply },
  { keywords: /(mon|tues|wednes|thurs|fri|satur|sun)day/i, needs: ['city'], reply: chosenDayReply },
  { keywords: /today|right now/i, needs: ['city'], reply: todayReply },
  { keywords: /best|ideal|when|export|ship|transport/i, needs: ['product', 'city'], reply: bestDayReply },
]

export function sampleReply(userMessages: string[]): string {
  const latest = userMessages[userMessages.length - 1]
  const city = lastMention(userMessages, (message) =>
    cities.find((name) => message.toLowerCase().includes(name.toLowerCase())),
  )
  const product = lastMention(userMessages, (message) => productNames.exec(message)?.[0].toLowerCase())

  const isAnswerToQuestion = productNames.test(latest) || cities.some((name) => latest.includes(name))
  const topicMessages = isAnswerToQuestion ? userMessages : [latest]
  const topic = lastMention(topicMessages, (message) => topics.find(({ keywords }) => keywords.test(message)))

  if (!topic) return unknownReply()
  if (topic.needs.includes('product') && !product) return askForProduct()
  if (topic.needs.includes('city') && !city) return askForCity()

  // Topics that name no city, such as the city comparison, do not use these defaults.
  const knownCity = city ?? cities[0]
  return topic.reply({ city: knownCity, product: product ?? '', days: getForecast(knownCity).days, latest })
}

function lastMention<Found>(messages: string[], find: (message: string) => Found | undefined): Found | undefined {
  return messages.map(find).findLast((found) => found !== undefined)
}

function askForProduct() {
  return `**What are you shipping?**

<Options items="Fruit, Vegetables, Grain" />`
}

function askForCity() {
  return `**Which city should I check?**

<Options items="${cities.join(', ')}" />`
}

function unknownReply() {
  return `I don't have a prepared answer for that. This preview uses sample replies, so it can only answer questions like these:

<Options items="When is the best day to start this export?, How is the weather today?, What equipment should we prepare in Delhi?" />`
}

function todayReply({ city }: Required<Known>) {
  return `Here is today's weather in ${city}, with the days ahead.

<Tabs>
  <Tab label="Today">
    <WeatherNow city="${city}" />
  </Tab>
  <Tab label="Next 7 days">
    <WeekForecast city="${city}" />
  </Tab>
</Tabs>
<Options items="Best day to ship, What should we get ready?, Compare the cities" />`
}

function bestDayReply({ city, product, days }: Required<Known>) {
  const [best, second] = days.toSorted((a, b) => a.rainChancePercent - b.rainChancePercent)
  const worst = days.toSorted((a, b) => b.rainChancePercent - a.rainChancePercent)[0]

  return `**${longDate(best.date)}** looks best for sending ${product} from ${city}. It has the lowest chance of rain this week.

<DayOptions city="${city}">
  <DayOption date="${best.date}" verdict="best">
    If you load outdoors, this is the first day to check for a dry loading window.
  </DayOption>
  <DayOption date="${second.date}" verdict="possible">
    Compare the loading hours here if the first day doesn’t fit your schedule.
  </DayOption>
  <DayOption date="${worst.date}" verdict="avoid">
    Rain is most likely on this day. It could slow the trucks and soak anything left uncovered.
  </DayOption>
</DayOptions>

Can your load take more rain or less heat? Move the limits to see which days still fit.

<DayFinder city="${city}" maxRainChance={20} maxTemperature={30} />
<Options items="What are the risks if it rains?, What should we get ready?" />`
}

function chosenDayReply({ city, days, latest }: Required<Known>) {
  const day = days.find(({ date }) => latest.toLowerCase().includes(longDate(date).split(' ')[0].toLowerCase()))
  if (!day) return bestDayReply({ city, days, latest, product: 'your load' })

  const isWet = day.rainChancePercent >= 40
  return `Here is **${longDate(day.date)}** in ${city}, hour by hour. Move the slider to check a departure time.

<HourlyForecast city="${city}" date="${day.date}" />
<Notice tone="${isWet ? 'warning' : 'info'}">
  ${isWet ? 'Rain is a real possibility on this day. Leave well before the rain peaks, or pick a drier day.' : 'Rain is unlikely on this day. An early start also keeps the load cooler.'}
</Notice>
<Options items="What should we get ready?, What are the risks if it rains?" />`
}

function riskReply({ city }: Required<Known>) {
  return `Rain affects an open truck far more than a covered one. Here is how they compare.

<Tabs>
  <Tab label="Covered truck">
    <Notice tone="info">The load stays mostly dry. The main risk is **delay** from wet roads and slow loading.</Notice>
  </Tab>
  <Tab label="Open truck">
    <Notice tone="warning">Cartons can get soaked and weaken, and wet produce can **spoil sooner**. Cover the load or wait for a drier day.</Notice>
  </Tab>
</Tabs>
<WeatherChart city="${city}" factor="rain-amount" />
<Options items="Best day to ship, What should we get ready?" />`
}

function equipmentReply({ city }: Required<Known>) {
  return `Here is a starting list for this week in ${city}. Tick things off as you go.

<Checklist title="Before the trucks leave" items="Covers for every truck, Dry pallets, Spare cartons, Cooling checked, Drivers told about the forecast" />
<Card title="Why these matter this week">
  <Row>
    <WeatherChart city="${city}" factor="rain-chance" />
    <WeatherChart city="${city}" factor="temperature" />
  </Row>
</Card>
<Options items="Best day to ship, How is the weather today?" />`
}

function cityReply() {
  return `This compares the chance of rain in all three cities. Pick a day to see how it changes.

<CityComparison factor="rain-chance" />

A lower chance of rain usually means fewer delays. Heat matters too, so check it before you decide.

<CityComparison factor="temperature" />
<Options items="Best day to ship from Bangalore, Best day to ship from Hyderabad, Best day to ship from Delhi" />`
}
