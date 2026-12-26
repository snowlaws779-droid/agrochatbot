// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, test, vi } from 'vitest'
import { PreferredCities } from './context'
import { getForecast, type City } from './forecast'
import { WeatherUpdate } from './WeatherUpdate'
import { useLiveForecasts } from './useLiveForecasts'

test('refreshes selected cities and the active override without rewriting a saved forecast', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  const calls: string[] = []
  const report = (city: City) => ({
    ...getForecast(city), fetchedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 900000).toISOString(),
    current: { time: '2026-12-26T12:00', temperatureC: 28, humidityPercent: 40, rainChancePercent: 5, rainMm: 0 },
  })
  let fail = false
  vi.stubGlobal('fetch', async (url: string) => {
    const city = url.split('/').at(-1) as City
    calls.push(city)
    return fail ? Response.json({}, { status: 503 }) : Response.json(report(city))
  })
  const original = { Delhi: report('Delhi') }
  const saved = JSON.stringify(original)
  const host = document.createElement('div')
  const root = createRoot(host)
  function Screen() {
    const live = useLiveForecasts(original)
    return <WeatherUpdate original={original} live={live} />
  }
  const render = (selected: City[]) => act(async () => {
    root.render(<PreferredCities value={selected}><Screen /></PreferredCities>)
  })
  try {
    await render(['Hyderabad'])
    expect(calls).toEqual(['Hyderabad', 'Delhi'])
    expect(host.textContent).toBe('')
    await act(async () => { await vi.advanceTimersByTimeAsync(900100) })
    expect(calls).toEqual(['Hyderabad', 'Delhi', 'Hyderabad', 'Delhi'])
    expect(host.textContent).toContain('Updated Delhi forecast')
    expect(host.textContent).not.toContain('Hyderabad')
    expect(JSON.stringify(original)).toBe(saved)
    fail = true
    await act(async () => { await vi.advanceTimersByTimeAsync(900100) })
    expect(host.textContent).toContain('Update unavailable')
    fail = false
    await act(async () => { await vi.advanceTimersByTimeAsync(30100) })
    expect(host.textContent).toContain('Updated Delhi forecast')
    calls.length = 0
    await render(['Delhi'])
    expect(calls).toEqual(['Delhi'])
  } finally {
    await act(async () => root.unmount())
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})
