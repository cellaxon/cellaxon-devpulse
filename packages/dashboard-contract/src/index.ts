import type {
  StatisticsMode,
  StatisticsResult,
  StatisticsSeriesSelection,
  TimeGrain,
} from '@cellaxon/devpulse-statistics-core/types'
import type { ParticipantTreeConfig } from './participant-tree'

export {
  emptyParticipantTree,
  parseParticipantTreeConfig,
} from './participant-tree'
export type {
  ParticipantTreeAssignment,
  ParticipantTreeConfig,
  ParticipantTreeGroup,
} from './participant-tree'

export type AnalysisPreset =
  | '7d' | '14d' | '30d' | '90d' | '365d'
  | 'this-week' | 'last-week'
  | 'this-month' | 'last-month'
  | 'this-year' | 'last-year'
  | 'all' | 'custom'
export type RevisionScope = 'HEAD' | 'all'
export type AppLocale = 'en' | 'ko' | 'ja' | 'zh-cn' | 'zh-tw' | 'es'

export function resolveAppLocale(language: string | undefined): AppLocale {
  const normalized = language?.trim().toLocaleLowerCase().replaceAll('_', '-') ?? ''
  if (normalized.startsWith('ko')) return 'ko'
  if (normalized.startsWith('ja')) return 'ja'
  if (normalized.startsWith('es')) return 'es'
  if (/^zh(?:-(?:tw|hk|mo|hant))(?:-|$)/u.test(normalized)) return 'zh-tw'
  if (normalized.startsWith('zh')) return 'zh-cn'
  return 'en'
}

export function appLocaleTag(locale: AppLocale): 'en-US' | 'ko-KR' | 'ja-JP' | 'zh-CN' | 'zh-TW' | 'es-ES' {
  return ({
    en: 'en-US',
    ko: 'ko-KR',
    ja: 'ja-JP',
    'zh-cn': 'zh-CN',
    'zh-tw': 'zh-TW',
    es: 'es-ES',
  } as const)[locale]
}

// Keep the densest chart for each grain to roughly 240–365 buckets.
export const analysisRangeLimitDays: Readonly<Record<TimeGrain, number | undefined>> = {
  hour: 14,
  day: 366,
  week: 365 * 5,
  month: 365 * 20,
  year: undefined,
}

export function isAnalysisDateRange(
  preset: AnalysisPreset,
  fromDate: unknown,
  toDate: unknown,
): boolean {
  if (preset !== 'custom') return fromDate === undefined && toDate === undefined
  return isIsoCalendarDate(fromDate) && isIsoCalendarDate(toDate) && fromDate <= toDate
}

export function isIsoCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (year < 1 || month < 1 || month > 12) return false
  const days = [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  return day >= 1 && day <= days[month - 1]!
}

function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
}

export interface RepositoryContextDto {
  readonly repositoryId: string
  readonly rootPath: string
  readonly displayName: string
  readonly branch: string
  readonly head: string
}

export interface DashboardAuthor {
  readonly id: string
  readonly name: string
  readonly isCurrent: boolean
  readonly aliases: readonly string[]
}

export function createAuthorDisplayLabels(
  authors: readonly Pick<DashboardAuthor, 'id' | 'name'>[],
): ReadonlyMap<string, string> {
  const nameCounts = new Map<string, number>()
  for (const author of authors) nameCounts.set(author.name, (nameCounts.get(author.name) ?? 0) + 1)
  return new Map(authors.map((author) => [
    author.id,
    nameCounts.get(author.name) === 1 ? author.name : `${author.name} · ${shortAuthorId(author.id)}`,
  ]))
}

export function createResultDisplayLabels(
  authors: readonly Pick<DashboardAuthor, 'id' | 'name'>[],
  result: Pick<StatisticsResult, 'query'>,
): ReadonlyMap<string, string> {
  const displayAuthors = new Map(authors.map((author) => [author.id, { id: author.id, name: author.name }]))
  for (const series of result.query.series ?? []) {
    displayAuthors.set(series.id, { id: series.id, name: series.name })
  }
  return createAuthorDisplayLabels([...displayAuthors.values()])
}

