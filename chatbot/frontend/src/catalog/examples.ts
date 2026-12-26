import { getForecast } from '@/weather/forecast'
import type { ComponentName } from './catalog'
import type { PartName } from './componentProps'

/** What the model would write for each component, and what it can build by combining them. */
const dates = getForecast('Hyderabad').days.map((day) => day.date)

export const componentExamples: Record<Exclude<ComponentName, PartName>, string> = {
  Card: `<Card title="Plan for Hyderabad">
  Send the grain first. It copes with heat better than the fruit.
</Card>`,
  Row: `<Row>
  <WeatherChart city="Delhi" factor="temperature" />
  <WeatherChart city="Delhi" factor="humidity" />
</Row>`,
  Tabs: `<Tabs>
  <Tab label="Bangalore"><WeatherNow city="Bangalore" /></Tab>
  <Tab label="Delhi"><WeatherNow city="Delhi" /></Tab>
</Tabs>`,
  WeatherNow: `<WeatherNow city="Hyderabad" />`,
  WeekForecast: `<WeekForecast city="Bangalore" />`,
  WeatherChart: `<WeatherChart city="Hyderabad" factor="rain-amount" />`,
  HourlyForecast: `<HourlyForecast city="Hyderabad" date="${dates[2]}" />`,
  CityComparison: `<CityComparison factor="rain-chance" />`,
  DayOptions: `<DayOptions city="Hyderabad">
  <DayOption date="${dates[5]}" verdict="best">Dry roads are likely all day.</DayOption>
  <DayOption date="${dates[3]}" verdict="possible">Fine for a covered truck.</DayOption>
  <DayOption date="${dates[2]}" verdict="avoid">Heavy rain is likely in the afternoon.</DayOption>
</DayOptions>`,
  DayFinder: `<DayFinder city="Bangalore" maxRainChance={40} maxTemperature={27} />`,
  Checklist: `<Checklist title="Before loading" items="Cover the truck, Check the cooling, Call the driver" />`,
  Notice: `<Notice tone="warning">Rain is likely after 15:00. Load the truck before then.</Notice>`,
  Options: `<Options items="Fruit, Vegetables, Grain" />`,
}

export type Combination = { title: string; summary: string; source: string }

export const combinations: Combination[] = [
  {
    title: 'Export planner',
    summary: 'Picks a day, checks the hours, then lists what to prepare.',
    source: `<Card title="Export planner: fruit from Hyderabad">
  <Tabs>
    <Tab label="1. Pick a day">
      <DayFinder city="Hyderabad" maxRainChance={20} maxTemperature={30} />
    </Tab>
    <Tab label="2. Pick a time">
      <HourlyForecast city="Hyderabad" date="${dates[5]}" />
    </Tab>
    <Tab label="3. Get ready">
      <Checklist title="Before the truck leaves" items="Cooling checked, Covers packed, Papers signed" />
    </Tab>
  </Tabs>
</Card>`,
  },
  {
    title: 'Two cities, side by side',
    summary: 'Helps decide where a shipment should start.',
    source: `<Card title="Bangalore or Hyderabad?">
  <Row>
    <WeatherChart city="Bangalore" factor="rain-chance" />
    <WeatherChart city="Hyderabad" factor="rain-chance" />
  </Row>
  <Notice tone="info">Both cities get drier after a few days, so **waiting** helps either way.</Notice>
  <Options items="Plan from Bangalore, Plan from Hyderabad" />
</Card>`,
  },
  {
    title: 'Crew plan for a hot day',
    summary: 'Manpower advice that mixes a table with live weather.',
    source: `<Card title="Loading crew, Hyderabad">
  <HourlyForecast city="Hyderabad" date="${dates[5]}" />

  | Shift | Work | Why |
  |---|---|---|
  | 06:00 to 10:00 | Heavy loading | Coolest hours |
  | 12:00 to 16:00 | Paperwork, packing indoors | Hottest hours |

  <Checklist title="For the crew" items="Water at the dock, Shade for breaks, Shift times shared" />
</Card>`,
  },
]

export const compilerTests: { name: string; source: string }[] = [
  { name: 'Working reply', source: `Here is the chance of rain in Delhi.\n\n<WeatherChart city="Delhi" factor="rain-chance" />` },
  { name: 'Cut-off tag', source: `Here is the chart:\n\n<Card title="Delhi">\n  <WeatherChart city="Delhi" factor="rain-chance"` },
  { name: 'Unknown component', source: `The map is skipped, but this text stays.\n\n<MagicMap zoom={3} />\n\n<WeatherNow city="Delhi" />` },
  { name: 'City we do not cover', source: `I only cover three cities.\n\n<WeatherNow city="Mumbai" />` },
  { name: 'Harmful code', source: `The script never runs.\n\n<script>alert('hacked')</script>\n\n<WeatherNow city="Delhi" onClick={() => alert('hacked')} />` },
]
