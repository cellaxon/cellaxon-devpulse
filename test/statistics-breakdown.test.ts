import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { createStatisticsCube, restoreStatisticsCube } from '../packages/statistics-core/src/statistics-engine'
import type {
  AnalysisSnapshot,
  BreakdownDimension,
  BreakdownItem,
  GitCommitEvent,
  GitFileChange,
  StatisticsMetrics,
  StatisticsQuery,
  TimeGrain,
} from '../packages/statistics-core/src/types'

const authorIds = ['a', 'b', 'c'] as const
const dimensions: readonly BreakdownDimension[] = ['language', 'directory1', 'directory2']
// Crosses week, month, and year boundaries. A longer range only makes the hourly axis slow to build.
const range = { from: '2025-12-28T00:00:00Z', to: '2026-01-04T23:59:59Z', timeZone: 'UTC' }

describe('language and directory breakdown', () => {
  it('counts a commit once per item at each directory depth', () => {
    const result = createStatisticsCube(createSnapshot([
      commit('a', 1, [change('packages/a/one.ts', 5, 1), change('packages/a/two.ts', 1, 0), change('packages/b/one.css', 2, 2)]),
      commit('a', 2, [change('packages/a/one.ts', 1, 1)]),
    ]), 'UTC').project(query('overall'))

    expect(result.breakdown.directory1).toEqual([
      { key: 'packages', metrics: { commits: 2, additions: 9, deletions: 4, fileChanges: 4, uniqueFiles: 3 }, series: [] },
    ])
    expect(result.breakdown.directory2).toEqual([
      { key: 'packages/a', metrics: { commits: 2, additions: 7, deletions: 2, fileChanges: 3, uniqueFiles: 2 }, series: [] },
      { key: 'packages/b', metrics: { commits: 1, additions: 2, deletions: 2, fileChanges: 1, uniqueFiles: 1 }, series: [] },
    ])
    expect(result.breakdown.language.map((item) => [item.key, item.metrics.commits])).toEqual([['TypeScript', 2], ['CSS', 1]])
  })

  it('uses the new path of a rename and counts binary files without lines', () => {
    const result = createStatisticsCube(createSnapshot([
      commit('a', 1, [
        { path: 'src/new.ts', previousPath: 'old/legacy.js', additions: 3, deletions: 0, binary: false, renamed: true },
        { path: 'logo.png', additions: null, deletions: null, binary: true, renamed: false },
      ]),
    ]), 'UTC').project(query('overall'))

    expect(result.breakdown.language.map((item) => item.key)).toEqual(['TypeScript', ''])
    expect(result.breakdown.directory1).toEqual([
      { key: 'src', metrics: { commits: 1, additions: 3, deletions: 0, fileChanges: 1, uniqueFiles: 1 }, series: [] },
      { key: '', metrics: { commits: 1, additions: 0, deletions: 0, fileChanges: 1, uniqueFiles: 1 }, series: [] },
    ])
  })

  it('keeps commits without counted files out of every item', () => {
    const result = createStatisticsCube(createSnapshot([commit('a', 1, [])]), 'UTC').project(query('overall'))

    expect(result.summary.commits).toBe(1)
    expect(result.breakdown).toEqual({ language: [], directory1: [], directory2: [] })
  })

  it('merges group members and unions their files', () => {
    const result = createStatisticsCube(createSnapshot([
      commit('a', 1, [change('src/shared.ts', 4, 0)]),
      commit('b', 2, [change('src/shared.ts', 1, 1), change('src/own.ts', 1, 0)]),
      commit('c', 3, [change('docs/guide.md', 9, 0)]),
    ]), 'UTC').project({
      ...query('compare'),
      authorIds: ['group-team', 'c'],
      series: [
        { id: 'group-team', name: 'Team', authorIds: ['a', 'b'] },
        { id: 'c', name: 'C', authorIds: ['c'] },
      ],
    })

    const team: StatisticsMetrics = { commits: 2, additions: 6, deletions: 1, fileChanges: 3, uniqueFiles: 2 }
    const docs: StatisticsMetrics = { commits: 1, additions: 9, deletions: 0, fileChanges: 1, uniqueFiles: 1 }
    expect(result.breakdown.directory1).toEqual([
      { key: 'docs', metrics: docs, series: [{ authorId: 'c', metrics: docs }] },
      { key: 'src', metrics: team, series: [{ authorId: 'group-team', metrics: team }] },
    ])
  })

  it('matches the summaries, ignores the time unit, and survives serialization for any history', () => {
    fc.assert(fc.property(history(), (commits) => {
      const snapshot = createSnapshot(commits)
      const cube = createStatisticsCube(snapshot, 'UTC')
      const restored = restoreStatisticsCube(
        { ...snapshot, commits: [] },
        'UTC',
        JSON.parse(JSON.stringify(cube.serialize())) as ReturnType<typeof cube.serialize>,
      )
      for (const request of [
        query('overall'),
        { ...query('individual'), authorIds: ['a'] },
        query('compare'),
        {
          ...query('compare'),
          authorIds: ['group', 'c'],
          series: [{ id: 'group', name: 'Group', authorIds: ['a', 'b'] }, { id: 'c', name: 'C', authorIds: ['c'] }],
        },
      ]) {
        const result = cube.project(request)
        for (const dimension of dimensions) {
          const items = result.breakdown[dimension]
          expect(sums(items.map((item) => item.metrics))).toEqual(sums([result.summary]))
          expect(new Set(items.map((item) => item.key)).size).toBe(items.length)
          expect(items.every((item) => item.metrics.commits >= 1 && item.metrics.commits <= result.summary.commits)).toBe(true)
          if (request.mode === 'overall') continue
          for (const summary of result.authorSummaries) {
            expect(sums(seriesMetrics(items, summary.authorId))).toEqual(sums([summary.metrics]))
          }
          for (const item of items) {
            expect(item.series.reduce((total, own) => total + own.metrics.commits, 0)).toBe(item.metrics.commits)
          }
        }
        for (const grain of ['hour', 'week', 'month', 'year'] satisfies TimeGrain[]) {
          expect(cube.project({ ...request, grain }).breakdown).toEqual(result.breakdown)
        }
        expect(restored.project(request).breakdown).toEqual(result.breakdown)
      }
    }), { numRuns: 25, seed: 20261224 })
  })

  it.each([
    ['unknown dimension', { dimension: 'folder' }],
    ['unknown author', { authorId: 'stranger' }],
    ['negative count', { additions: -1 }],
    ['more commits than file changes', { commits: 9 }],
    ['totals that differ from the cells', { fileChanges: 7 }],
  ])('rejects a cached breakdown with %s', (_name, patch) => {
    const snapshot = createSnapshot([commit('a', 1, [change('src/a.ts', 1, 1)])])
    const serialized = createStatisticsCube(snapshot, 'UTC').serialize()
    const [first, ...rest] = serialized.breakdown
    const broken = { ...serialized, breakdown: [{ ...first!, ...patch }, ...rest] } as typeof serialized
    expect(() => restoreStatisticsCube(snapshot, 'UTC', broken)).toThrow('breakdown')
  })

  it('stores every path once and rejects references outside that list', () => {
    const snapshot = createSnapshot([
      commit('a', 1, [change('src/a.ts', 1, 1)]),
      commit('b', 2, [change('src/a.ts', 1, 1), change('src/b.ts', 1, 1)]),
    ])
    const serialized = createStatisticsCube(snapshot, 'UTC').serialize()
    expect(serialized.paths).toEqual(['src/a.ts', 'src/b.ts'])
    const [first, ...rest] = serialized.cells
    const broken = { ...serialized, cells: [{ ...first!, files: [2] }, ...rest] }
    expect(() => restoreStatisticsCube(snapshot, 'UTC', broken)).toThrow('invalid cell data')
    expect(() => restoreStatisticsCube(snapshot, 'UTC', { ...serialized, paths: ['src/a.ts', 'src/a.ts'] })).toThrow('invalid paths')
  })

  it('rejects a duplicate item and a cube written before the breakdown existed', () => {
    const snapshot = createSnapshot([commit('a', 1, [change('src/a.ts', 1, 1)])])
    const serialized = createStatisticsCube(snapshot, 'UTC').serialize()
    const duplicated = { ...serialized, breakdown: [...serialized.breakdown, serialized.breakdown[0]!] }
    expect(() => restoreStatisticsCube(snapshot, 'UTC', duplicated)).toThrow('duplicate')
    const previous = { ...serialized, schemaVersion: 1 } as unknown as typeof serialized
    expect(() => restoreStatisticsCube(snapshot, 'UTC', previous)).toThrow('does not match')
  })
})

