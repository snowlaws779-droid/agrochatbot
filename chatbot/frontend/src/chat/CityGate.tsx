import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { Check, MapPin } from 'lucide-react'
import { UserButton } from '@clerk/react'
import { Button } from '@/components/ui/button'
import { cities, type City } from '@/weather/forecast'
import { PreferredCities } from '@/weather/context'
import { request, SessionError, type Token } from './api'

type Selection = { user_cities: City[] }
const CityContext = createContext<{ saved: City[]; save: (next: City[]) => Promise<void> } | null>(null)

export function CityGate({ token, children }: { token: Token; children: ReactNode }) {
  const [saved, setSaved] = useState<City[]>()
  const [failed, setFailed] = useState(false)
  const [attempt, retry] = useState(0)
  useEffect(() => {
    let active = true
    request<Selection>('/preferences/cities', token)
      .then(data => { if (active) setSaved(data.user_cities) })
      .catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [token, attempt])

  async function save(next: City[]) {
    const data = await request<Selection>('/preferences/cities', token, {
      method: 'PUT', body: JSON.stringify({ user_cities: next }),
    })
    setSaved(data.user_cities)
  }

  if (saved?.length) return <CityContext value={{ saved, save }}>
    <PreferredCities value={saved}>{children}</PreferredCities>
  </CityContext>
  return <main className="grid min-h-dvh place-items-center px-4 py-8">
    <section className="w-full max-w-md rounded-2xl border bg-card p-6 shadow-sm sm:p-8">
      <header className="mb-7 flex items-center justify-between font-semibold text-primary">AgroChatbot<UserButton /></header>
      {failed ? <div role="alert">
        <p>We couldn’t load your preferred cities.</p>
        <Button className="mt-4" onClick={() => { setFailed(false); retry(n => n + 1) }}>Try again</Button>
      </div> : saved ? <>
        <h1 className="text-2xl font-semibold tracking-tight">Where do you work?</h1>
        <p className="mb-5 mt-2 text-sm leading-relaxed text-muted-foreground">Choose one to three cities for your forecasts. You can ask about another city at any time or change your choices in Settings.</p>
        <CityPicker saved={saved} save={save} />
      </> : <p role="status">Loading your cities…</p>}
    </section>
  </main>
}

export function CitySettings() {
  const selection = useContext(CityContext)
  if (!selection) return null
  return <section className="my-3 border-y py-5">
    <h3 className="text-base font-semibold">Preferred cities</h3>
    <p className="mb-3 mt-1 text-muted-foreground">Choose one to three cities. These defaults apply across your account.</p>
    <CityPicker key={selection.saved.join()} {...selection} />
  </section>
}

function CityPicker({ saved, save }: { saved: City[]; save: (next: City[]) => Promise<void> }) {
  const [selected, setSelected] = useState(saved)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const changed = saved.length !== selected.length || saved.some(city => !selected.includes(city))
  return <form onSubmit={async event => {
    event.preventDefault()
    if (busy || !selected.length || !changed) return
    setBusy(true)
    setError('')
    try {
      await save(selected)
    } catch (cause) {
      if (cause instanceof SessionError) setError('Please sign in again to save your cities.')
      else if (cause instanceof TypeError) setError('Couldn’t reach the server. Check your connection and reload the page.')
      else setError('Couldn’t save your cities. Try again.')
    } finally {
      setBusy(false)
    }
  }}>
    <fieldset className="space-y-2" disabled={busy}>
      <legend className="sr-only">Preferred cities</legend>
      {cities.map(city => {
        const checked = selected.includes(city)
        return <label key={city} className="flex cursor-pointer items-center gap-3 rounded-xl border p-3 font-medium hover:bg-accent has-checked:border-primary has-checked:bg-secondary has-focus-visible:ring-2 has-focus-visible:ring-ring">
          <input className="sr-only" type="checkbox" checked={checked}
            onChange={() => setSelected(checked ? selected.filter(c => c !== city) : [...selected, city])} />
          <MapPin className="size-4 text-primary" aria-hidden />{city}
          <span className="ml-auto grid size-5 place-items-center rounded-md border border-input bg-card">
            {checked && <Check className="size-5 rounded-md bg-primary p-0.5 text-primary-foreground" aria-hidden />}
          </span>
        </label>
      })}
    </fieldset>
    {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
    <Button className="mt-4 h-10 w-full" disabled={busy || !changed || !selected.length}>
      {busy ? 'Saving…' : !saved.length ? 'Continue' : changed ? 'Save cities' : 'Cities saved'}
    </Button>
  </form>
}
