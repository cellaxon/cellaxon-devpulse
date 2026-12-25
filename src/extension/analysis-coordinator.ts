import type {
  AnalysisPreset,
  DashboardAnalysisMetadata,
  DashboardAuthor,
  DashboardSettings,
  DashboardState,
  RevisionScope,
} from '@cellaxon/devpulse-dashboard-contract'
import { analysisRangeLimitDays } from '@cellaxon/devpulse-dashboard-contract'
import {
  GitCommandCancelledError,
  calendarDayCount,
  normalizeExcludePatterns,
  collectGitHistory,
  collectGitStateFingerprint,
  createCalendarRange,
  createRecentRange,
  createStatisticsCube,
  isCalendarPeriodPreset,
  resolveCalendarPeriod,
  restoreStatisticsCube,
} from '@cellaxon/devpulse-statistics-core'
import type {
  AnalysisSnapshot,
  StatisticsCube,
  StatisticsMode,
  StatisticsResult,
  StatisticsSeriesSelection,
  TimeGrain,
} from '@cellaxon/devpulse-statistics-core'
import type { RepositoryContext } from './repository-context'
import { CacheDatabase } from './cache-database'
import { LocalizedError } from './localized-error'

/** Default line-statistics exclusions; mirrored by `cellaxonDevPulse.analysis.excludePatterns` in package.json. */
export const defaultExcludePatterns = [
  '**/package-lock.json',
  '**/pnpm-lock.yaml',
  '**/yarn.lock',
  '**/dist/**',
  '**/build/**',
] as const

export interface AnalysisRequest {
  readonly preset: AnalysisPreset
  readonly fromDate?: string
  readonly toDate?: string
  readonly revision: RevisionScope
  readonly includeMerges: boolean
  readonly selection?: QueryRequest
}

export interface QueryRequest {
  readonly mode: StatisticsMode
  readonly authorIds: readonly string[]
  readonly series?: readonly StatisticsSeriesSelection[]
  readonly grain: TimeGrain
}

interface AnalysisSession {
  readonly repository: RepositoryContext
  readonly authors: readonly DashboardAuthor[]
  readonly currentAuthorId?: string
  settings: DashboardSettings
  readonly cube: StatisticsCube
  readonly analysis: DashboardAnalysisMetadata
  result: StatisticsResult
}

export class AnalysisCoordinator {
  readonly #sessions = new Map<string, AnalysisSession>()

  constructor(
    readonly cache?: CacheDatabase,
    readonly excludePatterns: () => readonly string[] = () => defaultExcludePatterns,
  ) {}

