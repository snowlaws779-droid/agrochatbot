import { useEffect, useState } from 'react'
import { Check, LayoutGrid, Menu, Pencil, Plus, X } from 'lucide-react'
import { CatalogPage } from '@/catalog/CatalogPage'
import type { Token } from './chat/api'
import { UsageStatus } from './chat/Usage'
import { useUsage } from './chat/useUsage'
import { Settings, type Preferences, type SettingsProps } from './chat/Memory'
import { ChatScreen } from '@/chat/ChatScreen'
import { useChats, type Chat } from '@/chat/useChats'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { cn } from '@/lib/utils'

const CATALOG_HASH = '#catalogue'

export default function App({ token, userId }: { token?: Token; userId?: string }) {
  const key = 'agro.settings.' + (userId ?? 'preview')
  const [preferences, setPreferences] = useState<Preferences>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? '{}')
      return { suggestions: saved.suggestions !== false, auto_memory: saved.auto_memory !== false }
    } catch { return { suggestions: true, auto_memory: true } }
  })
  function update(next: Preferences) {
    setPreferences(next)
    try { localStorage.setItem(key, JSON.stringify(next)) } catch { /* Session only. */ }
  }
  const hash = useHash()
  const isCatalogOpen = import.meta.env.DEV && hash === CATALOG_HASH
  const { chats, openChat, isReplying, send, open, rename, startNew, loadError, loading, revision } = useChats(preferences, token)
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const usage = useUsage(token, isReplying)

  function goToChat(show: () => void) {
    show()
    window.location.hash = ''
    setIsMenuOpen(false)
  }

  const navigation = (
    <Navigation
      token={token}
      preferences={preferences} update={update} revision={revision}
      chats={chats}
      onRename={rename}
      openChatId={isCatalogOpen ? undefined : openChat?.id}
      isCatalogOpen={isCatalogOpen}
      onStartNew={() => goToChat(startNew)}
      onOpen={(chatId) => goToChat(() => open(chatId))}
      onOpenCatalog={() => setIsMenuOpen(false)}
    />
  )

  return (
    <div className="flex h-dvh">
      <aside className="hidden w-64 shrink-0 border-r bg-rail md:block">{navigation}</aside>
      <main className="flex min-w-0 flex-1 flex-col">
        <div className="flex shrink-0 items-center border-b md:border-0">
          <div className="flex items-center gap-2 px-2 py-1.5 md:hidden">
            <Sheet open={isMenuOpen} onOpenChange={setIsMenuOpen}>
              <SheetTrigger asChild>
                <Button variant="ghost" size="icon" className="size-10" aria-label="Open menu">
                  <Menu className="size-5" aria-hidden="true" />
                </Button>
              </SheetTrigger>
              <SheetContent side="left" className="w-72 bg-rail p-0">
                <SheetTitle className="sr-only">Menu</SheetTitle>
                <SheetDescription className="sr-only">Start a new chat or open a past chat</SheetDescription>
                {navigation}
              </SheetContent>
            </Sheet>
            <span className="font-semibold">AgroChatbot</span>
          </div>
          {token && <UsageStatus usage={usage} />}
        </div>
        {loadError && <p role="alert" className="p-2 text-center">{loadError}</p>}
        {loading && <p role="status" className="p-2 text-center">Opening chat…</p>}
        {import.meta.env.DEV && isCatalogOpen ? (
          <CatalogPage />
        ) : (
          <ChatScreen chat={openChat} suggestions={preferences.suggestions} exhausted={usage?.remainingUsd === 0} isReplying={isReplying} onSend={send} />
        )}
      </main>
    </div>
  )
}

type NavigationProps = SettingsProps & {
  chats: Chat[]
  openChatId?: string
  isCatalogOpen: boolean
  onStartNew: () => void
  onOpen: (chatId: string) => void
  onRename: (chatId: string, title: string) => Promise<void>
  onOpenCatalog: () => void
}

