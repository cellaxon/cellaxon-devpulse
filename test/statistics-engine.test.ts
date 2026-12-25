import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { authorIdFromEmail } from '../packages/statistics-core/src/author'
import {
  calendarDayCount,
  createCalendarRange,
  createRecentRange,
  createStatisticsCube,
  restoreStatisticsCube,
} from '../packages/statistics-core/src/statistics-engine'
import { Temporal } from '@js-temporal/polyfill'
import type { AnalysisSnapshot, GitCommitEvent, GitFileChange, StatisticsQuery } from '../packages/statistics-core/src/types'

const firstAuthor = authorIdFromEmail('first@example.test')
const secondAuthor = authorIdFromEmail('second@example.test')

describe('statistics engine', () => {
  it('distinguishes repeated DST hours and keeps zero-filled author axes aligned', () => {
    const snapshot = createSnapshot([
      createCommit('a', firstAuthor, 'First', '2025-11-02T05:30:00Z', [change('shared.ts', 3, 1)]),
      createCommit('b', secondAuthor, 'Second', '2025-11-02T06:30:00Z', [change('shared.ts', 2, 2)]),
    ])
    const result = createStatisticsCube(snapshot, 'America/New_York').project({
      mode: 'compare',
      authorIds: [firstAuthor, secondAuthor],
      grain: 'hour',
      from: '2025-11-02T05:00:00Z',
      to: '2025-11-02T06:59:59Z',
      timeZone: 'America/New_York',
    })

    expect(new Set(result.rows.map((row) => row.bucketKey)).size).toBe(2)
    expect(result.rows).toHaveLength(4)
    expect(result.rows.map((row) => row.bucketKey)).toContain('2025-11-02T01:00-04:00')
    expect(result.rows.map((row) => row.bucketKey)).toContain('2025-11-02T01:00-05:00')
    expect(result.summary.uniqueFiles).toBe(1)
    expect(result.summary.fileChanges).toBe(2)
    expect(result.summary.participants).toBe(2)
  })

  it('uses ISO week-year boundaries and derives overall aggregation without duplicate files', () => {
    const snapshot = createSnapshot([
      createCommit('a', firstAuthor, 'First', '2024-12-31T12:00:00Z', [change('shared.ts', 4, 0)]),
      createCommit('b', secondAuthor, 'Second', '2025-01-01T12:00:00Z', [change('shared.ts', 0, 2)]),
    ])
    const result = createStatisticsCube(snapshot, 'Asia/Seoul').project({
      mode: 'overall',
      authorIds: [],
      grain: 'week',
      from: '2024-12-29T15:00:00Z',
      to: '2025-01-05T14:59:59Z',
      timeZone: 'Asia/Seoul',
    })

    expect(result.rows.map((row) => row.bucketKey)).toEqual(['2025-W01'])
    expect(result.rows[0]?.metrics.commits).toBe(2)
    expect(result.rows[0]?.metrics.uniqueFiles).toBe(1)
    expect(result.summary.activityDays).toBe(2)
    expect(result.commitDistribution.byHour.reduce((total, row) => total + row.commits, 0)).toBe(2)
    expect(result.commitDistribution.byHour.every((row) => row.authorId === null)).toBe(true)
  })

  it('restores a serialized multi-grain cube without replaying raw commits', () => {
    const snapshot = createSnapshot([
      createCommit('a', firstAuthor, 'First', '2026-01-01T12:00:00Z', [change('shared.ts', 4, 1)]),
      createCommit('b', secondAuthor, 'Second', '2026-01-02T12:00:00Z', [change('shared.ts', 2, 3)]),
    ])
    const cube = createStatisticsCube(snapshot, 'UTC')
    const restored = restoreStatisticsCube({ ...snapshot, commits: [] }, 'UTC', cube.serialize())
    const query: StatisticsQuery = {
      mode: 'compare',
      authorIds: [firstAuthor, secondAuthor],
      grain: 'day',
      from: '2026-01-01T00:00:00Z',
      to: '2026-01-02T23:59:59Z',
      timeZone: 'UTC',
    }
    const expected = cube.project(query)
    const actual = restored.project(query)
    expect(actual.rows).toEqual(expected.rows)
    expect(actual.summary).toEqual(expected.summary)
    expect(actual.authorSummaries).toEqual(expected.authorSummaries)
    expect(actual.commitDistribution).toEqual(expected.commitDistribution)
  })

  it('preserves the requested author order across every comparison bucket', () => {
    const snapshot = createSnapshot([
      createCommit('a', firstAuthor, 'First', '2026-01-01T12:00:00Z', []),
      createCommit('b', secondAuthor, 'Second', '2026-01-01T13:00:00Z', []),
    ])
    const result = createStatisticsCube(snapshot, 'UTC').project({
      mode: 'compare',
      authorIds: [secondAuthor, firstAuthor],
      grain: 'day',
      from: '2026-01-01T00:00:00Z',
      to: '2026-01-02T23:59:59Z',
      timeZone: 'UTC',
    })

    expect(result.rows.map((row) => row.authorId)).toEqual([
      secondAuthor,
      firstAuthor,
      secondAuthor,
      firstAuthor,
    ])
  })

  it('aggregates multiple Git identities into one logical group without double-counting sets', () => {
    const snapshot = createSnapshot([
      createCommit('a', firstAuthor, 'First', '2026-01-01T10:00:00Z', [change('shared.ts', 4, 1)]),
      createCommit('b', secondAuthor, 'Second', '2026-01-01T12:00:00Z', [
        change('shared.ts', 2, 0),
        change('other.ts', 3, 2),
      ]),
    ])
    const result = createStatisticsCube(snapshot, 'UTC').project({
      mode: 'individual',
      authorIds: ['group-team'],
      series: [{ id: 'group-team', name: 'Team', authorIds: [firstAuthor, secondAuthor] }],
      grain: 'day',
      from: '2026-01-01T00:00:00Z',
      to: '2026-01-01T23:59:59Z',
      timeZone: 'UTC',
    })

    expect(result.rows[0]).toMatchObject({
      authorId: 'group-team',
      metrics: { commits: 2, additions: 9, deletions: 3, fileChanges: 3, uniqueFiles: 2 },
    })
    expect(result.summary.activityDays).toBe(1)
    expect(result.summary.participants).toBe(1)
    expect(result.authorSummaries[0]).toMatchObject({ authorId: 'group-team', authorName: 'Team' })
    expect(result.commitDistribution.byHour.find((row) => row.bucketKey === '10')).toMatchObject({ authorId: 'group-team', commits: 1 })
    expect(result.commitDistribution.byHour.find((row) => row.bucketKey === '12')).toMatchObject({ authorId: 'group-team', commits: 1 })
  })

  it('derives local hour and ISO weekday distributions only from the selected period', () => {
    const snapshot = createSnapshot([
      createCommit('a', firstAuthor, 'First', '2026-01-04T15:30:00Z', []),
      createCommit('b', firstAuthor, 'First', '2026-01-05T05:00:00Z', []),
      createCommit('c', firstAuthor, 'First', '2026-01-06T05:00:00Z', []),
    ])
    const result = createStatisticsCube(snapshot, 'Asia/Seoul').project({
      mode: 'individual',
      authorIds: [firstAuthor],
      grain: 'day',
      from: '2026-01-04T15:00:00Z',
      to: '2026-01-05T14:59:59Z',
      timeZone: 'Asia/Seoul',
    })

    expect(result.commitDistribution.byHour).toHaveLength(24)
    expect(result.commitDistribution.byWeekday).toHaveLength(7)
    expect(result.commitDistribution.byWeekdayHour).toHaveLength(7 * 24)
    expect(result.commitDistribution.byHour.find((row) => row.bucketKey === '00')?.commits).toBe(1)
    expect(result.commitDistribution.byHour.find((row) => row.bucketKey === '14')?.commits).toBe(1)
    expect(result.commitDistribution.byWeekday.find((row) => row.bucketKey === '1')?.commits).toBe(2)
    expect(result.commitDistribution.byWeekday.find((row) => row.bucketKey === '2')?.commits).toBe(0)
    expect(result.commitDistribution.byWeekdayHour.reduce((total, row) => total + row.commits, 0)).toBe(2)
    expect(result.commitDistribution.byWeekdayHour.find((row) => row.weekday === 1 && row.hour === 0)?.commits).toBe(1)
    expect(result.commitDistribution.byWeekdayHour.find((row) => row.weekday === 1 && row.hour === 14)?.commits).toBe(1)
    expect(result.commitDistribution.byWeekdayHour.find((row) => row.weekday === 2 && row.hour === 0)?.commits).toBe(0)
  })

  it('rejects logical series whose underlying Git identities overlap', () => {
    const snapshot = createSnapshot([
      createCommit('a', firstAuthor, 'First', '2026-01-01T10:00:00Z', []),
      createCommit('b', secondAuthor, 'Second', '2026-01-01T12:00:00Z', []),
    ])
    expect(() => createStatisticsCube(snapshot, 'UTC').project({
      mode: 'compare',
      authorIds: ['group-a', 'group-b'],
      series: [
        { id: 'group-a', name: 'A', authorIds: [firstAuthor] },
        { id: 'group-b', name: 'B', authorIds: [firstAuthor, secondAuthor] },
      ],
      grain: 'day',
      from: '2026-01-01T00:00:00Z',
      to: '2026-01-01T23:59:59Z',
      timeZone: 'UTC',
    })).toThrow('cannot overlap')
  })

  it('rejects mode and author selections that disagree', () => {
    const snapshot = createSnapshot([createCommit('a', firstAuthor, 'First', '2026-01-01T00:00:00Z', [])])
    const cube = createStatisticsCube(snapshot, 'UTC')
    const query: StatisticsQuery = {
      mode: 'compare',
      authorIds: [firstAuthor],
      grain: 'day',
      from: '2026-01-01T00:00:00Z',
      to: '2026-01-02T00:00:00Z',
      timeZone: 'UTC',
    }

    expect(() => cube.project(query)).toThrow('Compare mode requires at least two authors')
  })

  it('creates an inclusive recent calendar-day range in the report time zone', () => {
    const range = createRecentRange('Asia/Seoul', 2, Temporal.Instant.from('2026-07-15T03:34:56Z'))

    expect(range).toEqual({ from: '2026-07-13T15:00:00Z', to: '2026-07-15T03:34:56Z' })
  })

  it('creates custom local-calendar ranges across DST and counts calendar days', () => {
    const now = Temporal.Instant.from('2026-03-10T12:00:00Z')
    const range = createCalendarRange('America/New_York', '2026-03-07', '2026-03-09', now)

    expect(range).toEqual({ from: '2026-03-07T05:00:00Z', to: '2026-03-10T03:59:59.999Z' })
    expect(calendarDayCount(range.from, range.to, 'America/New_York')).toBe(3)
  })

  it('rejects reversed and future custom calendar ranges', () => {
    const now = Temporal.Instant.from('2026-07-15T03:00:00Z')
    expect(() => createCalendarRange('Asia/Seoul', '2026-07-15', '2026-07-14', now)).toThrow('start date')
    expect(() => createCalendarRange('Asia/Seoul', '2026-07-15', '2026-07-16', now)).toThrow('future')
  })

  it.each([
    { grain: 'day' as const, from: '2026-01-01T00:00:00Z', to: '2026-01-03T23:59:59Z', count: 3 },
    { grain: 'month' as const, from: '2026-01-01T00:00:00Z', to: '2026-03-31T23:59:59Z', count: 3 },
    { grain: 'year' as const, from: '2025-01-01T00:00:00Z', to: '2027-12-31T23:59:59Z', count: 3 },
  ])('zero-fills $grain buckets across an empty range', ({ grain, from, to, count }) => {
    const snapshot = createSnapshot([createCommit('a', firstAuthor, 'First', '2026-01-02T12:00:00Z', [])])
    const result = createStatisticsCube(snapshot, 'UTC').project({
      mode: 'individual',
      authorIds: [firstAuthor],
      grain,
      from,
      to,
      timeZone: 'UTC',
    })

    expect(result.rows).toHaveLength(count)
  })

  it('keeps overall and all-author compare totals equal for additive metrics', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            authorIndex: fc.integer({ min: 0, max: 2 }),
            day: fc.integer({ min: 1, max: 28 }),
            additions: fc.integer({ min: 0, max: 500 }),
            deletions: fc.integer({ min: 0, max: 500 }),
            fileIndex: fc.integer({ min: 0, max: 4 }),
          }),
          { maxLength: 80 },
        ),
        (generated) => {
          const ids = [firstAuthor, secondAuthor, authorIdFromEmail('third@example.test')]
          const names = ['First', 'Second', 'Third']
          const required = ids.map((authorId, index) => ({
            authorIndex: index,
            day: index + 1,
            additions: 1,
            deletions: 0,
            fileIndex: index,
          }))
          const commits = [...required, ...generated].map((entry, index) =>
            createCommit(
              String.fromCharCode(97 + (index % 26)),
              ids[entry.authorIndex] ?? ids[0]!,
              names[entry.authorIndex] ?? names[0]!,
              `2026-01-${String(entry.day).padStart(2, '0')}T12:00:00Z`,
              [change(`file-${entry.fileIndex}.ts`, entry.additions, entry.deletions)],
            ),
          )
          const snapshot = createSnapshot(commits)
          const cube = createStatisticsCube(snapshot, 'UTC')
          const base = {
            grain: 'day' as const,
            from: '2026-01-01T00:00:00Z',
            to: '2026-01-31T23:59:59Z',
            timeZone: 'UTC',
          }
          const overall = cube.project({ ...base, mode: 'overall', authorIds: [] })
          const compare = cube.project({ ...base, mode: 'compare', authorIds: ids })

          expect(compare.summary).toEqual(overall.summary)
        },
      ),
      { numRuns: 100, seed: 20260715 },
    )
  })
})

