import type { CommitWeekdayHourRow } from './types'

export interface WeekdayHourMatrix {
  readonly hourSpan: 1 | 3
  readonly hours: readonly number[]
  readonly cells: readonly (readonly number[])[]
  readonly columnTotals: readonly number[]
  readonly rowTotals: readonly number[]
  readonly total: number
  readonly max: number
}

export function buildWeekdayHourMatrix(
  rows: readonly CommitWeekdayHourRow[],
  selectedAuthorIds: ReadonlySet<string | null>,
  hourSpan: 1 | 3,
): WeekdayHourMatrix {
  const hours = Array.from({ length: 24 / hourSpan }, (_, index) => index * hourSpan)
  const cells = Array.from({ length: 7 }, () => Array<number>(hours.length).fill(0))
  for (const row of rows) {
    if (!selectedAuthorIds.has(row.authorId) || row.weekday < 1 || row.weekday > 7 || row.hour < 0 || row.hour > 23) continue
    const column = Math.floor(row.hour / hourSpan)
    const targetRow = cells[row.weekday - 1]
    if (!targetRow) continue
    targetRow[column] = (targetRow[column] ?? 0) + row.commits
  }
  const columnTotals = Array<number>(hours.length).fill(0)
  const rowTotals = cells.map((row) => row.reduce((total, value, column) => {
    columnTotals[column] = (columnTotals[column] ?? 0) + value
    return total + value
  }, 0))
  const total = rowTotals.reduce((sum, value) => sum + value, 0)
  let max = 0
  for (const row of cells) for (const value of row) max = Math.max(max, value)
  return { hourSpan, hours, cells, columnTotals, rowTotals, total, max }
}
