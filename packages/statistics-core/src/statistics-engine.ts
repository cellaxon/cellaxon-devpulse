import { Temporal } from '@js-temporal/polyfill'
import { directoryOf, languageOf } from './path-classification'
import type {
  AnalysisSnapshot,
  AuthorSummary,
  BreakdownDimension,
  BreakdownItem,
  CommitDistribution,
  StatisticsBreakdown,
  StatisticsMetrics,
  StatisticsQuery,
  StatisticsResult,
  StatisticsRow,
  StatisticsSeriesSelection,
  SerializedStatisticsCube,
  TimeGrain,
} from './types'

const grains: readonly TimeGrain[] = ['hour', 'day', 'week', 'month', 'year']
const breakdownDimensions: readonly BreakdownDimension[] = ['language', 'directory1', 'directory2']

interface MutableCell {
  commits: number
  additions: number
  deletions: number
  fileChanges: number
  readonly files: Set<string>
  readonly activityDays: Set<string>
}

interface BreakdownCell {
  commits: number
  additions: number
  deletions: number
  fileChanges: number
  /** Last commit counted here, so a commit touching several matching files counts once. */
  lastCommit: number
}

type BreakdownKeys = Readonly<Record<BreakdownDimension, string>>

interface BucketInfo {
  readonly key: string
  readonly start: string
  readonly label: string
}

type GrainCells = Map<string, Map<string, MutableCell>>

export class StatisticsCube {
  readonly #cells = new Map<TimeGrain, GrainCells>()
  /** Whole-period cells by dimension, author, then key. Unique files come from the yearly cells. */
  readonly #breakdown = new Map<BreakdownDimension, Map<string, Map<string, BreakdownCell>>>()
  readonly #breakdownKeys = new Map<string, BreakdownKeys>()
  /** Hour and day cells cover one day each, so they share one set per day. */
  readonly #singleDays = new Map<string, Set<string>>()

  constructor(
    readonly snapshot: AnalysisSnapshot,
    readonly timeZone: string,
    serialized?: SerializedStatisticsCube,
  ) {
    Temporal.Now.zonedDateTimeISO(timeZone)
    for (const grain of grains) this.#cells.set(grain, new Map())
    for (const dimension of breakdownDimensions) this.#breakdown.set(dimension, new Map())
    if (serialized) this.#restore(serialized)
    else snapshot.commits.forEach((commit, index) => {
      this.#addCommit(commit)
      this.#addBreakdown(commit, index)
    })
  }

  serialize(): SerializedStatisticsCube {
    const cells: SerializedStatisticsCube['cells'][number][] = []
    const pathIndexes = new Map<string, number>()
    const indexOf = (path: string): number => {
      let index = pathIndexes.get(path)
      if (index === undefined) {
        index = pathIndexes.size
        pathIndexes.set(path, index)
      }
      return index
    }
    for (const grain of grains) {
      const grainCells = this.#cells.get(grain)
      if (!grainCells) continue
      for (const [bucketKey, authorCells] of grainCells) {
        for (const [authorId, cell] of authorCells) {
          cells.push({
            grain,
            bucketKey,
            authorId,
            commits: cell.commits,
            additions: cell.additions,
            deletions: cell.deletions,
            fileChanges: cell.fileChanges,
            files: Array.from(cell.files, indexOf),
            activityDays: [...cell.activityDays],
          })
        }
      }
    }
    const breakdown: SerializedStatisticsCube['breakdown'][number][] = []
    for (const [dimension, authors] of this.#breakdown) {
      for (const [authorId, items] of authors) {
        for (const [key, { commits, additions, deletions, fileChanges }] of items) {
          breakdown.push({ dimension, key, authorId, commits, additions, deletions, fileChanges })
        }
      }
    }
    return {
      schemaVersion: 2,
      repositoryId: this.snapshot.repositoryId,
      head: this.snapshot.head,
      timeZone: this.timeZone,
      paths: [...pathIndexes.keys()],
      cells,
      breakdown,
    }
  }

