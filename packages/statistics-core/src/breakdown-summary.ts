import type { BreakdownItem, StatisticsMetrics } from './types'

export const breakdownItemLimit = 10

export interface BreakdownSummary {
  readonly top: readonly BreakdownItem[]
  /** Items beyond the limit. Commits are left out because one commit can touch several of them. */
  readonly rest?: {
    readonly count: number
    readonly metrics: Omit<StatisticsMetrics, 'commits'>
    readonly series: readonly { readonly authorId: string; readonly changedLines: number }[]
  }
}

export function changedLines(metrics: Pick<StatisticsMetrics, 'additions' | 'deletions'>): number {
  return metrics.additions + metrics.deletions
}

/** Splits ordered items into the largest ones and one total for the others, shared by the dashboard and reports. */
export function summarizeBreakdown(items: readonly BreakdownItem[], limit = breakdownItemLimit): BreakdownSummary {
  const others = items.slice(limit)
  if (others.length === 0) return { top: items }
  const metrics = { additions: 0, deletions: 0, fileChanges: 0, uniqueFiles: 0 }
  const linesByAuthor = new Map<string, number>()
  for (const item of others) {
    metrics.additions += item.metrics.additions
    metrics.deletions += item.metrics.deletions
    metrics.fileChanges += item.metrics.fileChanges
    // A path belongs to exactly one item, so unique files can be added up.
    metrics.uniqueFiles += item.metrics.uniqueFiles
    for (const own of item.series) {
      linesByAuthor.set(own.authorId, (linesByAuthor.get(own.authorId) ?? 0) + changedLines(own.metrics))
    }
  }
  return {
    top: items.slice(0, limit),
    rest: {
      count: others.length,
      metrics,
      series: Array.from(linesByAuthor, ([authorId, lines]) => ({ authorId, changedLines: lines })),
    },
  }
}