function createSnapshot(commits: readonly GitCommitEvent[]): AnalysisSnapshot {
  const authors = [
    { id: firstAuthor, name: 'First', email: 'first@example.test', aliases: [] },
    { id: secondAuthor, name: 'Second', email: 'second@example.test', aliases: [] },
    { id: authorIdFromEmail('third@example.test'), name: 'Third', email: 'third@example.test', aliases: [] },
  ].filter((author) => commits.some((commit) => commit.authorId === author.id))
  return {
    schemaVersion: 1,
    repositoryId: 'fixture',
    rootPath: '/fixture',
    revision: 'HEAD',
    head: 'f'.repeat(40),
    generatedAt: '2026-01-01T00:00:00Z',
    authors,
    commits,
    options: { revision: 'HEAD', includeMerges: false, excludePatterns: [] },
  }
}

function createCommit(
  hashSeed: string,
  authorId: string,
  authorName: string,
  instant: string,
  fileChanges: readonly GitFileChange[],
): GitCommitEvent {
  const date = new Date(instant)
  return {
    hash: hashSeed.repeat(40),
    parentHashes: [],
    authorId,
    authorName,
    authorEmail: `${authorName.toLocaleLowerCase('en-US')}@example.test`,
    rawAuthorName: authorName,
    rawAuthorEmail: `${authorName.toLocaleLowerCase('en-US')}@example.test`,
    authoredAtEpochSeconds: Math.floor(date.getTime() / 1000),
    authoredAt: date.toISOString(),
    fileChanges,
  }
}

function change(filePath: string, additions: number, deletions: number): GitFileChange {
  return { path: filePath, additions, deletions, binary: false, renamed: false }
}
