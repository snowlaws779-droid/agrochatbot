import type { ReactNode } from 'react'

/** The shared frame of every weather and decision component. */
export function Panel({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="panel @container">
      <header className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h4 className="font-semibold">{title}</h4>
        {note && <p className="text-sm text-muted-foreground">{note}</p>}
      </header>
      {children}
    </section>
  )
}