  project(query: StatisticsQuery): StatisticsResult {
    validateQuery(this.snapshot, query, this.timeZone)
    const series = query.mode === 'overall'
      ? this.snapshot.authors.map((author) => ({ id: author.id, name: author.name, authorIds: [author.id] }))
      : query.series ?? query.authorIds.map((authorId) => {
        const author = this.snapshot.authors.find((candidate) => candidate.id === authorId)!
        return { id: authorId, name: author.name, authorIds: [authorId] }
      })
    const selectedAuthorIds = [...new Set(series.flatMap((selection) => selection.authorIds))]
    const bucketInfos = enumerateBuckets(query.from, query.to, query.timeZone, query.grain)
    const rows: StatisticsRow[] = []

    if (query.mode === 'overall') {
      for (const bucket of bucketInfos) {
        const cell = mergeCells(
          selectedAuthorIds.map((authorId) => this.#cell(query.grain, bucket.key, authorId)),
        )
        rows.push(toRow(bucket, null, cell))
      }
    } else {
      for (const bucket of bucketInfos) {
        for (const selection of series) {
          const cell = mergeCells(
            selection.authorIds.map((authorId) => this.#cell(query.grain, bucket.key, authorId)),
          )
          rows.push(toRow(bucket, selection.id, cell))
        }
      }
    }

    const authorSummaries = series.map((selection) => this.#seriesSummary(selection, bucketInfos, query.grain))
    const summaryCell = mergeCells(
      selectedAuthorIds.flatMap((authorId) =>
        bucketInfos.map((bucket) => this.#cell(query.grain, bucket.key, authorId)),
      ),
    )
    return {
      schemaVersion: 1,
      repositoryId: this.snapshot.repositoryId,
      head: this.snapshot.head,
      query,
      rows,
      summary: {
        ...toMetrics(summaryCell),
        activityDays: summaryCell.activityDays.size,
        participants: authorSummaries.filter((summary) => summary.metrics.commits > 0).length,
      },
      authorSummaries,
      commitDistribution: this.#commitDistribution(query, series),
      breakdown: this.#breakdownFor(selectedAuthorIds, query.mode === 'overall' ? [] : series),
      generatedAt: new Date().toISOString(),
    }
  }

  #addCommit(commit: AnalysisSnapshot['commits'][number]): void {
    const instant = Temporal.Instant.fromEpochMilliseconds(commit.authoredAtEpochSeconds * 1000)
    const bucketKeys = bucketKeysFor(instant.toZonedDateTimeISO(this.timeZone))
    let additions = 0
    let deletions = 0
    for (const change of commit.fileChanges) {
      additions += change.additions ?? 0
      deletions += change.deletions ?? 0
    }
    for (const grain of grains) {
      const grainCells = this.#cells.get(grain)
      if (!grainCells) throw new Error(`Statistics cube is missing grain ${grain}.`)
      const bucketKey = bucketKeys[grain]
      let authorCells = grainCells.get(bucketKey)
      if (!authorCells) {
        authorCells = new Map()
        grainCells.set(bucketKey, authorCells)
      }
      let cell = authorCells.get(commit.authorId)
      if (!cell) {
        cell = emptyCell(grain === 'hour' || grain === 'day' ? this.#singleDay(bucketKeys.day) : undefined)
        authorCells.set(commit.authorId, cell)
      }
      cell.commits += 1
      cell.activityDays.add(bucketKeys.day)
      cell.fileChanges += commit.fileChanges.length
      cell.additions += additions
      cell.deletions += deletions
      for (const change of commit.fileChanges) {
        cell.files.add(change.path)
      }
    }
  }

  #singleDay(day: string): Set<string> {
    let days = this.#singleDays.get(day)
    if (!days) {
      days = new Set([day])
      this.#singleDays.set(day, days)
    }
    return days
  }

  #addBreakdown(commit: AnalysisSnapshot['commits'][number], commitIndex: number): void {
    for (const change of commit.fileChanges) {
      const keys = this.#keysOf(change.path)
      for (const dimension of breakdownDimensions) {
        const items = this.#breakdownItems(dimension, commit.authorId)
        const key = keys[dimension]
        let cell = items.get(key)
        if (!cell) {
          cell = { commits: 0, additions: 0, deletions: 0, fileChanges: 0, lastCommit: -1 }
          items.set(key, cell)
        }
        if (cell.lastCommit !== commitIndex) {
          cell.commits += 1
          cell.lastCommit = commitIndex
        }
        cell.fileChanges += 1
        cell.additions += change.additions ?? 0
        cell.deletions += change.deletions ?? 0
      }
    }
  }

  #breakdownItems(dimension: BreakdownDimension, authorId: string): Map<string, BreakdownCell> {
    const authors = this.#breakdown.get(dimension)!
    let items = authors.get(authorId)
    if (!items) {
      items = new Map()
      authors.set(authorId, items)
    }
    return items
  }

  #keysOf(path: string): BreakdownKeys {
    let keys = this.#breakdownKeys.get(path)
    if (!keys) {
      keys = { language: languageOf(path), directory1: directoryOf(path, 1), directory2: directoryOf(path, 2) }
      this.#breakdownKeys.set(path, keys)
    }
    return keys
  }

