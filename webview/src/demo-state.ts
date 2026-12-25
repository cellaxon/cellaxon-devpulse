import type { DashboardState } from '@cellaxon/devpulse-dashboard-contract'
import type {
  AuthorSummary,
  BreakdownItem,
  CommitDistribution,
  StatisticsBreakdown,
  StatisticsMetrics,
  StatisticsRow,
} from '@cellaxon/devpulse-statistics-core/types'

const authors = [
  { id: 'author-me', name: '김예시', isCurrent: true, aliases: [] },
  { id: 'author-kim', name: '김개발', isCurrent: false, aliases: ['Kim Developer'] },
  { id: 'author-lee', name: '이샘플', isCurrent: false, aliases: [] },
  { id: 'author-park', name: '박데모', isCurrent: false, aliases: [] },
  { id: 'author-choi', name: '최가상', isCurrent: false, aliases: [] },
  { id: 'author-jung', name: '정모의', isCurrent: false, aliases: [] },
  { id: 'author-lim', name: '임견본', isCurrent: false, aliases: [] },
  { id: 'author-seo', name: '서본보', isCurrent: false, aliases: [] },
] as const
const selected = authors.slice(0, 3)

export function createDemoState(): DashboardState {
  const rows: StatisticsRow[] = []
  for (let day = 0; day < 60; day += 1) {
    const date = new Date(Date.UTC(2026, 4, 1 + day))
    const key = date.toISOString().slice(0, 10)
    selected.forEach((author, index) => {
      const commits = Math.max(0, Math.round(5 + Math.sin(day * 0.43 + index) * 3 + ((day + index * 3) % 5)))
      rows.push({
        bucketKey: key,
        bucketStart: `${key}T00:00:00Z`,
        bucketLabel: key,
        authorId: author.id,
        metrics: {
          commits,
          additions: commits * (26 + index * 11 + (day % 9)),
          deletions: commits * (12 + index * 7 + (day % 5)),
          fileChanges: commits * (3 + index),
          uniqueFiles: commits * 2,
        },
      })
    })
  }
  const authorSummaries: AuthorSummary[] = selected.map((author) => {
    const authorRows = rows.filter((row) => row.authorId === author.id)
    return {
      authorId: author.id,
      authorName: author.name,
      metrics: sumMetrics(authorRows),
      activityDays: authorRows.filter((row) => row.metrics.commits > 0).length,
    }
  })
  const summaryMetrics = sumMetrics(rows)
  const commitDistribution = createCommitDistribution(authorSummaries)
  return {
    locale: 'ko',
    repository: {
      repositoryId: 'demo-repository',
      rootPath: 'C:\\demo\\aurora-shop',
      displayName: 'aurora-shop',
      branch: 'main',
      head: '0123456789abcdef0123456789abcdef01234567',
    },
    authors,
    currentAuthorId: 'author-me',
    settings: {
      preset: '90d',
      revision: 'HEAD',
      includeMerges: false,
      grain: 'day',
      from: '2026-05-01T00:00:00Z',
      to: '2026-06-29T23:59:59Z',
      timeZone: 'Asia/Seoul',
    },
    analysis: { source: 'fresh', durationMs: 842 },
    result: {
      schemaVersion: 1,
      repositoryId: 'demo-repository',
      head: '0123456789abcdef0123456789abcdef01234567',
      query: {
        mode: 'compare',
        authorIds: selected.map((author) => author.id),
        grain: 'day',
        from: '2026-05-01T00:00:00Z',
        to: '2026-06-29T23:59:59Z',
        timeZone: 'Asia/Seoul',
      },
      rows,
      commitDistribution,
      breakdown: createBreakdown(authorSummaries),
      summary: { ...summaryMetrics, activityDays: 60, participants: 3 },
      authorSummaries,
      generatedAt: '2026-07-15T03:34:56Z',
    },
  }
}

const languageWeights: readonly (readonly [string, number])[] = [
  ['TypeScript', 46], ['CSS', 12], ['Markdown', 9], ['JSON', 8], ['Python', 6], ['SQL', 5], ['YAML', 4],
  ['Shell', 3], ['HTML', 2], ['PowerShell', 2], ['Docker', 1], ['', 1], ['TOML', 1],
]
const directoryWeights: readonly (readonly [string, number])[] = [
  ['packages/statistics-core', 24], ['packages/dashboard-contract', 8], ['webview/src', 28], ['webview/public', 2],
  ['src/extension', 18], ['docs/guide', 7], ['docs/design', 3], ['test', 5], ['scripts/guide', 2], ['scripts', 1],
  ['.github/workflows', 1], ['', 1],
]

function createBreakdown(summaries: readonly AuthorSummary[]): StatisticsBreakdown {
  const topLevel = new Map<string, number>()
  for (const [directory, weight] of directoryWeights) {
    const key = directory.split('/')[0]!
    topLevel.set(key, (topLevel.get(key) ?? 0) + weight)
  }
  return {
    language: createBreakdownItems(summaries, languageWeights),
    directory1: createBreakdownItems(summaries, [...topLevel]),
    directory2: createBreakdownItems(summaries, directoryWeights),
  }
}