function Navigation({ token, chats, openChatId, isCatalogOpen, onStartNew, onOpen, onOpenCatalog, onRename, ...settings }: NavigationProps) {
  const [editing, setEditing] = useState<string>()
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const iconStyle = 'grid size-8 shrink-0 place-items-center rounded hover:bg-secondary disabled:opacity-40'
  async function save(id: string) {
    if (saving || !draft.trim()) return
    setSaving(true)
    try {
      await onRename(id, draft.trim())
      setEditing(undefined)
    } catch {
      setError('Could not save the title. Try again.')
    } finally { setSaving(false) }
  }
  const itemStyle = 'flex w-full items-center gap-2 rounded-md px-3 py-2 text-left transition-colors hover:bg-secondary'
  const openStyle = 'bg-card font-medium hover:bg-card'
  return (
    <nav className="flex h-full flex-col gap-6 p-3" aria-label="Main">
      <p className="flex items-center gap-2 px-3 pt-2 text-lg font-semibold tracking-tight">
        AgroChatbot
      </p>
      <Button onClick={onStartNew} className="h-10 justify-start gap-2 px-3 text-base">
        <Plus className="size-4" aria-hidden="true" />
        New chat
      </Button>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <h2 className="px-3 pb-1 text-sm text-muted-foreground">Past chats</h2>
        <ul className="space-y-0.5">
          {chats.map((chat) => {
            const title = chat.title ?? chat.messages[0]?.text ?? ''
            if (editing === chat.id) return (
              <li key={chat.id}>
                <form className="flex items-center" onSubmit={e => { e.preventDefault(); void save(chat.id) }}>
                  <input
                    aria-label="Chat title" maxLength={100} value={draft} autoFocus disabled={saving}
                    className="min-w-0 flex-1 rounded border bg-card px-2 py-1.5 text-sm"
                    onFocus={e => e.target.select()} onChange={e => setDraft(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Escape') { e.stopPropagation(); setEditing(undefined) }
                    }}
                  />
                  <button className={iconStyle} aria-label="Save title" disabled={saving || !draft.trim()}><Check size={16} /></button>
                  <button type="button" className={iconStyle} aria-label="Cancel rename" disabled={saving} onClick={() => setEditing(undefined)}><X size={16} /></button>
                </form>
                {error && <p role="alert" className="text-sm">{error}</p>}
              </li>
            )
            return <li key={chat.id} className="flex items-center">
              <button
                type="button"
                title={title}
                aria-current={chat.id === openChatId ? 'page' : undefined}
                onClick={() => onOpen(chat.id)}
                className={cn(itemStyle, 'min-w-0 flex-1', chat.id === openChatId && openStyle)}
              >
                <span className="truncate">{title}</span>
              </button>
              {(!token || chat.title || chat.messages.some(m => m.author === 'bot' && !m.failed && m.text)) && (
                <button type="button" className={iconStyle} aria-label={'Rename ' + title} title="Rename chat" disabled={saving}
                  onClick={() => { setEditing(chat.id); setDraft(title.replace(/[\r\n]+/g, ' ').slice(0, 100)); setError('') }}>
                  <Pencil size={14} />
                </button>
              )}
            </li>
          })}
        </ul>
      </div>
      {import.meta.env.DEV && (
        <a
          href={CATALOG_HASH}
          aria-current={isCatalogOpen ? 'page' : undefined}
          onClick={onOpenCatalog}
          className={cn(itemStyle, isCatalogOpen && openStyle)}
        >
          <LayoutGrid className="size-4" aria-hidden="true" />
          Component catalogue
        </a>
      )}
      <Settings token={token} {...settings} />
    </nav>
  )
}

function useHash(): string {
  const [hash, setHash] = useState(window.location.hash)
  useEffect(() => {
    const update = () => setHash(window.location.hash)
    window.addEventListener('hashchange', update)
    return () => window.removeEventListener('hashchange', update)
  }, [])
  return hash
}
