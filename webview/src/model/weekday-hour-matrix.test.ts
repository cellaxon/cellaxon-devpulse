import { describe, expect, it } from 'vitest'
import type { CommitWeekdayHourRow } from '@cellaxon/devpulse-statistics-core/types'
import { buildWeekdayHourMatrix } from './weekday-hour-matrix'

describe('weekday hour matrix', () => {
  const rows: CommitWeekdayHourRow[] = [
    { weekday: 1, hour: 0, authorId: 'a', commits: 2 },
    { weekday: 1, hour: 1, authorId: 'a', commits: 3 },
    { weekday: 1, hour: 2, authorId: 'b', commits: 5 },
    { weekday: 7, hour: 23, authorId: 'a', commits: 100_000 },
    { weekday: 2, hour: 4, authorId: 'ignored', commits: 99 },
  ]

  it.each([1, 3] as const)('keeps cell, row, column, and header totals equal for %s-hour buckets', (hourSpan) => {
    const matrix = buildWeekdayHourMatrix(rows, new Set(['a', 'b']), hourSpan)
    const cellTotal = matrix.cells.flat().reduce((sum, value) => sum + value, 0)
    expect(cellTotal).toBe(100_010)
    expect(matrix.columnTotals.reduce((sum, value) => sum + value, 0)).toBe(cellTotal)
    expect(matrix.rowTotals.reduce((sum, value) => sum + value, 0)).toBe(cellTotal)
    expect(matrix.total).toBe(cellTotal)
    expect(matrix.max).toBe(100_000)
  })

  it('aggregates adjacent one-hour cells into exactly eight three-hour columns', () => {
    const matrix = buildWeekdayHourMatrix(rows, new Set(['a', 'b']), 3)
    expect(matrix.hours).toEqual([0, 3, 6, 9, 12, 15, 18, 21])
    expect(matrix.cells[0]![0]).toBe(10)
    expect(matrix.cells[6]![7]).toBe(100_000)
  })

  it('returns a stable zero matrix for an empty selection', () => {
    const matrix = buildWeekdayHourMatrix(rows, new Set(), 1)
    expect(matrix.cells).toHaveLength(7)
    expect(matrix.cells[0]).toHaveLength(24)
    expect(matrix.total).toBe(0)
    expect(matrix.max).toBe(0)
  })
})
