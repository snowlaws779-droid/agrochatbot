import { Tabs as TabsRoot, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { PropsOf } from '../componentProps'

export function Card({ title, children }: PropsOf<'Card'>) {
  return (
    <section className="panel space-y-4">
      <h3 className="text-lg font-semibold leading-snug">{title}</h3>
      {children}
    </section>
  )
}

export function Row({ children }: PropsOf<'Row'>) {
  return <div className="grid gap-4 sm:grid-cols-[repeat(auto-fit,minmax(14rem,1fr))]">{children}</div>
}

export function Tabs({ parts }: PropsOf<'Tabs'>) {
  if (parts.length === 0) return null
  return (
    <TabsRoot defaultValue="0" className="gap-4">
      <TabsList className="h-auto flex-wrap justify-start">
        {parts.map((tab, index) => (
          <TabsTrigger key={index} value={String(index)} className="h-8 flex-none px-3">
            {tab.attributes.label}
          </TabsTrigger>
        ))}
      </TabsList>
      {parts.map((tab, index) => (
        <TabsContent key={index} value={String(index)} className="space-y-4 text-base">
          {tab.content}
        </TabsContent>
      ))}
    </TabsRoot>
  )
}
