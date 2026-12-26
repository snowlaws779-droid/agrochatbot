/** Shared forecast types and fictional examples for the offline demo and catalogue. */
export const cities = ['Bangalore', 'Hyderabad', 'Delhi'] as const
export type City = (typeof cities)[number]

export type Hour = {
  hour: number
  temperatureC: number
  humidityPercent: number
  rainChancePercent: number
  rainMm: number
}

export type Day = {
  /** Local date, written as 2026-12-31. */
  date: string
  minTemperatureC: number
  maxTemperatureC: number
  humidityPercent: number
  rainChancePercent: number
  rainMm: number
  hours: Hour[]
}

export type Forecast = { city: City; days: Day[]; current?: Omit<Hour, 'hour'> & { time: string } }

export const FORECAST_DAYS = 7

type SampleDay = {
  min: number
  max: number
  humidity: number
  rainChance: number
  rainMm: number
  rainPeakHour: number
}

const sampleWeek = (rows: [number, number, number, number, number, number][]): SampleDay[] =>
  rows.map(([min, max, humidity, rainChance, rainMm, rainPeakHour]) => ({
    min, max, humidity, rainChance, rainMm, rainPeakHour,
  }))

// Columns: lowest °C, highest °C, humidity %, chance of rain %, rain in mm, hour when rain peaks.
const sampleWeeks: Record<City, SampleDay[]> = {
  Bangalore: sampleWeek([
    [17, 26, 68, 35, 3, 17],
    [17, 25, 74, 60, 9, 16],
    [18, 24, 80, 75, 16, 15],
    [17, 25, 72, 45, 5, 17],
    [16, 27, 60, 15, 0.5, 18],
    [16, 28, 55, 5, 0, 16],
    [17, 28, 58, 20, 1, 17],
  ]),
  Hyderabad: sampleWeek([
    [18, 29, 62, 40, 4, 18],
    [19, 28, 70, 70, 14, 17],
    [19, 27, 76, 80, 21, 16],
    [18, 28, 66, 50, 6, 18],
    [17, 29, 52, 10, 0, 17],
    [16, 30, 48, 5, 0, 16],
    [17, 30, 50, 15, 0.5, 18],
  ]),
  Delhi: sampleWeek([
    [8, 21, 78, 5, 0, 14],
    [7, 20, 82, 10, 0, 15],
    [9, 19, 86, 45, 4, 11],
    [10, 18, 88, 65, 10, 10],
    [8, 19, 80, 30, 2, 9],
    [6, 20, 74, 5, 0, 14],
    [6, 21, 72, 5, 0, 14],
  ]),
}

const COOLEST_HOUR = 5
const HOTTEST_HOUR = 15
const RAIN_SPREAD_HOURS = 3.5

export function getForecast(city: City, today = new Date()): Forecast {
  return {
    city,
    days: sampleWeeks[city].map((sample, offset) => ({
      date: isoDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset)),
      minTemperatureC: sample.min,
      maxTemperatureC: sample.max,
      humidityPercent: sample.humidity,
      rainChancePercent: sample.rainChance,
      rainMm: sample.rainMm,
      hours: sampleHours(sample),
    })),
  }
}

export function findDay(forecast: Forecast, date: string): Day | undefined {
  return forecast.days.find((day) => day.date === date)
}

/** "Thu 31 Dec" */
export function shortDate(date: string): string {
  return formatDate(date, { weekday: 'short', day: 'numeric', month: 'short' })
}

/** "Thursday 31 December" */
export function longDate(date: string): string {
  return formatDate(date, { weekday: 'long', day: 'numeric', month: 'long' })
}

export function weekday(date: string): string {
  return formatDate(date, { weekday: 'short' })
}

/** "06:00" */
export function clockTime(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00`
}

function formatDate(date: string, format: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat('en-GB', format).format(new Date(`${date}T00:00`)).replace(',', '')
}

function isoDate(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

function sampleHours(sample: SampleDay): Hour[] {
  const rainShares = Array.from({ length: 24 }, (_, hour) =>
    Math.exp(-(((hour - sample.rainPeakHour) / RAIN_SPREAD_HOURS) ** 2)),
  )
  const totalShare = rainShares.reduce((sum, share) => sum + share, 0)

  return rainShares.map((rainShare, hour) => {
    const warmth = warmthAt(hour)
    return {
      hour,
      temperatureC: Math.round(sample.min + (sample.max - sample.min) * warmth),
      humidityPercent: Math.min(100, Math.round(sample.humidity + 12 - 24 * warmth)),
      rainChancePercent: Math.round(sample.rainChance * rainShare),
      rainMm: Math.round((sample.rainMm * rainShare * 10) / totalShare) / 10,
    }
  })
}

/** 0 at the coolest hour of the day, 1 at the hottest. */
function warmthAt(hour: number): number {
  const warmingHours = HOTTEST_HOUR - COOLEST_HOUR
  const hoursSinceCoolest = (hour - COOLEST_HOUR + 24) % 24
  const progress =
    hoursSinceCoolest <= warmingHours
      ? hoursSinceCoolest / warmingHours
      : 1 - (hoursSinceCoolest - warmingHours) / (24 - warmingHours)
  return (1 - Math.cos(Math.PI * progress)) / 2
}
