import { useContext, useEffect, useState } from 'react'
import { request } from '@/chat/api'
import { PreferredCities, type Snapshots } from './context'
import { cities, type City } from './forecast'

type Report = NonNullable<Snapshots[City]>
export type LiveForecasts = Partial<Record<City, Report | 'loading' | 'unavailable'>>

export function useLiveForecasts(active?: Snapshots) {
  const preferred = useContext(PreferredCities)
  const [live, setLive] = useState<LiveForecasts>({})
  // Only subscribe to saved cities and any one-off cities in the active forecast.
  const key = cities.filter(city => preferred.includes(city) || active?.[city]).join(',')
  useEffect(() => {
    const selected = new Set(key.split(','))
    const subscriptions = cities.filter(city => selected.has(city)).map(city => {
      const controller = new AbortController()
      let timer: number
      let pending = false
      let due = 0
      function publish(value: LiveForecasts[City]) {
        setLive(previous => ({ ...previous, [city]: value }))
      }
      async function refresh() {
        if (pending || document.hidden || Date.now() < due) return
        window.clearTimeout(timer)
        pending = true
        publish('loading')
        try {
          const report = await request<Report>('/weather/' + city, undefined, {
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]),
            cache: 'no-store',
          })
          if (controller.signal.aborted) return
          const expiry = Date.parse(report.expiresAt ?? '')
          if (report.city !== city || !Number.isFinite(expiry) || expiry <= Date.now()) throw new Error('Expired forecast')
          due = expiry
          publish(report)
        } catch {
          if (controller.signal.aborted) return
          due = Date.now() + 30000
          publish('unavailable')
        } finally {
          pending = false
        }
        timer = window.setTimeout(refresh, Math.max(1000, due - Date.now() + 100))
      }
      void refresh()
      document.addEventListener('visibilitychange', refresh)
      window.addEventListener('focus', refresh)
      return () => {
        controller.abort()
        window.clearTimeout(timer)
        document.removeEventListener('visibilitychange', refresh)
        window.removeEventListener('focus', refresh)
      }
    })
    return () => subscriptions.forEach(stop => stop())
  }, [key])
  return live
}
