export type Tag = {
  name: string
  /** Attribute values as written, without quotes or braces. */
  attributes: Map<string, string>
  isClosing: boolean
  selfClosing: boolean
  /** The reply ended before the tag did. */
  isUnfinished: boolean
  start: number
  end: number
}

/** Tags start with a capital letter, so "rain < 40%" and <b> stay ordinary text. */
const TAG_START = /<(\/?)(?:([A-Z][A-Za-z0-9]*)|$)/g
const ATTRIBUTE_NAME = /[A-Za-z][\w-]*/y
const UNQUOTED_VALUE = /[^\s/>]+/y

/** Finds the next tag at or after `from`. */
export function readTag(source: string, from: number): Tag | undefined {
  TAG_START.lastIndex = from
  const opening = TAG_START.exec(source)
  if (!opening) return undefined

  const tag: Tag = {
    name: opening[2] ?? '',
    attributes: new Map(),
    isClosing: opening[1] === '/',
    selfClosing: false,
    isUnfinished: false,
    start: opening.index,
    end: source.length,
  }

  let position = TAG_START.lastIndex
  while (position < source.length) {
    if (source.startsWith('/>', position)) {
      return { ...tag, selfClosing: true, end: position + 2 }
    }
    if (source[position] === '>') {
      return { ...tag, end: position + 1 }
    }
    const name = matchAt(ATTRIBUTE_NAME, source, position)
    if (!name) {
      position += 1
      continue
    }
    position = skipSpaces(source, position + name.length)
    if (source[position] !== '=') continue

    const value = readAttributeValue(source, skipSpaces(source, position + 1))
    if (value.text !== undefined) tag.attributes.set(name, value.text)
    position = value.end
  }
  return { ...tag, isUnfinished: true }
}

/** Reads "text", 'text', {value} or value. Without `text`, the value was never finished. */
function readAttributeValue(source: string, start: number): { text?: string; end: number } {
  const first = source[start]
  if (first === '"' || first === "'") return readQuoted(source, start)
  if (first === '{') return readBraced(source, start)

  const text = matchAt(UNQUOTED_VALUE, source, start)
  const end = start + (text?.length ?? 0)
  // At the very end of the reply, more of the value may still be coming.
  return end < source.length ? { text, end } : { end }
}

function readQuoted(source: string, start: number): { text?: string; end: number } {
  const quote = source[start]
  for (let position = start + 1; position < source.length; position += 1) {
    if (source[position] === quote) return { text: source.slice(start + 1, position), end: position + 1 }
    // A forgotten quote must not swallow the rest of the reply.
    if (source[position] === '\n') return { end: endOfBrokenTag(source, start) }
  }
  return { end: source.length }
}

function endOfBrokenTag(source: string, start: number): number {
  const tagEnd = source.indexOf('>', start)
  return tagEnd === -1 ? source.length : tagEnd
}

function readBraced(source: string, start: number): { text?: string; end: number } {
  let depth = 0
  for (let position = start; position < source.length; position += 1) {
    if (source[position] === '{') depth += 1
    if (source[position] === '}') depth -= 1
    if (depth === 0) {
      const text = source.slice(start + 1, position).trim()
      return { text: text.replace(/^(["'])(.*)\1$/, '$2'), end: position + 1 }
    }
  }
  return { end: source.length }
}

function matchAt(pattern: RegExp, source: string, position: number): string | undefined {
  pattern.lastIndex = position
  return pattern.exec(source)?.[0]
}

function skipSpaces(source: string, position: number): number {
  while (/\s/.test(source[position] ?? '')) position += 1
  return position
}
