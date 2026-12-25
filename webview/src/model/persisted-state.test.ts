import { describe, expect, it } from 'vitest'
import { createDemoState } from '../demo-state'
import {
  defaultDashboardViewPreferences,
  parsePersistedDashboardState,
  restorationAction,
} from './persisted-state'

describe('persisted dashboard state', () => {
  it('rejects unversioned and unknown-node state while migrating schema v1', () => {
    const dashboard = createDemoState()
    expect(parsePersistedDashboardState({ repositoryId: dashboard.repository.repositoryId }, dashboard)).toBeUndefined()
    expect(parsePersistedDashboardState({
      schemaVersion: 1,
      repositoryId: dashboard.repository.repositoryId,
      selectedAuthorIds: ['unknown-author'],
      includeCurrentIdentity: true,
      settings: { preset: '90d', revision: 'HEAD', includeMerges: false, grain: 'day' },
    }, dashboard)).toBeUndefined()
    expect(parsePersistedDashboardState({
      schemaVersion: 1,
      repositoryId: dashboard.repository.repositoryId,
      selectedAuthorIds: [dashboard.currentAuthorId],
      includeCurrentIdentity: false,
      settings: { preset: '90d', revision: 'HEAD', includeMerges: false, grain: 'day' },
    }, dashboard)).toMatchObject({
      schemaVersion: 3,
      selectedNodeIds: [dashboard.currentAuthorId],
      includeCurrentIdentity: false,
      viewPreferences: defaultDashboardViewPreferences,
    })
  })

  it('requires a fresh analysis when a persisted collection filter differs', () => {
    const dashboard = createDemoState()
    const state = parsePersistedDashboardState({
      schemaVersion: 1,
      repositoryId: dashboard.repository.repositoryId,
      selectedAuthorIds: dashboard.result.query.authorIds,
      includeCurrentIdentity: true,
      settings: { preset: '30d', revision: 'all', includeMerges: true, grain: 'week' },
    }, dashboard)
    expect(state).toBeDefined()
    expect(restorationAction(state!, dashboard)).toBe('analysis')
  })

  it('uses a cube query only when selection or grain differs', () => {
    const dashboard = createDemoState()
    const state = parsePersistedDashboardState({
      schemaVersion: 1,
      repositoryId: dashboard.repository.repositoryId,
      selectedAuthorIds: [dashboard.authors[0]!.id],
      includeCurrentIdentity: true,
      settings: {
        preset: dashboard.settings.preset,
        revision: dashboard.settings.revision,
        includeMerges: dashboard.settings.includeMerges,
        grain: 'month',
      },
    }, dashboard)
    expect(restorationAction(state!, dashboard)).toBe('query')
  })

  it('restores valid custom dates and requires collection when they differ', () => {
    const dashboard = createDemoState()
    const state = parsePersistedDashboardState({
      schemaVersion: 2,
      repositoryId: dashboard.repository.repositoryId,
      selectedNodeIds: dashboard.result.query.authorIds,
      includeCurrentIdentity: true,
      settings: {
        preset: 'custom',
        fromDate: '2026-06-01',
        toDate: '2026-06-30',
        revision: 'HEAD',
        includeMerges: false,
        grain: 'day',
      },
    }, dashboard)

    expect(state?.settings).toMatchObject({
      preset: 'custom', fromDate: '2026-06-01', toDate: '2026-06-30',
    })
    expect(restorationAction(state!, dashboard)).toBe('analysis')
    expect(parsePersistedDashboardState({
      ...state,
      settings: { ...state?.settings, fromDate: '2026-02-30' },
    }, dashboard)).toBeUndefined()
  })

  it('restores a clamped participant panel width without rejecting older state', () => {
    const dashboard = createDemoState()
    const base = {
      schemaVersion: 2,
      repositoryId: dashboard.repository.repositoryId,
      selectedNodeIds: dashboard.result.query.authorIds,
      includeCurrentIdentity: true,
      settings: { preset: '90d', revision: 'HEAD', includeMerges: false, grain: 'day' },
    }

    expect(parsePersistedDashboardState({ ...base, participantsWidth: 460 }, dashboard)?.participantsWidth).toBe(460)
    expect(parsePersistedDashboardState({ ...base, participantsWidth: 9_999 }, dashboard)?.participantsWidth).toBe(480)
    expect(parsePersistedDashboardState({ ...base, participantsWidth: 'wide' }, dashboard)).not.toHaveProperty('participantsWidth')
  })

  it('migrates legacy state and resets only invalid view preference fields', () => {
    const dashboard = createDemoState()
    const base = {
      schemaVersion: 3,
      repositoryId: dashboard.repository.repositoryId,
      selectedNodeIds: dashboard.result.query.authorIds,
      includeCurrentIdentity: true,
      settings: { preset: '90d', revision: 'HEAD', includeMerges: false, grain: 'day' },
    }

    expect(parsePersistedDashboardState({ ...base, schemaVersion: 2 }, dashboard)?.viewPreferences)
      .toEqual(defaultDashboardViewPreferences)
    expect(parsePersistedDashboardState({
      ...base,
      viewPreferences: {
        showHeatmapValuesAndTotals: true,
        heatmapHourSpan: 2,
        participantsCollapsedNarrow: true,
        breakdownDimension: 'directory3',
      },
    }, dashboard)?.viewPreferences).toEqual({
      showHeatmapValuesAndTotals: true,
      heatmapHourSpan: 1,
      participantsCollapsedNarrow: true,
      breakdownDimension: 'language',
    })
    expect(parsePersistedDashboardState({
      ...base,
      viewPreferences: { breakdownDimension: 'directory2' },
    }, dashboard)?.viewPreferences.breakdownDimension).toBe('directory2')
  })

  it('does not request analysis or a cube query for view preference changes', () => {
    const dashboard = createDemoState()
    const state = parsePersistedDashboardState({
      schemaVersion: 3,
      repositoryId: dashboard.repository.repositoryId,
      selectedNodeIds: dashboard.result.query.authorIds,
      includeCurrentIdentity: queryIncludesCurrentAuthor(dashboard),
      settings: {
        preset: dashboard.settings.preset,
        revision: dashboard.settings.revision,
        includeMerges: dashboard.settings.includeMerges,
        grain: dashboard.result.query.grain,
      },
      viewPreferences: {
        showHeatmapValuesAndTotals: true,
        heatmapHourSpan: 3,
        participantsCollapsedNarrow: true,
      },
    }, dashboard)

    expect(state).toBeDefined()
    expect(restorationAction(state!, dashboard)).toBe('none')
  })

  it('drops legacy saved ranges that are no longer safe for the selected grain', () => {
    const dashboard = createDemoState()
    const base = {
      schemaVersion: 2,
      repositoryId: dashboard.repository.repositoryId,
      selectedNodeIds: dashboard.result.query.authorIds,
      includeCurrentIdentity: true,
      settings: { revision: 'HEAD', includeMerges: false },
    }

    expect(parsePersistedDashboardState({
      ...base,
      settings: { ...base.settings, preset: 'all', grain: 'day' },
    }, dashboard)).toBeUndefined()
    expect(parsePersistedDashboardState({
      ...base,
      settings: { ...base.settings, preset: '365d', grain: 'hour' },
    }, dashboard)).toBeUndefined()
    expect(parsePersistedDashboardState({
      ...base,
      settings: { ...base.settings, preset: 'all', grain: 'year' },
    }, dashboard)?.settings).toMatchObject({ preset: 'all', grain: 'year' })
  })
})

function queryIncludesCurrentAuthor(dashboard: ReturnType<typeof createDemoState>): boolean {
  if (!dashboard.currentAuthorId || dashboard.result.query.mode === 'overall') return dashboard.result.query.mode === 'overall'
  return dashboard.result.query.authorIds.includes(dashboard.currentAuthorId)
}