/** Splits each author's totals so that every dimension adds up to the summaries. */
function createBreakdownItems(
  summaries: readonly AuthorSummary[],
  weights: readonly (readonly [string, number])[],
): BreakdownItem[] {
  const shares = summaries.map(({ authorId, metrics }, authorIndex) => {
    const own = weights.map(([, weight], index) => weight + (index + authorIndex) % 3)
    const parts = {
      additions: allocate(metrics.additions, own),
      deletions: allocate(metrics.deletions, own),
      fileChanges: allocate(metrics.fileChanges, own),
      uniqueFiles: allocate(metrics.uniqueFiles, own),
    }
    return {
      authorId,
      metricsAt: (index: number): StatisticsMetrics => ({
        commits: Math.min(metrics.commits, parts.fileChanges[index]!),
        additions: parts.additions[index]!,
        deletions: parts.deletions[index]!,
        fileChanges: parts.fileChanges[index]!,
        uniqueFiles: parts.uniqueFiles[index]!,
      }),
    }
  })
  return weights.map(([key], index) => {
    const series = shares.map((share) => ({ authorId: share.authorId, metrics: share.metricsAt(index) }))
    const total = (name: keyof StatisticsMetrics) => series.reduce((sum, own) => sum + own.metrics[name], 0)
    return {
      key,
      metrics: {
        commits: total('commits'),
        additions: total('additions'),
        deletions: total('deletions'),
        fileChanges: total('fileChanges'),
        uniqueFiles: total('uniqueFiles'),
      },
      series,
    }
  }).sort((left, right) => right.metrics.additions + right.metrics.deletions - left.metrics.additions - left.metrics.deletions)
}

function allocate(total: number, weights: readonly number[]): number[] {
  const weightTotal = weights.reduce((sum, weight) => sum + weight, 0)
  const parts = weights.map((weight) => Math.floor(total * weight / weightTotal))
  parts[0]! += total - parts.reduce((sum, part) => sum + part, 0)
  return parts
}

function createCommitDistribution(summaries: readonly AuthorSummary[]): CommitDistribution {
  const byWeekdayHour = selected.flatMap((author, authorIndex) => {
    const totalCommits = summaries.find((summary) => summary.authorId === author.id)?.metrics.commits ?? 0
    const weights = Array.from({ length: 7 * 24 }, (_, cellIndex) => {
      const weekday = Math.floor(cellIndex / 24)
      const hour = cellIndex % 24
      return (weekday < 5 ? 3 : 1)
        + (hour >= 9 && hour <= 18 ? 5 : 1)
        + ((weekday * 7 + hour + authorIndex * 3) % 11 === 0 ? 3 : 0)
    })
    const weightTotal = weights.reduce((total, weight) => total + weight, 0)
    const allocations = weights.map((weight, cellIndex) => {
      const exact = totalCommits * weight / weightTotal
      return { cellIndex, commits: Math.floor(exact), remainder: exact - Math.floor(exact) }
    })
    let remaining = totalCommits - allocations.reduce((total, item) => total + item.commits, 0)
    for (const item of [...allocations].sort((left, right) => right.remainder - left.remainder || left.cellIndex - right.cellIndex)) {
      if (remaining === 0) break
      item.commits += 1
      remaining -= 1
    }
    return allocations.map((item) => ({
      weekday: Math.floor(item.cellIndex / 24) + 1,
      hour: item.cellIndex % 24,
      authorId: author.id,
      commits: item.commits,
    }))
  })
  return {
    byHour: Array.from({ length: 24 }, (_, hour) => selected.map((author) => ({
      bucketKey: String(hour).padStart(2, '0'),
      authorId: author.id,
      commits: byWeekdayHour
        .filter((row) => row.authorId === author.id && row.hour === hour)
        .reduce((total, row) => total + row.commits, 0),
    }))).flat(),
    byWeekday: Array.from({ length: 7 }, (_, weekday) => selected.map((author) => ({
      bucketKey: String(weekday + 1),
      authorId: author.id,
      commits: byWeekdayHour
        .filter((row) => row.authorId === author.id && row.weekday === weekday + 1)
        .reduce((total, row) => total + row.commits, 0),
    }))).flat(),
    byWeekdayHour,
  }
}

function sumMetrics(rows: readonly StatisticsRow[]): StatisticsMetrics {
  const files = new Set<string>()
  let commits = 0
  let additions = 0
  let deletions = 0
  let fileChanges = 0
  for (const row of rows) {
    commits += row.metrics.commits
    additions += row.metrics.additions
    deletions += row.metrics.deletions
    fileChanges += row.metrics.fileChanges
    for (let index = 0; index < row.metrics.uniqueFiles; index += 1) files.add(`${row.authorId}-${row.bucketKey}-${index}`)
  }
  return { commits, additions, deletions, fileChanges, uniqueFiles: files.size }
}
