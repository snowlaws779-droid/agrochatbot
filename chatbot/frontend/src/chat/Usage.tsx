import type { Usage } from './useUsage'

export function UsageStatus({ usage }: { usage: Usage | null | undefined }) {
  const percent = usage && usage.limitUsd > 0
    ? Math.max(0, Math.min(100, 100 * usage.remainingUsd / usage.limitUsd))
    : null
  const label = percent !== null && percent > 0 && percent < 1
    ? '<1%'
    : `${Math.floor(percent ?? 0)}%`
  return (
    <div role="status" className="ml-auto flex h-15 items-center gap-2 pr-3 text-xs text-muted-foreground md:h-18 md:pr-6">
      {percent !== null && <span className="text-sm font-medium">Usage</span>}
      {percent === null ? (usage === undefined ? 'Checking usage…' : 'Usage unavailable') : (
        <div role="meter" aria-label="Daily allowance remaining" aria-valuenow={percent}
          aria-valuemin={0} aria-valuemax={100} aria-valuetext={`${label} left today`}
          title={`${label} left today. Resets at midnight IST.`}
          className="relative grid size-11 place-items-center text-[11px] font-semibold tabular-nums text-foreground md:size-11.5">
          <svg aria-hidden="true" viewBox="0 0 52 52" fill="none" strokeWidth="4"
            className="absolute inset-0 size-full -rotate-90">
            <circle cx="26" cy="26" r="23" className="stroke-border" />
            <circle cx="26" cy="26" r="23" pathLength="100" strokeDasharray={percent === 100 ? undefined : 100}
              visibility={percent === 0 ? 'hidden' : 'visible'}
              strokeDashoffset={100 - percent} className="stroke-primary motion-safe:transition-[stroke-dashoffset] motion-safe:duration-300" />
          </svg>
          {label}
        </div>
      )}
    </div>
  )
}
