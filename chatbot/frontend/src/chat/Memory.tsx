import { useEffect, useState } from 'react'
import { Settings2, Trash2 } from 'lucide-react'
import { UserButton } from '@clerk/react'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { request, type Token } from './api'
import { CitySettings } from './CityGate'

type Note = { id: string; text: string }
export type Preferences = { suggestions: boolean; auto_memory: boolean }
export type SettingsProps = {
  token?: Token
  preferences: Preferences
  update: (next: Preferences) => void
  revision: number
}

export function Settings({ token, preferences, update, revision }: SettingsProps) {
  function toggle(key: keyof Preferences, title: string, detail: string) {
    return <label className="flex cursor-pointer items-start justify-between gap-4 py-3">
      <span><span className="block text-base font-medium">{title}</span>
        <span className="mt-1 block leading-relaxed text-muted-foreground">{detail}</span>
      </span>
      <input type="checkbox" role="switch" checked={preferences[key]} aria-label={title}
        onChange={e => update({ ...preferences, [key]: e.target.checked })}
        className="mt-1 h-6 w-10 shrink-0 cursor-pointer appearance-none rounded-full bg-muted-foreground p-1 before:block before:size-4 before:rounded-full before:bg-white checked:bg-primary checked:before:translate-x-4 focus-visible:outline-2 focus-visible:outline-ring" />
    </label>
  }
  return <div className="flex items-center justify-between border-t px-1 pt-3">
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="ghost" className="gap-2"><Settings2 size={16} />Settings</Button>
      </SheetTrigger>
      <SheetContent className="gap-0 overflow-y-auto px-6 py-5 data-[side=right]:w-full data-[side=right]:sm:max-w-md">
        <SheetTitle className="text-xl">Settings</SheetTitle>
        <SheetDescription className="mb-3 mt-1">These switches apply on this device.</SheetDescription>
        <CitySettings />
        {toggle('suggestions', 'Prompt suggestions', 'Show a follow-up after a reply. Press Tab to send it or Esc to dismiss it.')}
        {token && <section className="mt-3 border-t pt-5">
          <h3 className="text-lg font-semibold">Long-term memory</h3>
          {toggle('auto_memory', 'Use memory', 'Remember recurring work preferences across chats. When off, the chatbot won’t read or save memories.')}
          <p className="leading-relaxed text-muted-foreground">Saved memories stay here until you remove them. Your chat history and preferred cities are separate.</p>
          <Memory token={token} revision={revision} />
        </section>}
      </SheetContent>
    </Sheet>
    {token && <UserButton />}
  </div>
}

function Memory({ token, revision }: { token: Token; revision: number }) {
  const [notes, setNotes] = useState<Note[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let active = true
    request<Note[]>('/memories', token).then(data => { if (active) setNotes(data) })
      .catch(() => { if (active) setError('Could not load preferences.') })
    return () => { active = false }
  }, [token, revision])

  async function forget(id: string) {
    setBusy(true)
    setError('')
    try {
      const data = await request<Note[]>('/memories/' + id, token, { method: 'DELETE' })
      setNotes(data)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save changes.')
    } finally { setBusy(false) }
  }

  return <div className="mt-2">
    {error && <p role="alert" className="mt-2 text-destructive">{error}</p>}
    <h4 className="mt-6 border-b pb-2 font-medium">Saved memories ({notes.length}/10)</h4>
    {notes.map(note => <div key={note.id} className="flex items-center justify-between gap-2 border-b py-3">
      <p className="min-w-0 break-words leading-relaxed">{note.text}</p>
      <Button size="icon" variant="ghost" aria-label={'Forget ' + note.text} title="Forget" disabled={busy} onClick={() => forget(note.id)}><Trash2 size={16} /></Button>
    </div>)}
  </div>
}