  #breakdownFor(
    authorIds: readonly string[],
    series: readonly StatisticsSeriesSelection[],
  ): StatisticsBreakdown {
    const total = this.#breakdownMetrics(authorIds)
    const bySeries = series.map((selection) => ({ id: selection.id, metrics: this.#breakdownMetrics(selection.authorIds) }))
    const itemsOf = (dimension: BreakdownDimension): BreakdownItem[] =>
      [...total[dimension]].map(([key, metrics]) => ({
        key,
        metrics,
        series: bySeries.flatMap((selection) => {
          const own = selection.metrics[dimension].get(key)
          return own ? [{ authorId: selection.id, metrics: own }] : []
        }),
      })).sort(compareBreakdownItems)
    return { language: itemsOf('language'), directory1: itemsOf('directory1'), directory2: itemsOf('directory2') }
  }

  #breakdownMetrics(authorIds: readonly string[]): Record<BreakdownDimension, Map<string, StatisticsMetrics>> {
    const files = new Set<string>()
    for (const authorCells of this.#cells.get('year')!.values()) {
      for (const authorId of authorIds) {
        for (const file of authorCells.get(authorId)?.files ?? []) files.add(file)
      }
    }
    const metricsOf = (dimension: BreakdownDimension): Map<string, StatisticsMetrics> => {
      const merged = new Map<string, { -readonly [Name in keyof StatisticsMetrics]: StatisticsMetrics[Name] }>()
      for (const authorId of authorIds) {
        for (const [key, cell] of this.#breakdown.get(dimension)!.get(authorId) ?? []) {
          let metrics = merged.get(key)
          if (!metrics) {
            metrics = { commits: 0, additions: 0, deletions: 0, fileChanges: 0, uniqueFiles: 0 }
            merged.set(key, metrics)
          }
          // Every commit has one author, so member commits never overlap.
          metrics.commits += cell.commits
          metrics.additions += cell.additions
          metrics.deletions += cell.deletions
          metrics.fileChanges += cell.fileChanges
        }
      }
      for (const file of files) {
        const metrics = merged.get(this.#keysOf(file)[dimension])
        if (!metrics) throw new Error('Statistics breakdown does not cover every changed file.')
        metrics.uniqueFiles += 1
      }
      return merged
    }
    return { language: metricsOf('language'), directory1: metricsOf('directory1'), directory2: metricsOf('directory2') }
  }

  #restore(serialized: SerializedStatisticsCube): void {
    if (
      serialized.schemaVersion !== 2 ||
      serialized.repositoryId !== this.snapshot.repositoryId ||
      serialized.head !== this.snapshot.head ||
      serialized.timeZone !== this.timeZone
    ) {
      throw new Error('Serialized statistics cube does not match the analysis snapshot.')
    }
    const { paths } = serialized
    if (!Array.isArray(paths) || !paths.every((path) => typeof path === 'string') || new Set(paths).size !== paths.length) {
      throw new Error('Serialized statistics cube contains invalid paths.')
    }
    const knownAuthors = new Set(this.snapshot.authors.map((author) => author.id))
    for (const item of serialized.cells) {
      if (
        !grains.includes(item.grain) ||
        !knownAuthors.has(item.authorId) ||
        typeof item.bucketKey !== 'string' ||
        item.bucketKey.length > 100 ||
        ![item.commits, item.additions, item.deletions, item.fileChanges].every(isNonNegativeSafeInteger) ||
        !Array.isArray(item.files) ||
        !item.files.every((file) => isNonNegativeSafeInteger(file) && file < paths.length) ||
        !Array.isArray(item.activityDays) ||
        !item.activityDays.every((day) => typeof day === 'string')
      ) {
        throw new Error('Serialized statistics cube contains invalid cell data.')
      }
      const grainCells = this.#cells.get(item.grain)!
      let authorCells = grainCells.get(item.bucketKey)
      if (!authorCells) {
        authorCells = new Map()
        grainCells.set(item.bucketKey, authorCells)
      }
      if (authorCells.has(item.authorId)) throw new Error('Serialized statistics cube contains a duplicate cell.')
      authorCells.set(item.authorId, {
        commits: item.commits,
        additions: item.additions,
        deletions: item.deletions,
        fileChanges: item.fileChanges,
        files: new Set(item.files.map((file) => serialized.paths[file]!)),
        activityDays: item.activityDays.length === 1 ? this.#singleDay(item.activityDays[0]!) : new Set(item.activityDays),
      })
    }
    this.#restoreBreakdown(serialized.breakdown, knownAuthors)
  }

  #restoreBreakdown(breakdown: SerializedStatisticsCube['breakdown'], knownAuthors: ReadonlySet<string>): void {
    if (!Array.isArray(breakdown)) throw new Error('Serialized statistics cube has no breakdown.')
    for (const item of breakdown as SerializedStatisticsCube['breakdown']) {
      const { dimension, key, authorId, commits, additions, deletions, fileChanges } = item
      if (
        !breakdownDimensions.includes(dimension) ||
        !knownAuthors.has(authorId) ||
        typeof key !== 'string' ||
        ![commits, additions, deletions, fileChanges].every(isNonNegativeSafeInteger) ||
        commits < 1 ||
        fileChanges < commits
      ) {
        throw new Error('Serialized statistics cube contains invalid breakdown data.')
      }
      const items = this.#breakdownItems(dimension, authorId)
      if (items.has(key)) throw new Error('Serialized statistics cube contains a duplicate breakdown item.')
      items.set(key, { commits, additions, deletions, fileChanges, lastCommit: -1 })
    }
    // Reject payloads whose breakdown no longer adds up to the cells it is shown next to.
    const expected = new Map<string, number>()
    for (const authorCells of this.#cells.get('year')!.values()) {
      for (const [authorId, cell] of authorCells) expected.set(authorId, (expected.get(authorId) ?? 0) + cell.fileChanges)
    }
    for (const dimension of breakdownDimensions) {
      for (const authorId of knownAuthors) {
        let fileChanges = 0
        for (const cell of this.#breakdown.get(dimension)!.get(authorId)?.values() ?? []) fileChanges += cell.fileChanges
        if (fileChanges !== (expected.get(authorId) ?? 0)) {
          throw new Error('Serialized statistics breakdown does not match its cells.')
        }
      }
    }
  }

  #cell(grain: TimeGrain, bucketKey: string, authorId: string): MutableCell | undefined {
    return this.#cells.get(grain)?.get(bucketKey)?.get(authorId)
  }

  #seriesSummary(
    selection: StatisticsSeriesSelection,
    buckets: readonly BucketInfo[],
    grain: TimeGrain,
  ): AuthorSummary {
    const cell = mergeCells(selection.authorIds.flatMap((authorId) =>
      buckets.map((bucket) => this.#cell(grain, bucket.key, authorId)),
    ))
    return {
      authorId: selection.id,
      authorName: selection.name,
      metrics: toMetrics(cell),
      activityDays: cell.activityDays.size,
    }
  }

  #commitDistribution(
    query: StatisticsQuery,
    series: readonly StatisticsSeriesSelection[],
  ): CommitDistribution {
    const distributionSeries: readonly {
      readonly id: string | null
      readonly authorIds: readonly string[]
    }[] = query.mode === 'overall'
      ? [{ id: null, authorIds: series.flatMap((selection) => selection.authorIds) }]
      : series
    const from = Temporal.Instant.from(query.from)
    const to = Temporal.Instant.from(query.to)
    const hourTotals = new Map(distributionSeries.map((selection) => [selection.id, Array<number>(24).fill(0)]))
    const weekdayTotals = new Map(distributionSeries.map((selection) => [selection.id, Array<number>(7).fill(0)]))
    const weekdayHourTotals = new Map(distributionSeries.map((selection) => [selection.id, Array<number>(7 * 24).fill(0)]))
    const hourCells = this.#cells.get('hour')
    if (!hourCells) throw new Error('Statistics cube is missing hour cells.')
    for (const [bucketKey, authorCells] of hourCells) {
      const bucketStart = Temporal.Instant.from(bucketKey)
      if (Temporal.Instant.compare(bucketStart, to) > 0 || Temporal.Instant.compare(bucketStart.add({ hours: 1 }), from) <= 0) continue
      const hour = Number(bucketKey.slice(11, 13))
      const weekday = Temporal.PlainDate.from(bucketKey.slice(0, 10)).dayOfWeek - 1
      if (!Number.isInteger(hour) || hour < 0 || hour > 23) continue
      for (const selection of distributionSeries) {
        let commits = 0
        for (const authorId of selection.authorIds) commits += authorCells.get(authorId)?.commits ?? 0
        const hours = hourTotals.get(selection.id)
        const weekdays = weekdayTotals.get(selection.id)
        const weekdayHours = weekdayHourTotals.get(selection.id)
        if (!hours || !weekdays || !weekdayHours) throw new Error('Commit distribution series is missing.')
        hours[hour] = (hours[hour] ?? 0) + commits
        weekdays[weekday] = (weekdays[weekday] ?? 0) + commits
        const weekdayHourIndex = weekday * 24 + hour
        weekdayHours[weekdayHourIndex] = (weekdayHours[weekdayHourIndex] ?? 0) + commits
      }
    }
    return {
      byHour: Array.from({ length: 24 }, (_, hour) => distributionSeries.map((selection) => ({
        bucketKey: String(hour).padStart(2, '0'),
        authorId: selection.id,
        commits: hourTotals.get(selection.id)![hour]!,
      }))).flat(),
      byWeekday: Array.from({ length: 7 }, (_, weekday) => distributionSeries.map((selection) => ({
        bucketKey: String(weekday + 1),
        authorId: selection.id,
        commits: weekdayTotals.get(selection.id)![weekday]!,
      }))).flat(),
      byWeekdayHour: Array.from({ length: 7 }, (_, weekday) => Array.from({ length: 24 }, (_, hour) =>
        distributionSeries.map((selection) => ({
          weekday: weekday + 1,
          hour,
          authorId: selection.id,
          commits: weekdayHourTotals.get(selection.id)![weekday * 24 + hour]!,
        }))).flat()).flat(),
    }
  }
}