function shortAuthorId(authorId: string): string {
  const value = authorId.startsWith('author-') ? authorId.slice('author-'.length) : authorId
  return value.slice(0, 8) || 'unknown'
}

export interface DashboardSettings {
  readonly preset: AnalysisPreset
  readonly fromDate?: string
  readonly toDate?: string
  readonly revision: RevisionScope
  readonly includeMerges: boolean
  readonly grain: TimeGrain
  readonly from: string
  readonly to: string
  readonly timeZone: string
  /** Repository-relative globs excluded from line and file statistics. Commits are still counted. */
  readonly excludePatterns?: readonly string[]
}

export interface DashboardAnalysisMetadata {
  readonly source: 'fresh' | 'cache'
  readonly durationMs: number
  readonly cacheAgeMs?: number
}

export interface ExportChartSnapshot {
  readonly id: string
  readonly title: string
  readonly mimeType: 'image/png'
  readonly dataBase64: string
  readonly width: number
  readonly height: number
}

export interface DashboardState {
  readonly locale?: AppLocale
  readonly repository: RepositoryContextDto
  readonly authors: readonly DashboardAuthor[]
  readonly currentAuthorId?: string
  readonly settings: DashboardSettings
  readonly analysis: DashboardAnalysisMetadata
  readonly result: StatisticsResult
  readonly participantTree?: ParticipantTreeConfig
}

export type HostToWebviewMessage =
  | {
      readonly version: 1
      readonly type: 'repositoryContext'
      readonly requestId: string
      readonly payload: RepositoryContextDto
    }
  | {
      readonly version: 1
      readonly type: 'analysisStarted'
      readonly requestId: string
      readonly payload: { readonly reason: 'initial' | 'filters' | 'refresh' }
    }
  | {
      readonly version: 1
      readonly type: 'analysisResult'
      readonly requestId: string
      readonly payload: DashboardState
    }
  | {
      readonly version: 1
      readonly type: 'analysisError'
      readonly requestId: string
      readonly payload: { readonly message: string; readonly cancelled: boolean }
    }
  | {
      readonly version: 1
      readonly type: 'exportResult'
      readonly requestId: string
      readonly payload: { readonly cancelled: boolean; readonly fileName?: string }
    }
  | {
      readonly version: 1
      readonly type: 'participantTreeSaved'
      readonly requestId: string
      readonly payload: { readonly repositoryId: string }
    }
  | {
      readonly version: 1
      readonly type: 'participantTreeSaveError'
      readonly requestId: string
      readonly payload: { readonly message: string }
    }

export type WebviewToHostMessage =
  | { readonly version: 1; readonly type: 'ready'; readonly requestId: string }
  | {
      readonly version: 1
      readonly type: 'analyze'
      readonly requestId: string
      readonly payload: {
        readonly preset: AnalysisPreset
        readonly fromDate?: string
        readonly toDate?: string
        readonly revision: RevisionScope
        readonly includeMerges: boolean
        readonly selection: {
          readonly mode: StatisticsMode
          readonly authorIds: readonly string[]
          readonly series?: readonly StatisticsSeriesSelection[]
          readonly grain: TimeGrain
        }
      }
    }
  | {
      readonly version: 1
      readonly type: 'query'
      readonly requestId: string
      readonly payload: {
        readonly mode: StatisticsMode
        readonly authorIds: readonly string[]
        readonly series?: readonly StatisticsSeriesSelection[]
        readonly grain: TimeGrain
      }
    }
  | { readonly version: 1; readonly type: 'refresh'; readonly requestId: string }
  | { readonly version: 1; readonly type: 'cancel'; readonly requestId: string }
  | {
      readonly version: 1
      readonly type: 'export'
      readonly requestId: string
      readonly payload: {
        readonly format: 'markdown' | 'csv' | 'pdf'
        readonly charts: readonly ExportChartSnapshot[]
      }
    }
  | {
      readonly version: 1
      readonly type: 'saveParticipantTree'
      readonly requestId: string
      readonly payload: ParticipantTreeConfig
    }
