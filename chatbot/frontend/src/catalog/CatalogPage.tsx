import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { compileReply } from '@/compiler/compile'
import { catalog, type AttributeRule, type CatalogEntry, type ComponentName } from './catalog'
import type { PartName } from './componentProps'
import { combinations, compilerTests, componentExamples } from './examples'
import { Reply } from './Reply'
import { ReplyActionsContext } from './replyActions'

const groups: { name: CatalogEntry['group']; summary: string }[] = [
  { name: 'Weather', summary: 'The app fills in the numbers. The model only picks the city, day and factor.' },
  { name: 'Decisions', summary: 'These turn the weather into advice the user can act on.' },
  { name: 'Layout', summary: 'These arrange the other components.' },
]

/** Shows every component the model can use, built by the same compiler as the chat. */
export function CatalogPage() {
  const [lastReply, setLastReply] = useState<string>()
  const componentNames = Object.keys(componentExamples) as (keyof typeof componentExamples)[]

  return (
    <ReplyActionsContext value={setLastReply}>
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-6xl space-y-20 px-4 py-10 sm:px-8">
          <header>
            <h1 className="text-4xl font-semibold tracking-tight">Component catalogue</h1>
            <p className="mt-3 max-w-[60ch] text-lg text-muted-foreground">
              Everything the model can put in a reply. It writes the tags, and the app shows the working component. All
              weather here is sample data.
            </p>
          </header>

          <Playground />

          <section>
            <SectionHeading title="Combinations" summary="The model can nest and mix components to build something new. These are three examples." />
            <div className="space-y-12">
              {combinations.map(({ title, summary, source }) => (
                <Example key={title} title={title} summary={summary} source={source} />
              ))}
            </div>
          </section>

          {groups.map((group) => (
            <section key={group.name}>
              <SectionHeading title={group.name} summary={group.summary} />
              <div className="space-y-12">
                {componentNames
                  .filter((name) => catalog[name].group === group.name)
                  .map((name) => (
                    <Example key={name} title={name} summary={catalog[name].summary} source={componentExamples[name]}>
                      <Attributes name={name} />
                    </Example>
                  ))}
              </div>
            </section>
          ))}
        </div>
      </div>
      <p role="status" className="px-4 text-center text-sm">
        {lastReply && <span className="block border-t py-3">In the chat, that button would send: <strong>{lastReply}</strong></span>}
      </p>
    </ReplyActionsContext>
  )
}

function Playground() {
  const [source, setSource] = useState(compilerTests[0].source)
  const { repairs } = compileReply(source)

  return (
    <section>
      <SectionHeading title="Try the compiler" summary="Edit the reply as if you were the model, or load a broken one to see how it is handled." />
      <div className="mb-4 flex flex-wrap gap-2">
        {compilerTests.map((sample) => (
          <Button
            key={sample.name}
            variant={sample.source === source ? 'default' : 'outline'}
            aria-pressed={sample.source === source}
            onClick={() => setSource(sample.source)}
          >
            {sample.name}
          </Button>
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4">
          <label className="block">
            <span className="mb-2 block font-medium">The model writes</span>
            <textarea
              spellCheck={false}
              value={source}
              onChange={(event) => setSource(event.target.value)}
              className="h-56 w-full resize-y rounded-xl border border-input bg-card p-4 font-mono text-sm leading-relaxed focus-visible:outline-2 focus-visible:outline-ring"
            />
          </label>
          <div>
            <h3 className="mb-2 font-medium">What the compiler did</h3>
            {repairs.length === 0 ? (
              <p className="text-muted-foreground">Nothing to repair.</p>
            ) : (
              <ul className="list-disc space-y-1 pl-5">
                {repairs.map((repair, index) => <li key={index}>{repair}</li>)}
              </ul>
            )}
          </div>
        </div>
        <div className="min-w-0">
          <h3 className="mb-2 font-medium">The user sees</h3>
          <Reply source={source} />
        </div>
      </div>
    </section>
  )
}

function SectionHeading({ title, summary }: { title: string; summary: string }) {
  return (
    <header className="mb-8 border-b pb-4">
      <h2 className="text-2xl font-semibold tracking-tight">{title}</h2>
      <p className="mt-1 max-w-[65ch] text-muted-foreground">{summary}</p>
    </header>
  )
}

type ExampleProps = { title: string; summary: string; source: string; children?: ReactNode }

function Example({ title, summary, source, children }: ExampleProps) {
  return (
    <article className="grid gap-x-8 gap-y-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <div className="min-w-0 space-y-4">
        <div>
          <h3 className="text-lg font-semibold">{title}</h3>
          <p className="text-muted-foreground">{summary}</p>
        </div>
        <pre className="whitespace-pre-wrap break-words rounded-lg bg-muted p-3 text-sm leading-relaxed"><code>{source}</code></pre>
        {children}
      </div>
      <div className="min-w-0">
        <Reply source={source} />
      </div>
    </article>
  )
}

function Attributes({ name }: { name: Exclude<ComponentName, PartName> }) {
  const { contains } = catalog[name]
  const tags: ComponentName[] = contains === 'nothing' || contains === 'anything' ? [name] : [name, contains]
  const rows = tags.flatMap((tag) =>
    Object.entries((catalog[tag] as CatalogEntry).attributes).map(([attribute, rule]) => ({
      label: tag === name ? attribute : `${tag} ${attribute}`,
      rule,
    })),
  )
  if (rows.length === 0) return null
  return (
    <dl className="space-y-2 text-sm">
      {rows.map(({ label, rule }) => (
        <div key={label}>
          <dt className="font-medium">{label}{!rule.required && <span className="font-normal text-muted-foreground"> (optional)</span>}</dt>
          <dd className="text-muted-foreground">{rule.description}{allowedValues(rule)}</dd>
        </div>
      ))}
    </dl>
  )
}

function allowedValues(rule: AttributeRule): string {
  if (rule.type === 'choice') return `: ${rule.values.join(', ')}`
  if (rule.type === 'number') return ` (${rule.min} to ${rule.max})`
  return ''
}