function compareBreakdownItems(left: BreakdownItem, right: BreakdownItem): number {
  return (right.metrics.additions + right.metrics.deletions) - (left.metrics.additions + left.metrics.deletions) ||
    right.metrics.fileChanges - left.metrics.fileChanges ||
    (left.key < right.key ? -1 : left.key > right.key ? 1 : 0)
}

function isNonNegativeSafeInteger(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0
}

export function createStatisticsCube(snapshot: AnalysisSnapshot, timeZone: string): StatisticsCube {
  return new StatisticsCube(snapshot, timeZone)
}

export function restoreStatisticsCube(
  snapshot: AnalysisSnapshot,
  timeZone: string,
  serialized: SerializedStatisticsCube,
): StatisticsCube {
  return new StatisticsCube(snapshot, timeZone, serialized)
}

export function createRecentRange(timeZone: string, days: number, now = Temporal.Now.instant()): {
  readonly from: string
  readonly to: string
} {
  if (!Number.isSafeInteger(days) || days < 1) throw new Error('Recent range days must be a positive integer.')
  const current = now.toZonedDateTimeISO(timeZone)
  return {
    from: current.startOfDay().subtract({ days: days - 1 }).toInstant().toString(),
    to: now.toString(),
  }
}

export function createCalendarRange(
  timeZone: string,
  fromDate: string,
  toDate: string,
  now = Temporal.Now.instant(),
): { readonly from: string; readonly to: string } {
  const from = Temporal.PlainDate.from(fromDate)
  const to = Temporal.PlainDate.from(toDate)
  if (Temporal.PlainDate.compare(from, to) > 0) throw new Error('Custom range start date must not be after its end date.')
  const today = now.toZonedDateTimeISO(timeZone).toPlainDate()
  if (Temporal.PlainDate.compare(to, today) > 0) throw new Error('Custom range end date must not be in the future.')
  const fromInstant = from.toZonedDateTime({ timeZone, plainTime: '00:00' }).toInstant()
  const requestedEnd = to.add({ days: 1 })
    .toZonedDateTime({ timeZone, plainTime: '00:00' })
    .toInstant()
    .subtract({ milliseconds: 1 })
  return {
    from: fromInstant.toString(),
    to: Temporal.Instant.compare(requestedEnd, now) > 0 ? now.toString() : requestedEnd.toString(),
  }
}

