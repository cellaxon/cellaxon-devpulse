export type StatisticsMode = 'overall' | 'individual' | 'compare'
export type TimeGrain = 'hour' | 'day' | 'week' | 'month' | 'year'
export type MetricName = 'commits' | 'additions' | 'deletions' | 'fileChanges' | 'uniqueFiles'

export interface GitAuthor {
  readonly id: string
  readonly name: string
  readonly email: string
  readonly aliases: readonly GitAuthorAlias[]
}

export interface GitAuthorAlias {
  readonly name: string
  readonly email: string
}

export interface GitFileChange {
  readonly path: string
  readonly previousPath?: string
  readonly additions: number | null
  readonly deletions: number | null
  readonly binary: boolean
  readonly renamed: boolean
}

export interface GitCommitEvent {
  readonly hash: string
  readonly parentHashes: readonly string[]
  readonly authorId: string
  readonly authorName: string
  readonly authorEmail: string
  readonly rawAuthorName: string
  readonly rawAuthorEmail: string
  readonly authoredAtEpochSeconds: number
  readonly authoredAt: string
  readonly fileChanges: readonly GitFileChange[]
}

export interface AnalysisOptions {
  readonly repositoryId: string
  readonly rootPath: string
  readonly revision: 'HEAD' | 'all'
  readonly from?: string
  readonly to?: string
  readonly includeMerges: boolean
  readonly excludePatterns: readonly string[]
  readonly timeoutMs?: number
}

export interface AnalysisSnapshot {
  readonly schemaVersion: 1
  readonly repositoryId: string
  readonly rootPath: string
  readonly revision: 'HEAD' | 'all'
  readonly head: string
  readonly generatedAt: string
  readonly currentAuthorId?: string
  readonly authors: readonly GitAuthor[]
  readonly commits: readonly GitCommitEvent[]
  readonly options: Omit<AnalysisOptions, 'rootPath' | 'repositoryId' | 'timeoutMs'>
}

export interface StatisticsQuery {
  readonly mode: StatisticsMode
  readonly authorIds: readonly string[]
  readonly series?: readonly StatisticsSeriesSelection[]
  readonly grain: TimeGrain
  readonly from: string
  readonly to: string
  readonly timeZone: string
}

export interface StatisticsSeriesSelection {
  readonly id: string
  readonly name: string
  readonly authorIds: readonly string[]
}

export interface StatisticsMetrics {
  readonly commits: number
  readonly additions: number
  readonly deletions: number
  readonly fileChanges: number
  readonly uniqueFiles: number
}

export interface StatisticsRow {
  readonly bucketKey: string
  readonly bucketStart: string
  readonly bucketLabel: string
  readonly authorId: string | null
  readonly metrics: StatisticsMetrics
}

export interface AuthorSummary {
  readonly authorId: string
  readonly authorName: string
  readonly metrics: StatisticsMetrics
  readonly activityDays: number
}

export interface CommitDistributionRow {
  readonly bucketKey: string
  readonly authorId: string | null
  readonly commits: number
}

export interface CommitWeekdayHourRow {
  readonly weekday: number
  readonly hour: number
  readonly authorId: string | null
  readonly commits: number
}

export interface CommitDistribution {
  readonly byHour: readonly CommitDistributionRow[]
  readonly byWeekday: readonly CommitDistributionRow[]
  readonly byWeekdayHour: readonly CommitWeekdayHourRow[]
}

export type BreakdownDimension = 'language' | 'directory1' | 'directory2'

/** Whole-period metrics of one language or directory for the current selection. */
export interface BreakdownItem {
  /** Language name or directory path. Empty for other languages and for root files. */
  readonly key: string
  /** `commits` counts commits touching the item, so it cannot be summed across items. */
  readonly metrics: StatisticsMetrics
  /** Selected participants or groups that changed the item, in selection order. Empty in overall mode. */
  readonly series: readonly { readonly authorId: string; readonly metrics: StatisticsMetrics }[]
}

export type StatisticsBreakdown = Readonly<Record<BreakdownDimension, readonly BreakdownItem[]>>

export interface StatisticsResult {
  readonly schemaVersion: 1
  readonly repositoryId: string
  readonly head: string
  readonly query: StatisticsQuery
  readonly rows: readonly StatisticsRow[]
  readonly summary: StatisticsMetrics & {
    readonly activityDays: number
    readonly participants: number
  }
  readonly authorSummaries: readonly AuthorSummary[]
  readonly commitDistribution: CommitDistribution
  /** Items ordered by changed lines. Independent of the time unit. */
  readonly breakdown: StatisticsBreakdown
  readonly generatedAt: string
}

export interface SerializedStatisticsCell {
  readonly grain: TimeGrain
  readonly bucketKey: string
  readonly authorId: string
  readonly commits: number
  readonly additions: number
  readonly deletions: number
  readonly fileChanges: number
  /** Indexes into `SerializedStatisticsCube.paths`. */
  readonly files: readonly number[]
  readonly activityDays: readonly string[]
}

export interface SerializedBreakdownCell {
  readonly dimension: BreakdownDimension
  readonly key: string
  readonly authorId: string
  readonly commits: number
  readonly additions: number
  readonly deletions: number
  readonly fileChanges: number
}

export interface SerializedStatisticsCube {
  readonly schemaVersion: 2
  readonly repositoryId: string
  readonly head: string
  readonly timeZone: string
  /** Every changed path once. Cells of all time units refer to it by index. */
  readonly paths: readonly string[]
  readonly cells: readonly SerializedStatisticsCell[]
  readonly breakdown: readonly SerializedBreakdownCell[]
}
