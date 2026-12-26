import { ForecastContext } from '@/weather/context'
import { useContext, useState } from 'react'
import { Check, CircleAlert, CircleCheck, CircleX, Info, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Slider } from '@/components/ui/slider'
import { cn } from '@/lib/utils'
import { findDay, longDate, weekday, type Day } from '@/weather/forecast'
import type { PropsOf } from '../componentProps'
import { useSendReply } from '../replyActions'
import { Panel } from './Panel'

const verdicts = {
  best: { label: 'Best', icon: CircleCheck, className: 'text-primary' },
  possible: { label: 'Possible', icon: CircleAlert, className: 'text-warning' },
  avoid: { label: 'Avoid', icon: CircleX, className: 'text-destructive' },
}

export function DayOptions({ city, parts }: PropsOf<'DayOptions'>) {
  const send = useSendReply()
  const forecast = useContext(ForecastContext)(city)

  return (
    <Panel title={`Days to consider from ${city}`}>
      <ul className="divide-y">
        {parts.map(({ attributes: { date, verdict }, content }) => {
          const { label, icon: Icon, className } = verdicts[verdict]
          const day = findDay(forecast, date)
          if (!day) return (
            <li key={date} className="py-4 text-sm text-muted-foreground">
              {longDate(date)} · No forecast for this day yet
            </li>
          )
          return (
            <li key={date} className="flex flex-wrap items-start gap-x-4 gap-y-3 py-4 first:pt-0 last:pb-0">
              <div className="min-w-52 flex-1 space-y-1">
                <p className="flex flex-wrap items-center gap-x-3 font-semibold">
                  {longDate(date)}
                  <span className={cn('flex items-center gap-1 text-sm', className)}>
                    <Icon className="size-4" aria-hidden="true" />
                    {label}
                  </span>
                </p>
                <p className="text-sm text-muted-foreground">
                  {describeDay(day)}
                </p>
                {content}
              </div>
              {verdict !== 'avoid' && (
                <Button
                  className="h-10 px-4"
                  variant={verdict === 'best' ? 'default' : 'outline'}
                  disabled={!send}
                  onClick={() => send?.(`Choose ${longDate(date)}`)}
                >
                  Choose {weekday(date)}
                </Button>
              )}
            </li>
          )
        })}
      </ul>
    </Panel>
  )
}

export function DayFinder({ city, maxRainChance = 30, maxTemperature = 35 }: PropsOf<'DayFinder'>) {
  const [rainLimit, setRainLimit] = useState(maxRainChance)
  const [heatLimit, setHeatLimit] = useState(maxTemperature)
  const fits = (day: Day) => day.rainChancePercent <= rainLimit && day.maxTemperatureC <= heatLimit
  const { days } = useContext(ForecastContext)(city)
  const fittingCount = days.filter(fits).length

  return (
    <Panel title={`Find a day that fits, from ${city}`} note={`${fittingCount} of ${days.length} days fit`}>
      <div className="grid gap-5 sm:grid-cols-2">
        <LimitSlider label="Peak precipitation chance" unit="%" min={0} max={100} value={rainLimit} onChange={setRainLimit} />
        <LimitSlider label="Most heat you accept" unit="°C" min={10} max={45} value={heatLimit} onChange={setHeatLimit} />
      </div>
      <ul className="mt-5 grid grid-cols-7 gap-1.5">
        {days.map((day) => {
          const isFit = fits(day)
          const Icon = isFit ? Check : X
          return (
            <li
              key={day.date}
              className={cn(
                'flex flex-col items-center gap-1 rounded-lg border py-2 text-sm transition-colors',
                isFit ? 'border-primary bg-primary text-primary-foreground' : 'text-muted-foreground',
              )}
            >
              {weekday(day.date)} {day.date.slice(-2)}
              <Icon className="size-4" aria-label={isFit ? 'fits' : 'does not fit'} />
              <span className="text-xs tabular-nums">{day.rainChancePercent}%</span>
              <span className="text-xs tabular-nums">{day.maxTemperatureC}°C</span>
            </li>
          )
        })}
      </ul>
    </Panel>
  )
}

export function Checklist({ title, items }: PropsOf<'Checklist'>) {
  const [doneItems, setDoneItems] = useState<string[]>([])
  const toggle = (item: string) =>
    setDoneItems((done) => (done.includes(item) ? done.filter((other) => other !== item) : [...done, item]))

  return (
    <Panel title={title} note={`${doneItems.length} of ${items.length} done`}>
      <ul>
        {items.map((item) => (
          <li key={item}>
            <label className="flex cursor-pointer items-center gap-3 py-2">
              <Checkbox checked={doneItems.includes(item)} onCheckedChange={() => toggle(item)} />
              <span className={cn(doneItems.includes(item) && 'text-muted-foreground line-through')}>{item}</span>
            </label>
          </li>
        ))}
      </ul>
    </Panel>
  )
}

export function Notice({ tone, children }: PropsOf<'Notice'>) {
  const isWarning = tone === 'warning'
  const Icon = isWarning ? CircleAlert : Info
  return (
    <aside className={cn('flex gap-3 rounded-xl px-4 py-3', isWarning ? 'bg-warning-surface' : 'bg-secondary')}>
      <Icon
        className={cn('mt-1 size-4 shrink-0', isWarning ? 'text-warning' : 'text-primary')}
        aria-label={isWarning ? 'Warning' : 'Note'}
      />
      <div className="min-w-0 space-y-3">{children}</div>
    </aside>
  )
}

export function Options({ items }: PropsOf<'Options'>) {
  const send = useSendReply()
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Suggested replies">
      {items.map((item) => (
        <Button key={item} variant="outline" className="h-10 bg-card px-4 text-base" disabled={!send} onClick={() => send?.(item)}>
          {item}
        </Button>
      ))}
    </div>
  )
}

type LimitSliderProps = {
  label: string
  unit: string
  min: number
  max: number
  value: number
  onChange: (value: number) => void
}

function LimitSlider({ label, unit, min, max, value, onChange }: LimitSliderProps) {
  return (
    <div>
      <p className="mb-2 flex justify-between text-sm">
        {label}
        <strong className="font-semibold tabular-nums">{value}{unit}</strong>
      </p>
      <Slider
        aria-label={label}
        className="py-2"
        min={min}
        max={max}
        value={[value]}
        onValueChange={([newValue]) => onChange(newValue)}
      />
    </div>
  )
}

function describeDay(day: Day): string {
  return `${day.rainChancePercent}% peak precipitation chance, ${day.rainMm} mm, up to ${day.maxTemperatureC}°C, ${day.humidityPercent}% humidity`
}