export function calendarDayCount(from: string, to: string, timeZone: string): number {
  const start = Temporal.Instant.from(from).toZonedDateTimeISO(timeZone).toPlainDate()
  const end = Temporal.Instant.from(to).toZonedDateTimeISO(timeZone).toPlainDate()
  if (Temporal.PlainDate.compare(start, end) > 0) throw new Error('Range start must not be after its end.')
  return start.until(end, { largestUnit: 'day' }).days + 1
}

function validateQuery(snapshot: AnalysisSnapshot, query: StatisticsQuery, cubeTimeZone: string): void {
  if (query.timeZone !== cubeTimeZone) throw new Error('Query time zone does not match the statistics cube.')
  const uniqueAuthors = [...new Set(query.authorIds)]
  if (uniqueAuthors.length !== query.authorIds.length) throw new Error('Author selections must be unique.')
  if (query.mode === 'overall' && query.authorIds.length !== 0) throw new Error('Overall mode cannot select authors.')
  if (query.mode === 'individual' && query.authorIds.length !== 1) throw new Error('Individual mode requires one author.')
  if (query.mode === 'compare' && query.authorIds.length < 2) throw new Error('Compare mode requires at least two authors.')
  const knownAuthors = new Set(snapshot.authors.map((author) => author.id))
  if (query.series) {
    if (query.mode === 'overall') throw new Error('Overall mode cannot define custom series.')
    if (query.series.length !== query.authorIds.length) throw new Error('Custom series must match selected IDs.')
    const memberIds = new Set<string>()
    query.series.forEach((series, index) => {
      if (series.id !== query.authorIds[index]) throw new Error('Custom series order must match selected IDs.')
      if (!series.name.trim()) throw new Error('Custom series names cannot be empty.')
      if (knownAuthors.has(series.id) && (series.authorIds.length !== 1 || series.authorIds[0] !== series.id)) {
        throw new Error('Author series IDs must refer to their own author ID.')
      }
      if (series.authorIds.length === 0 || new Set(series.authorIds).size !== series.authorIds.length) {
        throw new Error('Custom series must contain unique author IDs.')
      }
      for (const authorId of series.authorIds) {
        if (!knownAuthors.has(authorId)) throw new Error(`Unknown author ID: ${authorId}.`)
        if (memberIds.has(authorId)) throw new Error('Custom series cannot overlap author IDs.')
        memberIds.add(authorId)
      }
    })
  } else {
    for (const authorId of query.authorIds) {
      if (!knownAuthors.has(authorId)) throw new Error(`Unknown author ID: ${authorId}.`)
    }
  }
  const from = Temporal.Instant.from(query.from)
  const to = Temporal.Instant.from(query.to)
  if (Temporal.Instant.compare(from, to) > 0) throw new Error('Query range start must not be after its end.')
  if (
    snapshot.options.from &&
    Temporal.Instant.compare(from, Temporal.Instant.from(snapshot.options.from)) !== 0
  ) {
    throw new Error('Query range start must match the collected snapshot range.')
  }
  if (snapshot.options.to && Temporal.Instant.compare(to, Temporal.Instant.from(snapshot.options.to)) !== 0) {
    throw new Error('Query range end must match the collected snapshot range.')
  }
}

