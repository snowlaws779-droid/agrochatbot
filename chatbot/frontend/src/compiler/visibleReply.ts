import { compileReply, type ReplyNode } from './compile'

// Keep code examples out of chat, even if a fenced block has no closing line.
// This is a display filter. The catalogue compiler still validates every tag.
export function visibleReply(source: string): ReplyNode[] {
  const lines: string[] = []
  let fence = ''
  for (const line of source.split('\n')) {
    const marker = line.trimStart().match(/^(`{3,}|~{3,})/)?.[0]
    if (fence) {
      if (marker?.startsWith(fence)) fence = ''
    } else if (marker) {
      fence = marker
    } else {
      lines.push(line.replace(/`[^`]*`/g, ''))
    }
  }
  return clean(compileReply(lines.join('\n')).nodes)
}

function clean(nodes: ReplyNode[]): ReplyNode[] {
  const kept: ReplyNode[] = []
  for (const node of nodes) {
    if (node.kind === 'component') {
      kept.push({ ...node, children: clean(node.children) })
      continue
    }
    const text = node.text.split('\n').filter(line =>
      !/[{}`]|<\s*\/?\s*[a-z]|&lt;\/?[a-z]|\b\w+\s*=\s*["']|=>|^\s*(const|let|var|function|import|export default)\s+/i.test(line)
    ).join('\n').trim()
    if (text) kept.push({ kind: 'markdown', text })
  }
  return kept
}
