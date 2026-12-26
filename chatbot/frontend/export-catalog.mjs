import { createServer } from 'vite'
import { writeFile } from 'node:fs/promises'

// Generate the model's instructions from the exact rules used by the browser.
const server = await createServer({ server: { middlewareMode: true, hmr: false }, optimizeDeps: { noDiscovery: true } })
try {
  const { catalog } = await server.ssrLoadModule('/src/catalog/catalog.ts')
  const tags = Object.entries(catalog).map(([name, entry]) => {
    const attrs = Object.entries(entry.attributes).map(([key, rule]) => {
      const values = rule.values?.join('|') ?? (rule.type === 'number' ? rule.min + '..' + rule.max : rule.type)
      return key + (rule.required ? '=' : '?=') + values
    })
    return [name, ...attrs, 'contains=' + entry.contains, entry.summary].join(' ')
  })
  await writeFile('../backend/catalog.generated.json', JSON.stringify({tags}, null, 2) + '\n')
} finally {
  await server.close()
}
