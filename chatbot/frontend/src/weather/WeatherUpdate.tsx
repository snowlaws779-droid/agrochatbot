import { WeatherNow, WeekForecast } from '@/catalog/components/weather'
import { ForecastContext, type Snapshots } from './context'
import type { LiveForecasts } from './useLiveForecasts'

// Never silently change the numbers underneath an earlier recommendation.
export function WeatherUpdate({ original, live }: { original: Snapshots; live: LiveForecasts }) {
  return Object.values(original).map(saved => {
    const city = saved.city
    const report = live[city]
    if (!report) return null
    if (typeof report === 'string') {
      if (Date.parse(saved.expiresAt ?? '') > Date.now()) return null
      return <p key={city} className="mt-2 text-sm text-muted-foreground" role="status">
        {city} · {report === 'loading' ? 'Checking for updates…' : 'Update unavailable. The forecast above is from the original reply.'}
      </p>
    }
    if (Date.parse(report.fetchedAt) <= Date.parse(saved.fetchedAt)) return null
    return <details key={city} className="mt-3 text-sm">
      <summary className="cursor-pointer font-medium text-primary">
        Updated {city} forecast · {report.current.time.slice(11)} IST · {report.current.temperatureC}°C
      </summary>
      <p className="my-2 text-muted-foreground">The answer above uses the earlier forecast. These are the latest Open-Meteo figures.</p>
      <ForecastContext value={() => report}>
        <div className="space-y-3">
          <WeatherNow city={city} />
          <WeekForecast key={report.days[0].date} city={city} days={14} />
        </div>
      </ForecastContext>
    </details>
  })
}
