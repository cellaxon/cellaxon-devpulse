import type {
  AnalysisPreset,
  DashboardSettings,
  DashboardState,
  ParticipantTreeConfig,
  RevisionScope,
} from '@cellaxon/devpulse-dashboard-contract'
import {
  analysisRangeLimitDays,
  emptyParticipantTree,
  isAnalysisDateRange,
} from '@cellaxon/devpulse-dashboard-contract'
import type { BreakdownDimension, TimeGrain } from '@cellaxon/devpulse-statistics-core/types'
import { parseParticipantsWidth } from './layout'
import { normalizeParticipantSelection, participantTreeSeries } from './participant-tree'

export interface PersistedDashboardState {
  readonly schemaVersion: 3
  readonly repositoryId: string
  readonly selectedNodeIds: readonly string[]
  readonly includeCurrentIdentity: boolean
  readonly participantsWidth?: number
  readonly viewPreferences: DashboardViewPreferences
  readonly settings: Pick<DashboardSettings, 'preset' | 'fromDate' | 'toDate' | 'revision' | 'includeMerges' | 'grain'>
}

export interface DashboardViewPreferences {
  readonly showHeatmapValuesAndTotals: boolean
  readonly heatmapHourSpan: 1 | 3
  readonly participantsCollapsedNarrow: boolean
  readonly breakdownDimension: BreakdownDimension
}

export const defaultDashboardViewPreferences: DashboardViewPreferences = {
  showHeatmapValuesAndTotals: false,
  heatmapHourSpan: 1,
  participantsCollapsedNarrow: true,
  breakdownDimension: 'language',
}

export function parsePersistedDashboardState(
  value: unknown,
  dashboard: DashboardState,
): PersistedDashboardState | undefined {
  if (!value || typeof value !== 'object') return undefined
  const state = value as {
    schemaVersion?: unknown
    repositoryId?: unknown
    selectedNodeIds?: unknown
    selectedAuthorIds?: unknown
    includeCurrentIdentity?: unknown
    participantsWidth?: unknown
    viewPreferences?: {
      showHeatmapValuesAndTotals?: unknown
      heatmapHourSpan?: unknown
      participantsCollapsedNarrow?: unknown
      breakdownDimension?: unknown
    }
    settings?: Partial<PersistedDashboardState['settings']>
  }
  const rawSelectedNodeIds = state.schemaVersion === 2 || state.schemaVersion === 3
    ? state.selectedNodeIds
    : state.selectedAuthorIds
  if (
    (state.schemaVersion !== 1 && state.schemaVersion !== 2 && state.schemaVersion !== 3) ||
    state.repositoryId !== dashboard.repository.repositoryId ||
    typeof state.includeCurrentIdentity !== 'boolean' ||
    !Array.isArray(rawSelectedNodeIds) ||
    !state.settings ||
    !isPreset(state.settings.preset) ||
    !isAnalysisDateRange(state.settings.preset, state.settings.fromDate, state.settings.toDate) ||
    !isRevision(state.settings.revision) ||
    typeof state.settings.includeMerges !== 'boolean' ||
    !isGrain(state.settings.grain) ||
    !isRangeCompatibleWithGrain(state.settings, state.settings.grain)
  ) {
    return undefined
  }
  const knownAuthors = new Set(dashboard.authors.map((author) => author.id))
  if (
    rawSelectedNodeIds.length > dashboard.authors.length + (dashboard.participantTree?.groups.length ?? 0) ||
    new Set(rawSelectedNodeIds).size !== rawSelectedNodeIds.length ||
    !rawSelectedNodeIds.every((nodeId) => typeof nodeId === 'string')
  ) {
    return undefined
  }
  const tree = dashboard.participantTree ?? emptyParticipantTree(dashboard.repository.repositoryId)
  const knownTreeAuthors = new Set([
    ...knownAuthors,
    ...tree.assignments.map((assignment) => assignment.authorId),
  ])
  const selectedNodeIds = normalizeParticipantSelection(tree, knownTreeAuthors, rawSelectedNodeIds)
  if (selectedNodeIds.length !== rawSelectedNodeIds.length) return undefined
  const participantsWidth = parseParticipantsWidth(state.participantsWidth)
  return {
    schemaVersion: 3,
    repositoryId: state.repositoryId,
    selectedNodeIds,
    includeCurrentIdentity: state.includeCurrentIdentity,
    ...(participantsWidth === undefined ? {} : { participantsWidth }),
    viewPreferences: parseViewPreferences(state.viewPreferences),
    settings: {
      preset: state.settings.preset,
      ...(state.settings.preset === 'custom'
        ? { fromDate: state.settings.fromDate, toDate: state.settings.toDate }
        : {}),
      revision: state.settings.revision,
      includeMerges: state.settings.includeMerges,
      grain: state.settings.grain,
    },
  }
}

