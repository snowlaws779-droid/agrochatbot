import type { Day, Hour } from './forecast'

/** The weather factors the bot reports, and how each one is read and drawn. */
export const factorNames = ['temperature', 'humidity', 'rain-chance', 'rain-amount'] as const
export type FactorName = (typeof factorNames)[number]

type Factor = {
  label: string
  hourlyField: keyof Hour
  hourlyLabel: string
  unit: string
  color: string
  /** Top of the chart. Charts grow past it if a value is higher. */
  usualMaximum: number
  valueOf: (day: Day) => number
}

export const factors: Record<FactorName, Factor> = {
  temperature: {
    hourlyField: 'temperatureC',
    hourlyLabel: 'Temperature',
    label: 'Highest temperature',
    unit: '°C',
    color: 'var(--temperature)',
    usualMaximum: 40,
    valueOf: (day) => day.maxTemperatureC,
  },
  humidity: {
    hourlyField: 'humidityPercent',
    hourlyLabel: 'Humidity',
    label: 'Mean humidity',
    unit: '%',
    color: 'var(--humidity)',
    usualMaximum: 100,
    valueOf: (day) => day.humidityPercent,
  },
  'rain-chance': {
    hourlyField: 'rainChancePercent',
    hourlyLabel: 'Precipitation chance',
    label: 'Peak hourly precipitation chance',
    unit: '%',
    color: 'var(--rain)',
    usualMaximum: 100,
    valueOf: (day) => day.rainChancePercent,
  },
  'rain-amount': {
    hourlyField: 'rainMm',
    hourlyLabel: 'Rain in the preceding hour',
    label: 'Amount of rain',
    unit: ' mm',
    color: 'var(--rain)',
    usualMaximum: 25,
    valueOf: (day) => day.rainMm,
  },
}
