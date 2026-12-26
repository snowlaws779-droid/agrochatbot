import { ForecastContext } from '@/weather/context'
import { useContext, useState } from 'react'
import { Slider } from '@/components/ui/slider'
import { cn } from '@/lib/utils'
import { factors } from '@/weather/factors'
import {
  cities, clockTime, findDay, FORECAST_DAYS, longDate, shortDate, weekday, type Day,
} from '@/weather/forecast'
import type { PropsOf } from '../componentProps'
import { ColumnChart } from './ColumnChart'
import { Panel } from './Panel'

const DEFAULT_DEPARTURE_HOUR = 6

export function WeatherNow({ city }: PropsOf<'WeatherNow'>) {
  const {days: [today], current} = useContext(ForecastContext)(city)
  return (
    <Panel title={`${city} today`} note={shortDate(today.date)}>
      {current && <p className="mb-3">At {current.time.slice(11)} IST · {current.temperatureC}°C · {current.humidityPercent}% humidity · {current.rainChancePercent}% precipitation chance · {current.rainMm} mm over 15 minutes</p>}
      <DayFigures day={today} />
    </Panel>
  )
}

export function WeekForecast({ city, days = FORECAST_DAYS }: PropsOf<'WeekForecast'>) {
  const shownDays = useContext(ForecastContext)(city).days.slice(0, days)
  const [selectedIndex, setSelectedIndex] = useState(0)
  const selected = shownDays[selectedIndex] ?? shownDays[0]

  return (
    <Panel title={`${city}, next ${shownDays.length} days`} note="Peak precipitation chance">
      <div className="grid grid-cols-7 gap-1">
        {shownDays.map((day, index) => (
          <RainGauge
            key={day.date}
            day={day}
            isSelected={day === selected}
            onSelect={() => setSelectedIndex(index)}
          />
        ))}
      </div>
      <div className="mt-4 border-t pt-4">
        <p className="mb-3 font-medium">{longDate(selected.date)}</p>
        <DayFigures day={selected} />
      </div>
    </Panel>
  )
}

export function WeatherChart({ city, factor, days = FORECAST_DAYS }: PropsOf<'WeatherChart'>) {
  const { label, unit, color, usualMaximum, valueOf, hourlyField, hourlyLabel } = factors[factor]
  const shown = useContext(ForecastContext)(city).days.slice(0, days)
  const [hour, setHour] = useState(-1)
  const hourly = hour >= 0 && shown.every(day => day.hours[hour])
  const columns = shown.map(day => ({
    name: days > 7 ? day.date.slice(-2) : weekday(day.date),
    fullName: shortDate(day.date),
    value: hourly ? day.hours[hour][hourlyField] : valueOf(day),
  }))

  return (
    <Panel title={city}>
      <ColumnChart title={hourly ? hourlyLabel : label} columns={columns} unit={unit} color={color} maximum={usualMaximum} />
      {shown.length > 1 && shown.every(day => day.hours.length === 24) && (
        <label className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-sm">
          Compare the same hour each day (IST)
          <select className="rounded-md border bg-background px-2 py-1" value={hour}
            onChange={event => setHour(Number(event.target.value))}>
            <option value={-1}>Daily summary</option>
            {shown[0].hours.map(({ hour }) => <option key={hour} value={hour}>{clockTime(hour)}</option>)}
          </select>
        </label>
      )}
    </Panel>
  )
}

export function HourlyForecast({ city, date }: PropsOf<'HourlyForecast'>) {
  const [departureHour, setDepartureHour] = useState(DEFAULT_DEPARTURE_HOUR)
  const day = findDay(useContext(ForecastContext)(city), date)
  if (!day) return <NoForecast city={city} date={date} />

  const departure = day.hours[departureHour]
  const columnsOf = (valueOf: (hour: Day['hours'][number]) => number) =>
    day.hours.map((hour) => ({
      name: String(hour.hour).padStart(2, '0'),
      fullName: clockTime(hour.hour),
      value: valueOf(hour),
    }))

  return (
    <Panel title={`${city}, hour by hour`} note={longDate(date)}>
      <div className="grid gap-6 sm:grid-cols-2">
        <ColumnChart
          title="Hourly precipitation chance"
          columns={columnsOf((hour) => hour.rainChancePercent)}
          unit="%"
          color={factors['rain-chance'].color}
          maximum={factors['rain-chance'].usualMaximum}
          nameEvery={6}
          selectedIndex={departureHour}
        />
        <ColumnChart
          title="Temperature"
          columns={columnsOf((hour) => hour.temperatureC)}
          unit="°C"
          color={factors.temperature.color}
          maximum={factors.temperature.usualMaximum}
          nameEvery={6}
          selectedIndex={departureHour}
        />
      </div>
      <div className="mt-5 border-t pt-4">
        <p className="mb-3">
          Leaving at <strong className="font-semibold">{clockTime(departureHour)}</strong>:{' '}
          {departure.rainChancePercent}% precipitation chance, {departure.temperatureC}°C, {departure.humidityPercent}% humidity, {departure.rainMm} mm in the preceding hour
        </p>
        <Slider
          aria-label="Departure hour"
          className="py-2"
          min={0}
          max={23}
          value={[departureHour]}
          onValueChange={([hour]) => setDepartureHour(hour)}
        />
      </div>
    </Panel>
  )
}

