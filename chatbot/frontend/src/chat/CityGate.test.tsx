// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, test, vi } from 'vitest'
import { CityGate, CitySettings } from './CityGate'

vi.mock('@clerk/react', () => ({ UserButton: () => null }))

test('onboarding, failed save, settings changes and returning sign-in', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  let saved: string[] = []
  let failure = 503
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    expect(url).toMatch(/preferences\/cities$/)
    expect((options.headers as Headers).get('Authorization')).toBe('Bearer test')
    if (options.method === 'PUT') {
      if (failure === -1) throw new TypeError('Failed to fetch')
      if (failure) return Response.json({}, { status: failure })
      saved = JSON.parse(String(options.body)).user_cities
    }
    return Response.json({ user_cities: saved })
  })
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  const render = (key: string) => act(async () => {
    root.render(<CityGate key={key} token={async () => 'test'}><CitySettings /></CityGate>)
  })
  const button = () => host.querySelector('button')!
  const click = (element: HTMLElement) => act(async () => { element.click() })
  const toggle = (city: string) => click(Array.from(host.querySelectorAll('label')).find(l => l.textContent === city)!)
  try {
    await render('first')
    expect(button().disabled).toBe(true)
    await toggle('Delhi')
    await click(button())
    expect(host.querySelector('[role=alert]')?.textContent).toContain('Try again')
    failure = 401
    await click(button())
    expect(host.querySelector('[role=alert]')?.textContent).toContain('sign in again')
    failure = -1
    await click(button())
    expect(host.querySelector('[role=alert]')?.textContent).toContain('reload')
    expect(host.querySelectorAll('input:checked')).toHaveLength(1)
    failure = 0
    await click(button())
    expect(saved).toEqual(['Delhi'])
    expect(button().textContent).toBe('Cities saved')
    await toggle('Delhi')
    expect(button().disabled).toBe(true)
    await toggle('Bangalore')
    await toggle('Hyderabad')
    await click(button())
    expect(saved).toEqual(['Bangalore', 'Hyderabad'])
    await render('returning')
    expect(host.querySelector('h1')).toBeNull()
    expect(host.querySelectorAll('input:checked')).toHaveLength(2)
  } finally {
    await act(async () => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  }
})