  async analyze(
    repository: RepositoryContext,
    request: AnalysisRequest,
    signal?: AbortSignal,
    forceRefresh = false,
  ): Promise<DashboardState> {
    const startedAt = performance.now()
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
    const grain = request.selection?.grain ?? 'day'
    const range = analysisRange(request, timeZone)
    if (range) assertRangeWithinGrainLimit(range.from, range.to, timeZone, grain)
    else if (grain !== 'year') throw new LocalizedError('All history can only be analyzed with the yearly unit.')
    const excludePatterns = normalizeExcludePatterns(this.excludePatterns())
    const repositoryFingerprint = await collectGitStateFingerprint(repository.rootPath, request.revision, signal)
    const cacheKey = this.cache?.key({
      // v3: language and directory breakdown.
      schemaVersion: 3,
      repositoryId: repository.repositoryId,
      rootPath: repository.rootPath,
      repositoryFingerprint,
      preset: request.preset,
      revision: request.revision,
      includeMerges: request.includeMerges,
      excludePatterns,
      timeZone,
      rangeAnchor: range?.rangeAnchor ?? 'all',
    })
    const freshTo = range?.to ?? new Date().toISOString()
    let cacheHit = !forceRefresh && cacheKey ? await this.cache?.get(cacheKey) : undefined
    let snapshot: AnalysisSnapshot | undefined
    let cube: StatisticsCube | undefined
    if (cacheHit) {
      try {
        snapshot = cacheHit.analysis.snapshot
        cube = restoreStatisticsCube(snapshot, timeZone, cacheHit.analysis.cube)
      } catch {
        if (cacheKey) this.cache?.deleteSnapshot(cacheKey)
        cacheHit = undefined
        snapshot = undefined
        cube = undefined
      }
    }
    snapshot ??= await collectGitHistory(
      {
        repositoryId: repository.repositoryId,
        rootPath: repository.rootPath,
        revision: request.revision,
        ...(range ? { from: range.from } : {}),
        to: freshTo,
        includeMerges: request.includeMerges,
        excludePatterns,
      },
      signal,
    )
    const to = snapshot.options.to ?? freshTo
    const from = snapshot.options.from ?? earliestCommitInstant(snapshot.commits, to)
    assertRangeWithinGrainLimit(from, to, timeZone, grain)
    cube ??= createStatisticsCube(snapshot, timeZone)
    if (!cacheHit && cacheKey) {
      await this.cache?.put({
        key: cacheKey,
        repositoryId: repository.repositoryId,
        rootPath: repository.rootPath,
        displayName: repository.displayName,
        fingerprint: repositoryFingerprint,
        preset: request.preset,
        revision: request.revision,
        includeMerges: request.includeMerges,
        timeZone,
      }, {
        schemaVersion: 3,
        snapshot: {
          ...snapshot,
          commits: [],
          authors: snapshot.authors.map((author) => ({
            id: author.id,
            name: author.name,
            email: '',
            aliases: author.aliases.map((alias) => ({ name: alias.name, email: '' })),
          })),
          options: { ...snapshot.options, from, to },
        },
        cube: cube.serialize(),
      })
    }
    const knownAuthorIds = new Set(snapshot.authors.map((author) => author.id))
    const selection = normalizeSelection(
      request.selection,
      knownAuthorIds,
      snapshot.currentAuthorId ? [snapshot.currentAuthorId] : [],
    )
    const result = cube.project({ ...selection, grain, from, to, timeZone })
    const authors = snapshot.authors.map((author) => ({
      id: author.id,
      name: author.name,
      isCurrent: author.id === snapshot.currentAuthorId,
      aliases: author.aliases.map((alias) => alias.name).filter((name) => name !== author.name),
    }))
    const settings: DashboardSettings = {
      preset: request.preset,
      ...(request.preset === 'custom' ? { fromDate: request.fromDate, toDate: request.toDate } : {}),
      revision: request.revision,
      includeMerges: request.includeMerges,
      grain,
      from,
      to,
      timeZone,
      excludePatterns: snapshot.options.excludePatterns,
    }
    const session: AnalysisSession = {
      repository: { ...repository, head: snapshot.head },
      authors,
      ...(snapshot.currentAuthorId ? { currentAuthorId: snapshot.currentAuthorId } : {}),
      settings,
      cube,
      analysis: {
        source: cacheHit ? 'cache' : 'fresh',
        durationMs: Math.max(0, Math.round(performance.now() - startedAt)),
        ...(cacheHit ? { cacheAgeMs: cacheHit.ageMs } : {}),
      },
      result,
    }
    this.#sessions.set(repository.repositoryId, session)
    return toDashboardState(session)
  }

  query(repositoryId: string, request: QueryRequest): DashboardState {
    const session = this.#sessions.get(repositoryId)
    if (!session) throw new LocalizedError('Repository analysis has not completed yet.')
    assertRangeWithinGrainLimit(
      session.settings.from,
      session.settings.to,
      session.settings.timeZone,
      request.grain,
    )
    const selection = normalizeSelection(request, new Set(session.authors.map((author) => author.id)), [])
    session.result = session.cube.project({
      ...selection,
      grain: request.grain,
      from: session.settings.from,
      to: session.settings.to,
      timeZone: session.settings.timeZone,
    })
    session.settings = { ...session.settings, grain: request.grain }
    return toDashboardState(session)
  }

  get(repositoryId: string): DashboardState | undefined {
    const session = this.#sessions.get(repositoryId)
    return session ? toDashboardState(session) : undefined
  }

  forget(repositoryId: string): void {
    this.#sessions.delete(repositoryId)
  }
}

