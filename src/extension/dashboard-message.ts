import type {
  AnalysisPreset,
  ExportChartSnapshot,
  RevisionScope,
  WebviewToHostMessage,
} from '@cellaxon/devpulse-dashboard-contract'
import { isAnalysisDateRange, parseParticipantTreeConfig } from '@cellaxon/devpulse-dashboard-contract'
import type { StatisticsMode, TimeGrain } from '@cellaxon/devpulse-statistics-core'

const maxAuthorSelections = 10_000
const maxChartSnapshots = 4

export function isWebviewMessage(value: unknown): value is WebviewToHostMessage {
  if (!value || typeof value !== 'object') return false
  const message = value as Partial<WebviewToHostMessage>
  if (
    message.version !== 1 ||
    typeof message.requestId !== 'string' ||
    message.requestId.length === 0 ||
    message.requestId.length > 128 ||
    typeof message.type !== 'string'
  ) {
    return false
  }
  if (message.type === 'ready' || message.type === 'refresh' || message.type === 'cancel') return !('payload' in message)
  if (!('payload' in message) || !message.payload || typeof message.payload !== 'object') return false
  if (message.type === 'analyze') {
    const payload = message.payload as {
      preset?: unknown
      fromDate?: unknown
      toDate?: unknown
      revision?: unknown
      includeMerges?: unknown
      selection?: unknown
    }
    return (
      isPreset(payload.preset) &&
      isAnalysisDateRange(payload.preset, payload.fromDate, payload.toDate) &&
      isRevision(payload.revision) &&
      typeof payload.includeMerges === 'boolean' &&
      isQueryPayload(payload.selection)
    )
  }
  if (message.type === 'query') return isQueryPayload(message.payload)
  if (message.type === 'saveParticipantTree') {
    const payload = message.payload as { repositoryId?: unknown }
    return typeof payload.repositoryId === 'string' && !!parseParticipantTreeConfig(message.payload, payload.repositoryId)
  }
  if (message.type === 'export') {
    const payload = message.payload as { format?: unknown; charts?: unknown }
    if (payload.format !== 'markdown' && payload.format !== 'csv' && payload.format !== 'pdf') return false
    if (!isChartSnapshots(payload.charts)) return false
    return payload.format === 'pdf' || payload.charts.length === 0
  }
  return false
}

function isChartSnapshots(value: unknown): value is readonly ExportChartSnapshot[] {
  if (!Array.isArray(value) || value.length > maxChartSnapshots) return false
  return value.every((chart: unknown) => {
    if (!chart || typeof chart !== 'object') return false
    const item = chart as Partial<ExportChartSnapshot>
    return (
      typeof item.id === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/u.test(item.id) &&
      typeof item.title === 'string' && item.title.length > 0 && item.title.length <= 200 &&
      item.mimeType === 'image/png' &&
      typeof item.dataBase64 === 'string' && item.dataBase64.length <= 12 * 1024 * 1024 &&
      Number.isInteger(item.width) && Number(item.width) >= 100 && Number(item.width) <= 4096 &&
      Number.isInteger(item.height) && Number(item.height) >= 80 && Number(item.height) <= 4096
    )
  })
}

function isPreset(value: unknown): value is AnalysisPreset {
  return value === '7d' || value === '14d' || value === '30d' || value === '90d' || value === '365d' ||
    value === 'this-week' || value === 'last-week' ||
    value === 'this-month' || value === 'last-month' ||
    value === 'this-year' || value === 'last-year' ||
    value === 'all' || value === 'custom'
}

function isRevision(value: unknown): value is RevisionScope {
  return value === 'HEAD' || value === 'all'
}

function isMode(value: unknown): value is StatisticsMode {
  return value === 'overall' || value === 'individual' || value === 'compare'
}

function isGrain(value: unknown): value is TimeGrain {
  return value === 'hour' || value === 'day' || value === 'week' || value === 'month' || value === 'year'
}

function isQueryPayload(value: unknown): value is {
  readonly mode: StatisticsMode
  readonly authorIds: readonly string[]
  readonly series?: readonly {
    readonly id: string
    readonly name: string
    readonly authorIds: readonly string[]
  }[]
  readonly grain: TimeGrain
} {
  if (!value || typeof value !== 'object') return false
  const payload = value as { mode?: unknown; authorIds?: unknown; series?: unknown; grain?: unknown }
  if (!isMode(payload.mode) || !Array.isArray(payload.authorIds) || !isGrain(payload.grain)) return false
  if (
    payload.authorIds.length > maxAuthorSelections ||
    payload.authorIds.some((authorId) => typeof authorId !== 'string' || authorId.length === 0 || authorId.length > 128) ||
    new Set(payload.authorIds).size !== payload.authorIds.length
  ) {
    return false
  }
  if ('series' in payload && payload.series !== undefined) {
    if (!Array.isArray(payload.series) || payload.series.length !== payload.authorIds.length) return false
    const memberIds = new Set<string>()
    for (let index = 0; index < payload.series.length; index += 1) {
      const item = payload.series[index]
      if (!item || typeof item !== 'object') return false
      const series = item as { id?: unknown; name?: unknown; authorIds?: unknown }
      if (
        typeof series.id !== 'string' ||
        series.id !== payload.authorIds[index] ||
        series.id.length === 0 ||
        series.id.length > 128 ||
        typeof series.name !== 'string' ||
        series.name.trim().length === 0 ||
        series.name.length > 100 ||
        !Array.isArray(series.authorIds) ||
        series.authorIds.length === 0 ||
        series.authorIds.length > maxAuthorSelections ||
        new Set(series.authorIds).size !== series.authorIds.length
      ) {
        return false
      }
      for (const authorId of series.authorIds) {
        if (typeof authorId !== 'string' || authorId.length === 0 || authorId.length > 128 || memberIds.has(authorId)) {
          return false
        }
        memberIds.add(authorId)
      }
    }
  }
  if (payload.mode === 'overall') return payload.authorIds.length === 0
  if (payload.mode === 'individual') return payload.authorIds.length === 1
  return payload.authorIds.length >= 2
}
