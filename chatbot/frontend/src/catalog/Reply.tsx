import { Component, type ComponentType, type ReactNode } from 'react'
import { ForecastContext, type Snapshots } from '@/weather/context'
import { getForecast, type City } from '@/weather/forecast'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { visibleReply } from '@/compiler/visibleReply'
import { type ComponentNode, type ReplyNode } from '@/compiler/compile'
import { catalog, type ComponentName } from './catalog'
import type { PartName, PropsOf } from './componentProps'
import { Checklist, DayFinder, DayOptions, Notice, Options } from './components/decisions'
import { Card, Row, Tabs } from './components/layout'
import { CityComparison, HourlyForecast, WeatherChart, WeatherNow, WeekForecast } from './components/weather'

/** Our React component for each catalogue tag. Parts such as Tab are drawn by their container. */
const components: { [Name in Exclude<ComponentName, PartName>]: ComponentType<PropsOf<Name>> } = {
  Card, Row, Tabs,
  WeatherNow, WeekForecast, WeatherChart, HourlyForecast, CityComparison,
  DayOptions, DayFinder, Checklist, Notice, Options,
}

/** Shows a reply written by the model: markdown plus catalogue tags. */
export function Reply({ source, forecasts }: { source: string; forecasts?: Snapshots }) {
  const nodes = visibleReply(source)
  if (!nodes.length) return <p>Could not display this reply. Please try rephrasing.</p>
  const lookup = (city: City) => {
    if (!forecasts) return getForecast(city)
    const data = forecasts[city]
    if (!data) throw new Error('Weather was not requested for this city')
    return data
  }
  const reports = Object.values(forecasts ?? {})
  return <ForecastContext value={lookup}>
    <div className="space-y-4">
      {showNodes(nodes)}
      {reports.length > 0 && <p className="text-sm text-muted-foreground">
        <a className="underline" href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>
        {' · '}{reports.map(r => r.city + ' ' + r.fetchedAt.slice(0, 16).replace('T', ' ')).join(', ')} IST.
        Daily figures use hourly data, mean humidity, peak precipitation chance and total rain including showers.
      </p>}
    </div>
  </ForecastContext>
}

/** While a tag is still arriving its attributes change. The key then makes the component start afresh. */
function showNodes(nodes: ReplyNode[]): ReactNode {
  return nodes.map((node, index) =>
    node.kind === 'markdown' ? (
      <ReplyText key={index} text={node.text} />
    ) : (
      <HideIfBroken key={`${index} ${node.name} ${JSON.stringify(node.attributes)}`}>
        <ReplyComponent node={node} />
      </HideIfBroken>
    ),
  )
}

function ReplyText({ text }: { text: string }) {
  return (
    <div className="markdown">
      {/* No raw HTML, and no images: an image address could leak the chat to another site. */}
      <Markdown remarkPlugins={[remarkGfm]} skipHtml disallowedElements={['img', 'pre', 'code', 'a']} unwrapDisallowed>
        {text}
      </Markdown>
    </div>
  )
}

function ReplyComponent({ node }: { node: ComponentNode }) {
  // The compiler has checked these attributes against the same catalogue the props come from.
  const CatalogComponent = components[node.name as Exclude<ComponentName, PartName>] as ComponentType<object>
  const { contains } = catalog[node.name]

  if (contains === 'nothing') return <CatalogComponent {...node.attributes} />
  if (contains === 'anything') {
    return <CatalogComponent {...node.attributes}>{showNodes(node.children)}</CatalogComponent>
  }
  const parts = node.children
    .filter((child) => child.kind === 'component')
    .map((child) => ({ attributes: child.attributes, content: showNodes(child.children) }))
  return <CatalogComponent {...node.attributes} {...{ parts }} />
}

/** If one component crashes, only that component disappears. */
class HideIfBroken extends Component<{ children: ReactNode }, { isBroken: boolean }> {
  state = { isBroken: false }

  static getDerivedStateFromError() {
    return { isBroken: true }
  }

  render() {
    return this.state.isBroken ? null : this.props.children
  }
}
