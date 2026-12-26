import { factorNames } from '@/weather/factors'
import { cities, FORECAST_DAYS } from '@/weather/forecast'

/**
 * The catalogue: every tag the model may write, and the rules for each.
 * The compiler skips anything that is not listed here.
 */
export type AttributeRule = { description: string; required?: true } & (
  | { type: 'text' }
  | { type: 'date' }
  | { type: 'list' }
  | { type: 'number'; min: number; max: number }
  | { type: 'choice'; values: readonly string[] }
)

export type CatalogEntry = {
  group: 'Layout' | 'Weather' | 'Decisions'
  summary: string
  attributes: Record<string, AttributeRule>
  /** What may go between the opening and closing tag. A name means: only that tag. */
  contains: 'nothing' | 'anything' | 'Tab' | 'DayOption'
}

const city = {
  type: 'choice', values: cities, required: true, description: 'City to show',
} as const
const days = {
  type: 'number', min: 2, max: 14, description: `Number of days, ${FORECAST_DAYS} if left out`,
} as const
const factor = {
  type: 'choice', values: factorNames, required: true, description: 'Weather factor to show',
} as const

export const catalog = {
  Card: {
    group: 'Layout',
    summary: 'A titled box that groups related pieces.',
    attributes: { title: { type: 'text', required: true, description: 'Heading of the box' } },
    contains: 'anything',
  },
  Row: {
    group: 'Layout',
    summary: 'Places pieces side by side, and stacks them on a phone.',
    attributes: {},
    contains: 'anything',
  },
  Tabs: {
    group: 'Layout',
    summary: 'Lets the user switch between views.',
    attributes: {},
    contains: 'Tab',
  },
  Tab: {
    group: 'Layout',
    summary: 'One view inside Tabs.',
    attributes: { label: { type: 'text', required: true, description: 'Text on the tab' } },
    contains: 'anything',
  },
  WeatherNow: {
    group: 'Weather',
    summary: "Today's temperature, humidity and rain for a city.",
    attributes: { city },
    contains: 'nothing',
  },
  WeekForecast: {
    group: 'Weather',
    summary: 'Rain gauges for the coming days. Select a day to see its details.',
    attributes: { city, days },
    contains: 'nothing',
  },
  WeatherChart: {
    group: 'Weather',
    summary: 'One weather factor across the coming days.',
    attributes: { city, factor, days },
    contains: 'nothing',
  },
  HourlyForecast: {
    group: 'Weather',
    summary: 'Rain and temperature through one day, with a slider for the departure time.',
    attributes: { city, date: { type: 'date', required: true, description: 'Day to show' } },
    contains: 'nothing',
  },
  CityComparison: {
    group: 'Weather',
    summary: 'Compares one weather factor across the three cities, day by day.',
    attributes: { factor },
    contains: 'nothing',
  },
  DayOptions: {
    group: 'Decisions',
    summary: 'Compares possible days. The user can choose one.',
    attributes: { city },
    contains: 'DayOption',
  },
  DayOption: {
    group: 'Decisions',
    summary: "One day inside DayOptions, with the model's reason as its text.",
    attributes: {
      date: { type: 'date', required: true, description: 'Day being judged' },
      verdict: {
        type: 'choice', values: ['best', 'possible', 'avoid'], required: true,
        description: "The model's advice for this day",
      },
    },
    contains: 'anything',
  },
  DayFinder: {
    group: 'Decisions',
    summary: 'Sliders for the most rain and heat a load can take. Shows which days fit.',
    attributes: {
      city,
      maxRainChance: { type: 'number', min: 0, max: 100, description: 'Starting rain limit in %, 30 if left out' },
      maxTemperature: { type: 'number', min: 10, max: 45, description: 'Starting heat limit in °C, 35 if left out' },
    },
    contains: 'nothing',
  },
  Checklist: {
    group: 'Decisions',
    summary: 'Tasks the user can tick off.',
    attributes: {
      title: { type: 'text', required: true, description: 'Heading of the list' },
      items: { type: 'list', required: true, description: 'Tasks, separated by commas' },
    },
    contains: 'nothing',
  },
  Notice: {
    group: 'Decisions',
    summary: 'Makes a risk or a useful fact stand out.',
    attributes: {
      tone: { type: 'choice', values: ['info', 'warning'], required: true, description: 'How serious it is' },
    },
    contains: 'anything',
  },
  Options: {
    group: 'Decisions',
    summary: 'Reply buttons. Pressing one sends it as the next message.',
    attributes: { items: { type: 'list', required: true, description: 'Replies, separated by commas' } },
    contains: 'nothing',
  },
} as const satisfies Record<string, CatalogEntry>

export type ComponentName = keyof typeof catalog

export function isComponentName(name: string): name is ComponentName {
  return Object.hasOwn(catalog, name)
}

/** The tag that must surround this one, such as Tabs for Tab. */
export function containerOf(name: ComponentName): ComponentName | undefined {
  return (Object.keys(catalog) as ComponentName[]).find((other) => catalog[other].contains === name)
}