function enumerateBuckets(from: string, to: string, timeZone: string, grain: TimeGrain): readonly BucketInfo[] {
  const end = Temporal.Instant.from(to)
  let cursor = startOfBucket(Temporal.Instant.from(from), timeZone, grain)
  const buckets: BucketInfo[] = []
  while (Temporal.Instant.compare(cursor.toInstant(), end) <= 0) {
    buckets.push(bucketFor(cursor.toInstant(), timeZone, grain))
    cursor = addBucket(cursor, grain)
    if (buckets.length > 100_000) throw new Error('Query creates more than 100,000 time buckets.')
  }
  return buckets
}

function startOfBucket(
  instant: Temporal.Instant,
  timeZone: string,
  grain: TimeGrain,
): Temporal.ZonedDateTime {
  const value = instant.toZonedDateTimeISO(timeZone)
  if (grain === 'hour') return value.with({ minute: 0, second: 0, millisecond: 0, microsecond: 0, nanosecond: 0 })
  if (grain === 'day') return value.startOfDay()
  if (grain === 'week') return value.startOfDay().subtract({ days: value.dayOfWeek - 1 })
  if (grain === 'month') return value.with({ day: 1 }).startOfDay()
  return value.with({ month: 1, day: 1 }).startOfDay()
}

function addBucket(value: Temporal.ZonedDateTime, grain: TimeGrain): Temporal.ZonedDateTime {
  if (grain === 'hour') return value.add({ hours: 1 })
  if (grain === 'day') return value.add({ days: 1 })
  if (grain === 'week') return value.add({ weeks: 1 })
  if (grain === 'month') return value.add({ months: 1 })
  return value.add({ years: 1 })
}