function parseViewPreferences(value: {
  showHeatmapValuesAndTotals?: unknown
  heatmapHourSpan?: unknown
  participantsCollapsedNarrow?: unknown
  breakdownDimension?: unknown
} | undefined): DashboardViewPreferences {
  return {
    showHeatmapValuesAndTotals: typeof value?.showHeatmapValuesAndTotals === 'boolean'
      ? value.showHeatmapValuesAndTotals
      : defaultDashboardViewPreferences.showHeatmapValuesAndTotals,
    heatmapHourSpan: value?.heatmapHourSpan === 1 || value?.heatmapHourSpan === 3
      ? value.heatmapHourSpan
      : defaultDashboardViewPreferences.heatmapHourSpan,
    participantsCollapsedNarrow: typeof value?.participantsCollapsedNarrow === 'boolean'
      ? value.participantsCollapsedNarrow
      : defaultDashboardViewPreferences.participantsCollapsedNarrow,
    breakdownDimension: isBreakdownDimension(value?.breakdownDimension)
      ? value.breakdownDimension
      : defaultDashboardViewPreferences.breakdownDimension,
  }
}

function isBreakdownDimension(value: unknown): value is BreakdownDimension {
  return value === 'language' || value === 'directory1' || value === 'directory2'
}

export function restorationAction(
  state: PersistedDashboardState,
  dashboard: DashboardState,
  tree: ParticipantTreeConfig = dashboard.participantTree ?? emptyParticipantTree(dashboard.repository.repositoryId),
): 'analysis' | 'query' | 'none' {
  if (
    state.settings.preset !== dashboard.settings.preset ||
    (state.settings.preset === 'custom' && (
      state.settings.fromDate !== dashboard.settings.fromDate ||
      state.settings.toDate !== dashboard.settings.toDate
    )) ||
    state.settings.revision !== dashboard.settings.revision ||
    state.settings.includeMerges !== dashboard.settings.includeMerges
  ) {
    return 'analysis'
  }
  const expectedAuthorIds = participantTreeSeries(
    tree,
    dashboard.authors,
    state.selectedNodeIds,
    dashboard.currentAuthorId,
    state.includeCurrentIdentity,
  ).map((selection) => selection.id)
  if (
    state.settings.grain !== dashboard.result.query.grain ||
    expectedAuthorIds.join('\0') !== dashboard.result.query.authorIds.join('\0')
  ) {
    return 'query'
  }
  return 'none'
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

function isGrain(value: unknown): value is TimeGrain {
  return value === 'hour' || value === 'day' || value === 'week' || value === 'month' || value === 'year'
}

function isRangeCompatibleWithGrain(
  settings: Partial<PersistedDashboardState['settings']>,
  grain: TimeGrain,
): boolean {
  if (settings.preset === 'all') return grain === 'year'
  const limit = analysisRangeLimitDays[grain]
  if (limit === undefined) return true
  if (settings.preset === 'custom') {
    if (!settings.fromDate || !settings.toDate) return false
    const from = Date.parse(`${settings.fromDate}T00:00:00Z`)
    const to = Date.parse(`${settings.toDate}T00:00:00Z`)
    return Number.isFinite(from) && Number.isFinite(to) && Math.floor((to - from) / 86_400_000) + 1 <= limit
  }
  if (isCalendarPreset(settings.preset)) {
    return grain !== 'hour' || settings.preset.endsWith('-week')
  }
  const days = { '7d': 7, '14d': 14, '30d': 30, '90d': 90, '365d': 365 }[settings.preset!]
  return days !== undefined && days <= limit
}

function isCalendarPreset(value: AnalysisPreset | undefined): value is Extract<AnalysisPreset, `${'this' | 'last'}-${'week' | 'month' | 'year'}`> {
  return value === 'this-week' || value === 'last-week' ||
    value === 'this-month' || value === 'last-month' ||
    value === 'this-year' || value === 'last-year'
}