function seriesMetrics(items: readonly BreakdownItem[], authorId: string): StatisticsMetrics[] {
  return items.flatMap((item) => item.series.filter((own) => own.authorId === authorId).map((own) => own.metrics))
}

function sums(metrics: readonly StatisticsMetrics[]) {
  const total = { additions: 0, deletions: 0, fileChanges: 0, uniqueFiles: 0 }
  for (const item of metrics) {
    total.additions += item.additions
    total.deletions += item.deletions
    total.fileChanges += item.fileChanges
    total.uniqueFiles += item.uniqueFiles
  }
  return total
}

function history(): fc.Arbitrary<GitCommitEvent[]> {
  const path = fc.constantFrom(
    'README.md', 'LICENSE', 'src/app.ts', 'src/core/a.ts', 'src/core/deep/b.ts', 'src/ui/style.css',
    'packages/one/index.js', 'packages/two/index.js', '문서/안내.md', 'assets/logo.png',
  )
  return fc.array(fc.record({
    author: fc.constantFrom(...authorIds),
    day: fc.integer({ min: 0, max: 7 }),
    changes: fc.uniqueArray(fc.record({
      path,
      additions: fc.option(fc.integer({ min: 0, max: 300 })),
      deletions: fc.integer({ min: 0, max: 300 }),
    }), { selector: (entry) => entry.path, maxLength: 5 }),
  }), { maxLength: 40 }).map((entries) => entries.map((entry) => commit(
    entry.author,
    entry.day,
    entry.changes.map((item) => ({
      path: item.path,
      additions: item.additions,
      deletions: item.additions === null ? null : item.deletions,
      binary: item.additions === null,
      renamed: false,
    })),
  )))
}

