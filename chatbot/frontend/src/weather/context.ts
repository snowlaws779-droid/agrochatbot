import { createContext } from 'react'
import { type City, type Forecast, type Hour, getForecast } from './forecast'

export type Snapshots = Partial<Record<City, Forecast & {
  fetchedAt: string
  expiresAt?: string
  current: Omit<Hour, 'hour'> & { time: string }
}>>

export const PreferredCities = createContext<City[]>([])

// Only the catalogue and explicit offline demo use the example week.
export const ForecastContext = createContext<(city: City) => Forecast>(getForecast)
