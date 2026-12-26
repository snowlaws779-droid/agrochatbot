import {
  catalog, containerOf, isComponentName,
  type AttributeRule, type CatalogEntry, type ComponentName,
} from '@/catalog/catalog'
import { readTag, type Tag } from './readTag'

/**
 * Turns the model's reply (markdown plus catalogue tags) into nodes for React to show.
 *
 * The reply is only read, never run. The compiler repairs structure, such as a missing
 * closing tag. It never guesses content: a tag with a missing or wrong required value is
 * skipped, and the text around it stays. It accepts a half-written reply, so the interface
 * can build up while the model is still writing.
 */
export type AttributeValue = string | number | string[]

export type MarkdownNode = { kind: 'markdown'; text: string }
export type ComponentNode = {
  kind: 'component'
  name: ComponentName
  attributes: Record<string, AttributeValue>
  children: ReplyNode[]
}
export type ReplyNode = MarkdownNode | ComponentNode

export type CompiledReply = {
  nodes: ReplyNode[]
  /** What was completed or skipped, in plain words. */
  repairs: string[]
}

/** A tag that has been opened and not closed yet. Without a `node`, only its contents are kept. */
type OpenTag = { name: string; node?: ComponentNode; children: ReplyNode[] }

export function compileReply(source: string): CompiledReply {
  const repairs: string[] = []
  const root: OpenTag = { name: '', children: [] }
  const openTags: OpenTag[] = [root]

  const current = () => openTags[openTags.length - 1]

  function closeCurrent() {
    const { node, children } = openTags.pop()!
    if (!node) {
      children.forEach(append)
      return
    }
    node.children = children
    append(node)
  }

  function closeDownTo(depth: number) {
    while (openTags.length > depth) {
      if (current().node) repairs.push(`Closed <${current().name}>, which had no closing tag.`)
      closeCurrent()
    }
  }

  function append(node: ReplyNode) {
    const parent = current()
    const allowed = parent.node && entryFor(parent.node.name).contains
    const isAllowed = !allowed || allowed === 'anything' || (node.kind === 'component' && node.name === allowed)
    if (isAllowed) parent.children.push(node)
    else repairs.push(`Skipped content in <${parent.name}>, which can only contain <${allowed}>.`)
  }

  function appendMarkdown(text: string) {
    if (text.trim()) append({ kind: 'markdown', text: removeIndent(text) })
  }

  function open(tag: Tag) {
    const { name } = tag
    if (!isComponentName(name)) {
      repairs.push(`Skipped <${name}>, which is not in the catalogue.`)
      if (!tag.selfClosing) openTags.push({ name, children: [] })
      return
    }

    const container = containerOf(name)
    const containerDepth = container ? openTags.findLastIndex((openTag) => openTag.node?.name === container) : -1
    // Opening the next <Tab> means the previous one is finished.
    if (containerDepth !== -1) closeDownTo(containerDepth + 1)

    const { attributes, problems, isUsable } = checkAttributes(name, tag.attributes)
    repairs.push(...problems)
    const isMisplaced = container !== undefined && containerDepth === -1
    if (isMisplaced) repairs.push(`Skipped <${name}>, which only works inside <${container}>.`)

    const node: ComponentNode | undefined =
      isUsable && !isMisplaced ? { kind: 'component', name, attributes, children: [] } : undefined
    const holdsContent = entryFor(name).contains !== 'nothing' && !tag.selfClosing
    if (holdsContent) openTags.push({ name, node, children: [] })
    else if (node) append(node)
  }

  function close(name: string) {
    const depth = openTags.findLastIndex((openTag) => openTag.name === name)
    if (depth <= 0) return
    closeDownTo(depth + 1)
    closeCurrent()
  }

  let position = 0
  while (position < source.length) {
    const tag = readTag(source, position)
    appendMarkdown(source.slice(position, tag ? tag.start : source.length))
    if (!tag) break

    if (tag.isUnfinished && !isComponentName(tag.name)) {
      repairs.push(`Dropped "${source.slice(tag.start)}", which was cut off.`)
      break
    }
    if (tag.isUnfinished) repairs.push(`Completed <${tag.name}>, which was cut off.`)
    if (tag.isClosing) close(tag.name)
    else open(tag)
    position = tag.end
  }
  closeDownTo(1)

  return { nodes: root.children, repairs }
}

function entryFor(name: ComponentName): CatalogEntry {
  return catalog[name]
}

function checkAttributes(name: ComponentName, written: Map<string, string>) {
  const rules = entryFor(name).attributes
  const attributes: Record<string, AttributeValue> = {}
  const problems: string[] = []
  let isUsable = true

  for (const [attribute, rule] of Object.entries(rules)) {
    const text = written.get(attribute)
    const value = text === undefined ? undefined : readValue(text, rule)
    if (value !== undefined) {
      attributes[attribute] = value
    } else if (rule.required) {
      isUsable = false
      const reason = text === undefined ? `it has no ${attribute}` : `"${text}" is not a valid ${attribute}`
      problems.push(`Skipped <${name}>, because ${reason}.`)
    } else if (text !== undefined) {
      problems.push(`Ignored ${attribute}="${text}" on <${name}>, which is not a valid value.`)
    }
  }
  for (const attribute of written.keys()) {
    if (!Object.hasOwn(rules, attribute)) problems.push(`Ignored ${attribute} on <${name}>, which does not exist.`)
  }
  return { attributes, problems, isUsable }
}

/** Reads an attribute by its rule. Returns undefined if the value breaks the rule. */
function readValue(text: string, rule: AttributeRule): AttributeValue | undefined {
  switch (rule.type) {
    case 'text':
      return text.trim() || undefined
    case 'date':
      return isRealDate(text) ? text : undefined
    case 'choice':
      return rule.values.find((value) => value === text)
    case 'number': {
      const number = text.trim() === '' ? NaN : Number(text)
      return number >= rule.min && number <= rule.max ? number : undefined
    }
    case 'list': {
      // The model may write "Fruit, Grain" or ["Fruit", "Grain"].
      const items = text
        .replace(/^\s*\[|\]\s*$/g, '')
        .split(',')
        .map((item) => item.trim().replace(/^["']|["']$/g, ''))
        .filter(Boolean)
      return items.length > 0 ? items : undefined
    }
  }
}

function isRealDate(text: string): boolean {
  const time = /^\d{4}-\d{2}-\d{2}$/.test(text) ? Date.parse(`${text}T00:00Z`) : NaN
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(text)
}

/** Text inside nested tags is indented, which markdown would show as a code block. */
function removeIndent(text: string): string {
  const lines = text.split('\n')
  const indents = lines.slice(1).filter((line) => line.trim()).map((line) => line.search(/\S/))
  const sharedIndent = indents.length > 0 ? Math.min(...indents) : 0
  const [firstLine, ...otherLines] = lines
  return [firstLine.trimStart(), ...otherLines.map((line) => line.slice(sharedIndent))].join('\n').trim()
}
