import { useState } from 'react'

export type Column = { name: string; fullName: string; value: number }

type ColumnChartProps = {
  title: string
  columns: Column[]
  unit: string
  color: string
  maximum: number
  /** Show every nth name, for charts with many columns. */
  nameEvery?: number
  selectedIndex?: number
}

/** Columns for one measure. The highest value is labelled; pointing at a column shows the rest. */
export function ColumnChart({ title, columns, unit, color, maximum, nameEvery = 1, selectedIndex }: ColumnChartProps) {
  const [pointedIndex, setPointedIndex] = useState<number>()
  const highest = Math.max(...columns.map((column) => column.value))
  const top = Math.max(maximum, highest)
  const readoutIndex = pointedIndex ?? selectedIndex ?? columns.findIndex((column) => column.value === highest)
  const readout = columns[readoutIndex]

  return (
    <figure className="relative">
      <figcaption className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 text-sm">
        <span className="text-muted-foreground">{title}</span>
        <span>
          {readout.fullName}: <strong className="font-semibold">{readout.value}{unit}</strong>
        </span>
      </figcaption>

      <div aria-hidden="true" onPointerLeave={() => setPointedIndex(undefined)}>
        <div className="relative flex h-32 border-b border-input">
          <span className="absolute inset-x-0 top-0 border-t" />
          <span className="absolute right-0 top-0.5 text-xs text-muted-foreground">{top}{unit}</span>
          {columns.map((column, index) => (
            <div
              key={column.fullName}
              className="relative flex h-full flex-1 items-end justify-center px-px"
              onPointerEnter={() => setPointedIndex(index)}
            >
              <div
                className="w-full max-w-6 rounded-t-[4px] transition-[height,opacity] duration-300"
                style={{
                  height: `${(column.value / top) * 100}%`,
                  background: color,
                  opacity: index === readoutIndex ? 1 : 0.45,
                }}
              />
            </div>
          ))}
        </div>
        <div className="mt-1.5 flex text-xs text-muted-foreground">
          {columns.map((column, index) => (
            <span key={column.fullName} className="flex-1 overflow-visible whitespace-nowrap text-center tabular-nums">
              {index % nameEvery === 0 && column.name}
            </span>
          ))}
        </div>
      </div>

      <table className="sr-only">
        <caption>{title}</caption>
        <tbody>
          {columns.map((column) => (
            <tr key={column.fullName}>
              <th scope="row">{column.fullName}</th>
              <td>{column.value}{unit}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  )
}
