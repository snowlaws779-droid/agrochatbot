import { useEffect, useState } from 'react'
import { request, type Token } from './api'

export type Usage = { remainingUsd: number; limitUsd: number; resetsAt: string }

export function useUsage(token: Token | undefined, busy: boolean) {
  const [usage, setUsage] = useState<Usage | null>()
  useEffect(() => {
    if (!token || busy) return
    let timer: number
    let version = 0
    async function refresh() {
      const current = ++version
      window.clearTimeout(timer)
      try {
        const data = await request<Usage>('/usage', token, { signal: AbortSignal.timeout(10000) })
        if (current !== version) return
        setUsage(data)
        const delay = Date.parse(data.resetsAt) - Date.now() + 1000
        timer = window.setTimeout(refresh, delay > 0 ? delay : 60000)
      } catch {
        if (current !== version) return
        setUsage(null)
        timer = window.setTimeout(refresh, 30000)
      }
    }
    void refresh()
    window.addEventListener('focus', refresh)
    return () => {
      version++
      window.clearTimeout(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [token, busy])
  return usage
}