function bucketFor(instant: Temporal.Instant, timeZone: string, grain: TimeGrain): BucketInfo {
  const value = startOfBucket(instant, timeZone, grain)
  const year = String(value.year).padStart(4, '0')
  const month = String(value.month).padStart(2, '0')
  const day = String(value.day).padStart(2, '0')
  const hour = String(value.hour).padStart(2, '0')
  if (grain === 'hour') {
    return {
      key: `${year}-${month}-${day}T${hour}:00${value.offset}`,
      start: value.toInstant().toString(),
      label: `${year}-${month}-${day} ${hour}:00 (${value.offset})`,
    }
  }
  if (grain === 'day') return { key: `${year}-${month}-${day}`, start: value.toInstant().toString(), label: `${year}-${month}-${day}` }
  if (grain === 'week') {
    const week = String(value.weekOfYear).padStart(2, '0')
    const weekYear = value.yearOfWeek
    return { key: `${weekYear}-W${week}`, start: value.toInstant().toString(), label: `${weekYear}-W${week}` }
  }
  if (grain === 'month') return { key: `${year}-${month}`, start: value.toInstant().toString(), label: `${year}-${month}` }
  return { key: year, start: value.toInstant().toString(), label: year }
}

function bucketKeysFor(value: Temporal.ZonedDateTime): Record<TimeGrain, string> {
  const year = String(value.year).padStart(4, '0')
  const month = String(value.month).padStart(2, '0')
  const day = String(value.day).padStart(2, '0')
  const hour = String(value.hour).padStart(2, '0')
  const week = String(value.weekOfYear).padStart(2, '0')
  return {
    hour: `${year}-${month}-${day}T${hour}:00${value.offset}`,
    day: `${year}-${month}-${day}`,
    week: `${value.yearOfWeek}-W${week}`,
    month: `${year}-${month}`,
    year,
  }
}

function emptyCell(activityDays = new Set<string>()): MutableCell {
  return { commits: 0, additions: 0, deletions: 0, fileChanges: 0, files: new Set(), activityDays }
}

function mergeCells(cells: readonly (MutableCell | undefined)[]): MutableCell {
  const merged = emptyCell()
  for (const cell of cells) {
    if (!cell) continue
    merged.commits += cell.commits
    merged.additions += cell.additions
    merged.deletions += cell.deletions
    merged.fileChanges += cell.fileChanges
    for (const file of cell.files) merged.files.add(file)
    for (const day of cell.activityDays) merged.activityDays.add(day)
  }
  return merged
}

function toMetrics(cell?: MutableCell): StatisticsMetrics {
  return {
    commits: cell?.commits ?? 0,
    additions: cell?.additions ?? 0,
    deletions: cell?.deletions ?? 0,
    fileChanges: cell?.fileChanges ?? 0,
    uniqueFiles: cell?.files.size ?? 0,
  }
}

function toRow(bucket: BucketInfo, authorId: string | null, cell?: MutableCell): StatisticsRow {
  return {
    bucketKey: bucket.key,
    bucketStart: bucket.start,
    bucketLabel: bucket.label,
    authorId,
    metrics: toMetrics(cell),
  }
}