export { GitCommandCancelledError }

function presetDays(preset: Exclude<AnalysisPreset, 'all' | 'custom' | `${'this' | 'last'}-${'week' | 'month' | 'year'}`>): number {
  if (preset === '7d') return 7
  if (preset === '14d') return 14
  if (preset === '30d') return 30
  if (preset === '90d') return 90
  return 365
}

function assertRangeWithinGrainLimit(from: string, to: string, timeZone: string, grain: TimeGrain): void {
  const limit = analysisRangeLimitDays[grain]
  if (!limit) return
  const days = calendarDayCount(from, to, timeZone)
  if (days > limit) {
    const label = { hour: 'Hour', day: 'Day', week: 'Week', month: 'Month', year: 'Year' }[grain]
    throw new LocalizedError('The {grain} unit supports a maximum analysis period of {days} days.', { grain: label, days: limit })
  }
}

function analysisRange(
  request: AnalysisRequest,
  timeZone: string,
): { readonly from: string; readonly to: string; readonly rangeAnchor: string } | undefined {
  if (request.preset === 'all') return undefined
  if (isCalendarPeriodPreset(request.preset)) return resolveCalendarPeriod(request.preset, timeZone)
  if (request.preset !== 'custom') {
    return { ...createRecentRange(timeZone, presetDays(request.preset)), rangeAnchor: localDateAnchor(timeZone) }
  }
  if (!request.fromDate || !request.toDate) throw new LocalizedError('Enter both start and end dates for a custom period.')
  return {
    ...createCalendarRange(timeZone, request.fromDate, request.toDate),
    rangeAnchor: `custom:${request.fromDate}:${request.toDate}`,
  }
}


function localDateAnchor(timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

function modeForSelection(count: number): StatisticsMode {
  if (count === 0) return 'overall'
  if (count === 1) return 'individual'
  return 'compare'
}

function normalizeSelection(
  request: QueryRequest | undefined,
  knownAuthorIds: ReadonlySet<string>,
  fallbackAuthorIds: readonly string[],
): Pick<QueryRequest, 'mode' | 'authorIds' | 'series'> {
  if (request?.series) {
    const usedAuthorIds = new Set<string>()
    const series: StatisticsSeriesSelection[] = []
    for (const requestedSeries of request.series) {
      if (new Set(requestedSeries.authorIds).size !== requestedSeries.authorIds.length) {
        throw new LocalizedError('Custom series must contain unique author IDs.')
      }
      const authorIds = requestedSeries.authorIds.filter((authorId) => knownAuthorIds.has(authorId))
      for (const authorId of authorIds) {
        if (usedAuthorIds.has(authorId)) throw new LocalizedError('Custom series cannot overlap author IDs.')
        usedAuthorIds.add(authorId)
      }
      if (authorIds.length > 0) {
        series.push({ id: requestedSeries.id, name: requestedSeries.name.trim(), authorIds })
      }
    }
    return {
      mode: modeForSelection(series.length),
      authorIds: series.map((selection) => selection.id),
      ...(series.length > 0 ? { series } : {}),
    }
  }

  const requestedAuthorIds = request?.authorIds ?? fallbackAuthorIds
  const authorIds = [...new Set(requestedAuthorIds.filter((authorId) => knownAuthorIds.has(authorId)))]
  return { mode: modeForSelection(authorIds.length), authorIds }
}

function earliestCommitInstant(
  commits: readonly { readonly authoredAtEpochSeconds: number }[],
  fallback: string,
): string {
  if (commits.length === 0) return fallback
  let earliest = commits[0]!.authoredAtEpochSeconds
  for (let index = 1; index < commits.length; index += 1) {
    earliest = Math.min(earliest, commits[index]!.authoredAtEpochSeconds)
  }
  return new Date(earliest * 1000).toISOString()
}

function toDashboardState(session: AnalysisSession): DashboardState {
  return {
    repository: session.repository,
    authors: session.authors,
    ...(session.currentAuthorId ? { currentAuthorId: session.currentAuthorId } : {}),
    settings: session.settings,
    analysis: session.analysis,
    result: session.result,
  }
}