function query(mode: StatisticsQuery['mode']): StatisticsQuery {
  return { ...range, mode, authorIds: mode === 'overall' ? [] : [...authorIds], grain: 'day' }
}

function change(path: string, additions: number, deletions: number): GitFileChange {
  return { path, additions, deletions, binary: false, renamed: false }
}

function commit(authorId: string, day: number, fileChanges: readonly GitFileChange[]): GitCommitEvent {
  const authoredAtEpochSeconds = Date.parse('2025-12-28T12:00:00Z') / 1000 + day * 86_400
  return {
    hash: 'a'.repeat(40),
    parentHashes: [],
    authorId,
    authorName: authorId,
    authorEmail: `${authorId}@example.test`,
    rawAuthorName: authorId,
    rawAuthorEmail: `${authorId}@example.test`,
    authoredAtEpochSeconds,
    authoredAt: new Date(authoredAtEpochSeconds * 1000).toISOString(),
    fileChanges,
  }
}

function createSnapshot(commits: readonly GitCommitEvent[]): AnalysisSnapshot {
  return {
    schemaVersion: 1,
    repositoryId: 'fixture',
    rootPath: '/fixture',
    revision: 'HEAD',
    head: 'f'.repeat(40),
    generatedAt: '2026-01-01T00:00:00Z',
    authors: authorIds.map((id) => ({ id, name: id, email: `${id}@example.test`, aliases: [] })),
    commits,
    options: { revision: 'HEAD', from: range.from, to: range.to, includeMerges: false, excludePatterns: [] },
  }
}