export function CityComparison({ factor }: PropsOf<'CityComparison'>) {
  const [dayIndex, setDayIndex] = useState(0)
  const { label, unit, color, usualMaximum, valueOf } = factors[factor]
  const lookup = useContext(ForecastContext)
  const forecasts = cities.map(lookup)
  const dates = forecasts[0].days.map((day) => day.date)
  const top = Math.max(usualMaximum, ...forecasts.flatMap((forecast) => forecast.days.map(valueOf)))

  return (
    <Panel title={`${label} by city`} note={longDate(dates[dayIndex])}>
      <div className="mb-4 grid grid-cols-7 gap-1" role="group" aria-label="Day">
        {dates.map((date, index) => (
          <button
            key={date}
            type="button"
            aria-label={longDate(date)}
            aria-pressed={index === dayIndex}
            onClick={() => setDayIndex(index)}
            className={cn(
              'h-9 flex-1 rounded-md text-sm transition-colors hover:bg-secondary',
              index === dayIndex && 'bg-primary text-primary-foreground hover:bg-primary',
            )}
          >
            {shortDate(date).split(" ").slice(0, 2).join(" ")}
          </button>
        ))}
      </div>
      <dl className="space-y-3">
        {forecasts.map((forecast) => {
          const value = valueOf(forecast.days[dayIndex])
          return (
            <div key={forecast.city} className="grid grid-cols-[6rem_1fr_4rem] items-center gap-3">
              <dt>{forecast.city}</dt>
              <dd className="contents">
                <span className="h-4" aria-hidden="true">
                  <span
                    className="block h-full rounded-r-[4px] transition-[width] duration-300"
                    style={{ width: `${(value / top) * 100}%`, background: color }}
                  />
                </span>
                <span className="text-right font-semibold tabular-nums">{value}{unit}</span>
              </dd>
            </div>
          )
        })}
      </dl>
    </Panel>
  )
}

function RainGauge({ day, isSelected, onSelect }: { day: Day; isSelected: boolean; onSelect: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={isSelected}
      aria-label={`${longDate(day.date)}, ${day.rainChancePercent}% precipitation chance`}
      onClick={onSelect}
      className={cn(
        'flex min-w-0 flex-1 flex-col items-center gap-2 rounded-lg py-2 transition-colors hover:bg-muted',
        isSelected && 'bg-secondary hover:bg-secondary',
      )}
    >
      <span className={cn('text-sm', isSelected && 'font-semibold')}>{weekday(day.date)} {day.date.slice(-2)}</span>
      <span className="relative h-24 w-7 overflow-hidden rounded-b-full rounded-t-sm border border-input bg-card">
        <span
          className="absolute inset-x-0 bottom-0 bg-rain transition-[height] duration-500"
          style={{ height: `${day.rainChancePercent}%` }}
        />
        {[25, 50, 75].map((level) => (
          <span key={level} className="absolute left-0 w-1.5 border-t border-muted-foreground/60" style={{ bottom: `${level}%` }} />
        ))}
      </span>
      <span className="text-sm tabular-nums">{day.rainChancePercent}%</span>
    </button>
  )
}

function DayFigures({ day }: { day: Day }) {
  const figures = [
    { label: 'Temperature', value: `${day.minTemperatureC} to ${day.maxTemperatureC}°C` },
    { label: 'Mean humidity', value: `${day.humidityPercent}%` },
    { label: 'Peak precipitation chance', value: `${day.rainChancePercent}%` },
    { label: 'Amount of rain', value: `${day.rainMm} mm` },
  ]
  return (
    <dl className="grid grid-cols-2 gap-x-3 @md:grid-cols-4 gap-y-3">
      {figures.map((figure) => (
        <div key={figure.label}>
          <dt className="text-sm text-muted-foreground">{figure.label}</dt>
          <dd className="text-lg font-semibold">{figure.value}</dd>
        </div>
      ))}
    </dl>
  )
}

function NoForecast({ city, date }: { city: string; date: string }) {
  return (
    <Panel title={`${city}, ${longDate(date)}`}>
      <p className="text-muted-foreground">This date is outside the available forecast.</p>
    </Panel>
  )
}
