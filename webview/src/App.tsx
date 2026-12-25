import type {
  AnalysisPreset,
  DashboardState,
  HostToWebviewMessage,
  ParticipantTreeConfig,
  RevisionScope,
  WebviewToHostMessage,
} from '@cellaxon/devpulse-dashboard-contract'
import {
  analysisRangeLimitDays,
  createResultDisplayLabels,
  emptyParticipantTree,
} from '@cellaxon/devpulse-dashboard-contract'
import type { StatisticsSeriesSelection, TimeGrain } from '@cellaxon/devpulse-statistics-core/types'
import { isCalendarPeriodPreset, resolveCalendarPeriod } from '@cellaxon/devpulse-statistics-core/calendar-period'
import type { CSSProperties } from 'react'
import { lazy, startTransition, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import './App.css'
import { ParticipantsSidebar } from './components/ParticipantsSidebar'
import { StatisticsTable } from './components/StatisticsTable'
import { BreakdownPanel } from './features/statistics/BreakdownPanel'
import { SummaryBand } from './components/SummaryBand'
import {
  normalizeParticipantSelection,
  participantTreeSeries,
  toggleParticipantNode,
} from './model/participant-tree'
import {
  clampParticipantsWidth,
  defaultParticipantsWidth,
  maxParticipantsWidth,
  minParticipantsWidth,
} from './model/layout'
import { modeForSelection } from './model/selection'
import { createRequestId, vscodeApi } from './vscode'
import { applyCaptureScene } from './capture-scene'
import {
  defaultDashboardViewPreferences,
  parsePersistedDashboardState,
  restorationAction,
} from './model/persisted-state'
import type { DashboardViewPreferences, PersistedDashboardState } from './model/persisted-state'
import { LocalizationProvider, resolveDocumentLocale, useI18n } from './localization'

const DashboardCharts = lazy(() => import('./features/statistics/DashboardCharts').then((module) => ({ default: module.DashboardCharts })))

function AppContent() {
  const i18n = useI18n()
  const [dashboard, setDashboard] = useState<DashboardState>()
  const [participantTree, setParticipantTree] = useState<ParticipantTreeConfig>()
  const [selectedNodeIds, setSelectedNodeIds] = useState<readonly string[]>([])
  const [includeCurrentIdentity, setIncludeCurrentIdentity] = useState(true)
  const [participantsWidth, setParticipantsWidth] = useState(defaultParticipantsWidth)
  const [savedParticipantsWidth, setSavedParticipantsWidth] = useState(defaultParticipantsWidth)
  const [viewPreferences, setViewPreferences] = useState<DashboardViewPreferences>(defaultDashboardViewPreferences)
  const [settings, setSettings] = useState<PersistedDashboardState['settings']>({
    preset: '90d', revision: 'HEAD', includeMerges: false, grain: 'day',
  })
  const [dateRangeDraft, setDateRangeDraft] = useState<DateRangeDraft>({ fromDate: '', toDate: '' })
  const [search, setSearch] = useState('')
  const [exportFormat, setExportFormat] = useState<'markdown' | 'csv' | 'pdf'>('pdf')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string>()
  const [cancelled, setCancelled] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [exportStatus, setExportStatus] = useState<string>()
  const [treeStatus, setTreeStatus] = useState<string>()
  const latestRequestId = useRef<string | undefined>(undefined)
  const restoredRepositories = useRef(new Set<string>())
  const hostResponded = useRef(false)
  const includeCurrentIdentityRef = useRef(true)
  const participantTreeRef = useRef<ParticipantTreeConfig | undefined>(undefined)
  const dashboardRef = useRef<DashboardState | undefined>(undefined)
  const restorationFallback = useRef<DashboardState | undefined>(undefined)
  const updateViewPreferences = useCallback((patch: Partial<DashboardViewPreferences>) => {
    setViewPreferences((current) => ({ ...current, ...patch }))
  }, [])

  useEffect(() => {
    const receiveMessage = (event: MessageEvent<unknown>) => {
      if (!isHostMessage(event.data)) return
      hostResponded.current = true
      const message = event.data
      if (message.type === 'participantTreeSaved') {
        setTreeStatus(i18n.t('Configuration saved'))
        return
      }
      if (message.type === 'participantTreeSaveError') {
        setTreeStatus(undefined)
        setError(message.payload.message)
        return
      }
      if (latestRequestId.current && message.requestId !== latestRequestId.current && message.type !== 'repositoryContext') {
        return
      }
      if (message.type === 'analysisStarted') {
        setLoading(true)
        setCancelled(false)
        setError(undefined)
        return
      }
      if (message.type === 'analysisError') {
        if (!message.payload.cancelled) setError(message.payload.message)
        const fallback = restorationFallback.current
        const stableDashboard = fallback ?? dashboardRef.current
        if (message.payload.cancelled && !stableDashboard) setCancelled(true)
        if (stableDashboard) {
          restorationFallback.current = undefined
          dashboardRef.current = stableDashboard
          setDashboard(stableDashboard)
          setSettings(settingsFromDashboard(stableDashboard))
          if (fallback) {
            const fallbackTree = fallback.participantTree ?? emptyParticipantTree(fallback.repository.repositoryId)
            const fallbackIncludesCurrent = queryIncludesAuthor(fallback, fallback.currentAuthorId)
            participantTreeRef.current = fallbackTree
            setParticipantTree(fallbackTree)
            setSelectedNodeIds(fallback.result.query.authorIds)
            setIncludeCurrentIdentity(fallbackIncludesCurrent)
            includeCurrentIdentityRef.current = fallbackIncludesCurrent
            setDateRangeDraft(dateRangeFromDashboard(fallback))
          }
        }
        setExporting(false)
        setLoading(false)
        return
      }
      if (message.type === 'exportResult') {
        setExporting(false)
        if (!message.payload.cancelled) setExportStatus(i18n.t('{name} saved', { name: message.payload.fileName ?? i18n.t('Report') }))
        return
      }
      if (message.type !== 'analysisResult') return

      const payload = message.payload
      const firstResult = !restoredRepositories.current.has(payload.repository.repositoryId)
      const incomingTree = payload.participantTree ?? emptyParticipantTree(payload.repository.repositoryId)
      const activeTree = firstResult ? incomingTree : participantTreeRef.current ?? incomingTree
      const hydratedPayload = { ...payload, participantTree: activeTree }
      const persisted = parsePersistedDashboardState(vscodeApi.getState<unknown>(), hydratedPayload)
      let selected = payload.result.query.authorIds
      let nextSettings = settingsFromDashboard(payload)
      let nextDateRange = dateRangeFromDashboard(payload)
      let includeCurrent = queryIncludesAuthor(payload, payload.currentAuthorId)
      if (firstResult) {
        restoredRepositories.current.add(payload.repository.repositoryId)
        if (persisted) {
          selected = persisted.selectedNodeIds
          nextSettings = persisted.settings
          if (persisted.participantsWidth !== undefined) {
            setParticipantsWidth(persisted.participantsWidth)
            setSavedParticipantsWidth(persisted.participantsWidth)
          }
          setViewPreferences(persisted.viewPreferences)
          if (persisted.settings.preset === 'custom') {
            nextDateRange = {
              fromDate: persisted.settings.fromDate!,
              toDate: persisted.settings.toDate!,
            }
          }
          includeCurrent = persisted.includeCurrentIdentity
        }
      } else {
        includeCurrent = includeCurrentIdentityRef.current
      }
      participantTreeRef.current = activeTree
      setParticipantTree(activeTree)
      setSelectedNodeIds(selected)
      setIncludeCurrentIdentity(includeCurrent)
      includeCurrentIdentityRef.current = includeCurrent
      setSettings(nextSettings)
      setDateRangeDraft(nextDateRange)
      setError(undefined)

      if (firstResult && persisted) {
        const action = restorationAction(persisted, hydratedPayload, activeTree)
        if (action !== 'none') {
          restorationFallback.current = hydratedPayload
          setLoading(true)
          const selection = createQuerySelection(
            activeTree,
            payload,
            selected,
            includeCurrent,
            nextSettings.grain,
            action === 'analysis',
          )
          if (action === 'analysis') sendAnalysis(nextSettings, selection, latestRequestId)
          else sendQuery(selection, latestRequestId)
          return
        }
      }
      restorationFallback.current = undefined
      dashboardRef.current = hydratedPayload
      setDashboard(hydratedPayload)
      setLoading(false)
    }
    window.addEventListener('message', receiveMessage)
    sendMessage({ version: 1, type: 'ready', requestId: createRequestId() }, latestRequestId)

    let demoTimer: number | undefined
    if (import.meta.env.DEV) {
      demoTimer = window.setTimeout(() => {
        import('./demo-state').then(({ createDemoState }) => {
          if (!hostResponded.current) {
            const demo = createDemoState()
            const tree = demo.participantTree ?? emptyParticipantTree(demo.repository.repositoryId)
            participantTreeRef.current = tree
            dashboardRef.current = { ...demo, participantTree: tree }
            setParticipantTree(tree)
            setDashboard({ ...demo, participantTree: tree })
            setSelectedNodeIds(demo.result.query.authorIds)
            setSettings(demo.settings)
            setDateRangeDraft(dateRangeFromDashboard(demo))
            setLoading(false)
          }
        }).catch(() => undefined)
      }, 250)
    }
    return () => {
      window.removeEventListener('message', receiveMessage)
      if (demoTimer) window.clearTimeout(demoTimer)
    }
  }, [i18n])

  useEffect(() => {
    if (dashboard && !loading) applyCaptureScene()
  }, [dashboard, loading])

  useEffect(() => {
    if (!dashboard) return
    vscodeApi.setState<PersistedDashboardState>({
      schemaVersion: 3,
      repositoryId: dashboard.repository.repositoryId,
      selectedNodeIds,
      includeCurrentIdentity,
      participantsWidth: savedParticipantsWidth,
      viewPreferences,
      settings,
    })
  }, [dashboard, includeCurrentIdentity, savedParticipantsWidth, selectedNodeIds, settings, viewPreferences])

  const query = (
    nextSelection: readonly string[],
    grain = settings.grain,
    tree = participantTree,
    includeCurrent = includeCurrentIdentityRef.current,
  ) => {
    if (!dashboard || !tree) return
    startTransition(() => {
      setSelectedNodeIds(nextSelection)
      setSettings((current) => ({ ...current, grain }))
    })
    setLoading(true)
    sendQuery(createQuerySelection(tree, dashboard, nextSelection, includeCurrent, grain), latestRequestId)
  }

  const analyze = (next: PersistedDashboardState['settings']) => {
    if (!dashboard || !participantTree) return
    setSettings(next)
    setExportStatus(undefined)
    setLoading(true)
    sendAnalysis(
      next,
      createQuerySelection(
        participantTree,
        dashboard,
        selectedNodeIds,
        includeCurrentIdentityRef.current,
        next.grain,
        true,
      ),
      latestRequestId,
    )
  }

  const analyzePreset = (preset: QuickPreset) => {
    setDateRangeDraft(quickDateRange(preset, dashboard?.settings.timeZone, dateRangeDraft))
    analyze({
      preset,
      revision: settings.revision,
      includeMerges: settings.includeMerges,
      grain: settings.grain,
    })
  }

  const analyzeCustomRange = () => {
    if (!dashboard || dateRangeError(dateRangeDraft, currentDateInTimeZone(dashboard.settings.timeZone), settings.grain, i18n)) return
    analyze({
      ...settings,
      preset: 'custom',
      fromDate: dateRangeDraft.fromDate,
      toDate: dateRangeDraft.toDate,
    })
  }

  const changeGrain = (grain: TimeGrain) => {
    if (!dashboard) return
    const appliedRange = dateRangeFromDashboard(dashboard)
    const maxDate = currentDateInTimeZone(dashboard.settings.timeZone)
    if (dateRangeError(appliedRange, maxDate, grain, i18n)) {
      const preset = fallbackPresetForGrain(grain)
      setDateRangeDraft(quickDateRange(preset, dashboard.settings.timeZone, appliedRange))
      analyze({
        preset,
        revision: settings.revision,
        includeMerges: settings.includeMerges,
        grain,
      })
      return
    }
    setDateRangeDraft(appliedRange)
    query(selectedNodeIds, grain)
  }

  const toggleParticipant = (nodeId: string, checked: boolean) => {
    if (!dashboard || !participantTree) return
    const knownAuthors = new Set(dashboard.authors.map((author) => author.id))
    const next = toggleParticipantNode(participantTree, knownAuthors, selectedNodeIds, nodeId, checked)
    if (nodeId === dashboard.currentAuthorId) {
      setIncludeCurrentIdentity(checked)
      includeCurrentIdentityRef.current = checked
    }
    query(next)
  }

  const toggleCurrentIdentity = (included: boolean) => {
    setIncludeCurrentIdentity(included)
    includeCurrentIdentityRef.current = included
    query(selectedNodeIds, settings.grain, participantTree, included)
  }

  const changeParticipantTree = (nextTree: ParticipantTreeConfig) => {
    if (!dashboard) return
    const knownAuthors = new Set(dashboard.authors.map((author) => author.id))
    const normalizedSelection = normalizeParticipantSelection(nextTree, knownAuthors, selectedNodeIds)
    participantTreeRef.current = nextTree
    setParticipantTree(nextTree)
    setTreeStatus(i18n.t('Saving...'))
    vscodeApi.postMessage({
      version: 1,
      type: 'saveParticipantTree',
      requestId: createRequestId(),
      payload: nextTree,
    })
    query(normalizedSelection, settings.grain, nextTree)
  }

  const exportReport = async () => {
    setExporting(true)
    setExportStatus(undefined)
    setError(undefined)
    try {
      const charts = exportFormat === 'pdf'
        ? await import('./model/chart-export').then((module) => module.captureDashboardCharts())
        : []
      sendMessage({
        version: 1,
        type: 'export',
        requestId: createRequestId(),
        payload: { format: exportFormat, charts },
      }, latestRequestId)
    } catch (exportError) {
      setExporting(false)
      setError(exportError instanceof Error ? exportError.message : i18n.t('Report export failed.'))
    }
  }

  const cancelAnalysis = () => {
    // Keep latestRequestId unchanged so the cancelled analysis reply is still accepted.
    vscodeApi.postMessage({ version: 1, type: 'cancel', requestId: createRequestId() })
  }
  const retryAnalysis = () => {
    setCancelled(false)
    setError(undefined)
    setLoading(true)
    sendMessage({ version: 1, type: 'refresh', requestId: createRequestId() }, latestRequestId)
  }

  if (!dashboard || !participantTree) {
    return (
      <main className="startup" aria-live="polite">
        {cancelled || error ? null : <div className="spinner" aria-hidden="true" />}
        <h1>DevPulse</h1>
        <p>{error ?? (cancelled ? i18n.t('Analysis cancelled.') : i18n.t('Analyzing Git activity in this repository.'))}</p>
        {cancelled || error
          ? <button type="button" className="startup-action" onClick={retryAnalysis}>{i18n.t('Retry')}</button>
          : <button type="button" className="startup-action" onClick={cancelAnalysis}>{i18n.t('Cancel')}</button>}
      </main>
    )
  }

  const selections = participantTreeSeries(
    participantTree,
    dashboard.authors,
    selectedNodeIds,
    dashboard.currentAuthorId,
    includeCurrentIdentity,
  )
  const displayLabels = createResultDisplayLabels(dashboard.authors, {
    query: { ...dashboard.result.query, series: selections },
  })
  const modeLabel = selections.length === 0
    ? i18n.t('Overall')
    : selections.length === 1
      ? i18n.t('Individual · {name}', { name: displayLabels.get(selections[0]!.id) ?? selections[0]!.name })
      : i18n.t('Compare · {count} items', { count: selections.length })
  const participantsCollapsedNarrow = viewPreferences.participantsCollapsedNarrow &&
    selections.length > 0 && Boolean(dashboard.currentAuthorId)
  const appliedDateRange = dateRangeFromDashboard(dashboard)
  const dateRangeDirty = !sameDateRange(dateRangeDraft, appliedDateRange)
  const exportPeriodReasonId = 'export-period-dirty-reason'

  return (
    <main
      className="dashboard-shell"
      style={{ '--participants-width': `${participantsWidth}px` } as CSSProperties}
    >
      <div className={`participants-container${participantsCollapsedNarrow ? ' is-collapsed-narrow' : ''}`}>
        <button
          aria-controls="participants-sidebar-panel"
          aria-expanded={!participantsCollapsedNarrow}
          className="participants-disclosure"
          onClick={() => updateViewPreferences({ participantsCollapsedNarrow: !participantsCollapsedNarrow })}
          type="button"
        >
          <strong>{i18n.t('Contributors · {selected} selected', { selected: selections.length })}</strong>
          <span>{modeLabel} · {i18n.t(includeCurrentIdentity ? 'Me included' : 'Me excluded')}</span>
          <span aria-hidden="true">{participantsCollapsedNarrow ? '⌄' : '⌃'}</span>
        </button>
        <ParticipantsSidebar
          authors={dashboard.authors}
          currentAuthorId={dashboard.currentAuthorId}
          tree={participantTree}
          selectedNodeIds={selectedNodeIds}
          includeCurrentIdentity={includeCurrentIdentity}
          search={search}
          onSearchChange={setSearch}
          onShowOverall={() => query([])}
          onToggleNode={toggleParticipant}
          onTreeChange={changeParticipantTree}
          onIncludeCurrentIdentityChange={toggleCurrentIdentity}
        />
      </div>
      <ParticipantsResizer
        width={participantsWidth}
        onChange={setParticipantsWidth}
        onCommit={setSavedParticipantsWidth}
      />
      <div className="dashboard-main">
        <header className="dashboard-header">
          <div className="brand-line">
            <strong className="brand">DevPulse</strong>
            <span className="separator" />
            <h1>{dashboard.repository.displayName}</h1>
            <span className="separator" />
            <span className="mode-label">{modeLabel}</span>
            <span className="tree-status" aria-live="polite">{treeStatus}</span>
          </div>
          <div className="header-actions">
            <button type="button" onClick={() => sendMessage({ version: 1, type: 'refresh', requestId: createRequestId() }, latestRequestId)}>
              ↻ {i18n.t('Refresh')}
            </button>
            <label className="export-control">
              <span className="sr-only">{i18n.t('Export format')}</span>
              <select value={exportFormat} onChange={(event) => setExportFormat(event.target.value as typeof exportFormat)}>
                <option value="pdf">{i18n.t('PDF report (2 pages)')}</option>
                <option value="markdown">Markdown</option>
                <option value="csv">{i18n.t('CSV detailed data')}</option>
              </select>
              <button
                aria-describedby={dateRangeDirty ? exportPeriodReasonId : undefined}
                disabled={loading || exporting || dateRangeDirty}
                onClick={() => void exportReport()}
                title={dateRangeDirty ? i18n.t('Apply or discard period changes before exporting') : undefined}
                type="button"
              >
                {exporting ? i18n.t('Exporting...') : `⇧ ${i18n.t('Export')}`}
              </button>
            </label>
            {dateRangeDirty ? <span className="sr-only" id={exportPeriodReasonId}>{i18n.t('Apply or discard period changes before exporting')}</span> : null}
            <span className="export-status" aria-live="polite">{exportStatus}</span>
          </div>
        </header>
        <section className="filter-bar" aria-label={i18n.t('Statistics filters')}>
          <PeriodFilter
            activePreset={dateRangeDirty ? undefined : dashboard.settings.preset}
            appliedRange={appliedDateRange}
            disabled={loading}
            draft={dateRangeDraft}
            dirty={dateRangeDirty}
            grain={settings.grain}
            maxDate={currentDateInTimeZone(dashboard.settings.timeZone)}
            onApply={analyzeCustomRange}
            onDiscard={() => {
              setDateRangeDraft(appliedDateRange)
              setExportStatus(undefined)
            }}
            onDraftChange={(next) => {
              setDateRangeDraft(next)
              setExportStatus(undefined)
            }}
            onPreset={analyzePreset}
            timeZone={dashboard.settings.timeZone}
          />
          <FilterSelect
            label={i18n.t('Unit')}
            value={settings.grain}
            onChange={(value) => changeGrain(value as TimeGrain)}
            options={[["hour", i18n.t('Hour')], ["day", i18n.t('Day')], ["week", i18n.t('Week')], ["month", i18n.t('Month')], ["year", i18n.t('Year')]]}
          />
          <FilterSelect
            label={i18n.t('Scope')}
            value={settings.revision}
            onChange={(value) => analyze({ ...settings, revision: value as RevisionScope })}
            options={[["HEAD", i18n.t('Current branch')], ["all", i18n.t('All refs')]]}
          />
          <FilterSelect
            label={i18n.t('Merge')}
            value={settings.includeMerges ? 'include' : 'exclude'}
            onChange={(value) => analyze({ ...settings, includeMerges: value === 'include' })}
            options={[["exclude", i18n.t('Exclude merges')], ["include", i18n.t('Include merges')]]}
          />
          <span className="filter-meta">
            {dashboard.settings.timeZone} · {dashboard.repository.branch} · {dashboard.repository.head.slice(0, 8)}
            {dashboard.analysis.source === 'cache' ? ` · ${i18n.t('SQLite cache')}` : ` · Git ${dashboard.analysis.durationMs}ms`}
          </span>
        </section>
        {loading
          ? (
            <div className="loading-banner" role="status">
              <span>{i18n.t('Preparing the latest statistics...')}</span>
              <button type="button" onClick={cancelAnalysis}>{i18n.t('Cancel')}</button>
            </div>
          )
          : null}
        {dashboard.settings.excludePatterns?.length
          ? (
            <p className="exclusion-note">
              {i18n.t('Line and file statistics exclude: {patterns}', { patterns: dashboard.settings.excludePatterns.join(', ') })}
            </p>
          )
          : null}
        {error ? <div className="error-banner" role="alert">{error}</div> : null}
        <SummaryBand authors={dashboard.authors} result={dashboard.result} />
        <Suspense fallback={<div className="chart-loading" role="status">{i18n.t('Loading charts...')}</div>}>
          <DashboardCharts
            authors={dashboard.authors}
            onViewPreferenceChange={updateViewPreferences}
            result={dashboard.result}
            viewPreferences={viewPreferences}
          />
        </Suspense>
        <BreakdownPanel
          authors={dashboard.authors}
          onViewPreferenceChange={updateViewPreferences}
          result={dashboard.result}
          viewPreferences={viewPreferences}
        />
        <StatisticsTable authors={dashboard.authors} result={dashboard.result} />
        <footer className="dashboard-footer">
          <span>{i18n.t('Reference time: {time} ({zone})', { time: new Date(dashboard.settings.to).toLocaleString(i18n.languageTag), zone: dashboard.settings.timeZone })}</span>
          <span>{i18n.t('Git activity is not a productivity score.')}</span>
        </footer>
      </div>
    </main>
  )
}

interface ParticipantsResizerProps {
  readonly width: number
  readonly onChange: (width: number) => void
  readonly onCommit: (width: number) => void
}

function ParticipantsResizer({ width, onChange, onCommit }: ParticipantsResizerProps) {
  const i18n = useI18n()
  const drag = useRef<{
    readonly pointerId: number
    readonly startX: number
    readonly startWidth: number
    currentWidth: number
  } | undefined>(undefined)

  const commitWidth = (nextWidth: number) => {
    const normalized = clampParticipantsWidth(nextWidth)
    onChange(normalized)
    onCommit(normalized)
  }

  return (
    <div
      aria-label={i18n.t('Resize contributor area')}
      aria-describedby="participants-resizer-help"
      aria-orientation="vertical"
      aria-valuemax={maxParticipantsWidth}
      aria-valuemin={minParticipantsWidth}
      aria-valuenow={width}
      aria-valuetext={i18n.t('{width} pixels', { width })}
      className="participants-resizer"
      onDoubleClick={() => commitWidth(defaultParticipantsWidth)}
      onKeyDown={(event) => {
        if (event.key === 'Home') commitWidth(minParticipantsWidth)
        else if (event.key === 'End') commitWidth(maxParticipantsWidth)
        else if (event.key === 'ArrowLeft') commitWidth(width - 16)
        else if (event.key === 'ArrowRight') commitWidth(width + 16)
        else return
        event.preventDefault()
      }}
      onPointerCancel={(event) => {
        if (drag.current?.pointerId !== event.pointerId) return
        onCommit(drag.current.currentWidth)
        drag.current = undefined
      }}
      onPointerDown={(event) => {
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startWidth: width,
          currentWidth: width,
        }
      }}
      onPointerMove={(event) => {
        const active = drag.current
        if (!active || active.pointerId !== event.pointerId) return
        const nextWidth = clampParticipantsWidth(active.startWidth + event.clientX - active.startX)
        active.currentWidth = nextWidth
        onChange(nextWidth)
      }}
      onPointerUp={(event) => {
        const active = drag.current
        if (!active || active.pointerId !== event.pointerId) return
        const finalWidth = clampParticipantsWidth(active.startWidth + event.clientX - active.startX)
        event.currentTarget.releasePointerCapture(event.pointerId)
        onChange(finalWidth)
        onCommit(finalWidth)
        drag.current = undefined
      }}
      role="separator"
      tabIndex={0}
      title={i18n.t('Drag to resize · Double-click to restore default width')}
    >
      <span className="sr-only" id="participants-resizer-help">
        {i18n.t('Use Left and Right Arrow to resize by 16 pixels, Home and End for minimum and maximum width, and double-click to restore the default width.')}
      </span>
    </div>
  )
}

interface FilterSelectProps {
  readonly label: string
  readonly value: string
  readonly options: readonly (readonly [string, string])[]
  readonly onChange: (value: string) => void
}

type QuickPreset = Exclude<AnalysisPreset, 'custom'>

interface DateRangeDraft {
  readonly fromDate: string
  readonly toDate: string
}

interface PeriodFilterProps {
  readonly activePreset?: AnalysisPreset
  readonly appliedRange: DateRangeDraft
  readonly disabled: boolean
  readonly draft: DateRangeDraft
  readonly dirty: boolean
  readonly grain: TimeGrain
  readonly maxDate: string
  readonly onApply: () => void
  readonly onDiscard: () => void
  readonly onDraftChange: (value: DateRangeDraft) => void
  readonly onPreset: (preset: QuickPreset) => void
  readonly timeZone: string
}

const rollingPresetsByGrain: Readonly<Record<TimeGrain, readonly QuickPreset[]>> = {
  hour: ['7d', '14d'],
  day: ['30d', '90d', '365d'],
  week: ['90d', '365d'],
  month: ['365d'],
  year: ['365d', 'all'],
}

const calendarPresets = ['this-week', 'last-week', 'this-month', 'last-month', 'this-year', 'last-year'] as const

function PeriodFilter({
  activePreset,
  appliedRange,
  disabled,
  draft,
  dirty,
  grain,
  maxDate,
  onApply,
  onDiscard,
  onDraftChange,
  onPreset,
  timeZone,
}: PeriodFilterProps) {
  const i18n = useI18n()
  const validationMessage = dateRangeError(draft, maxDate, grain, i18n)
  const limit = analysisRangeLimitDays[grain]
  const appliedPresetNote = activePreset && isCurrentCalendarPreset(activePreset) ? ` · ${i18n.t('through today')}` : ''
  const layout = useResponsivePeriodLayout()
  return (
    <div className="period-filter">
      <span className="filter-label">{limit ? i18n.t('Period · maximum {days} days', { days: i18n.number(limit) }) : i18n.t('Period')}</span>
      <div className="period-controls">
        {layout !== 'compact' ? (
          <div className="period-groups-desktop">
            <PresetButtonGroup activePreset={activePreset} disabled={disabled} grain={grain} idPrefix="rolling" label={i18n.t('Rolling period')} onPreset={onPreset} presets={rollingPresetsByGrain[grain]} timeZone={timeZone} />
            {layout === 'desktop' ? (
              <PresetButtonGroup activePreset={activePreset} className="calendar-period-buttons" disabled={disabled} grain={grain} idPrefix="calendar" label={i18n.t('Calendar period')} onPreset={onPreset} presets={calendarPresets} timeZone={timeZone} />
            ) : null}
          </div>
        ) : null}
        {layout === 'medium' ? (
          <details className="calendar-period-menu period-menu">
            <summary>{i18n.t('Calendar period')}</summary>
            <PresetButtonGroup activePreset={activePreset} disabled={disabled} grain={grain} idPrefix="calendar-menu" label={i18n.t('Calendar period')} onPreset={onPreset} presets={calendarPresets} timeZone={timeZone} />
          </details>
        ) : null}
        {layout === 'compact' ? (
          <details className="compact-period-menu period-menu">
            <summary>{i18n.t('Quick period selection')}</summary>
            <PresetButtonGroup activePreset={activePreset} disabled={disabled} grain={grain} idPrefix="compact-rolling" label={i18n.t('Rolling period')} onPreset={onPreset} presets={rollingPresetsByGrain[grain]} timeZone={timeZone} />
            <PresetButtonGroup activePreset={activePreset} disabled={disabled} grain={grain} idPrefix="compact-calendar" label={i18n.t('Calendar period')} onPreset={onPreset} presets={calendarPresets} timeZone={timeZone} />
          </details>
        ) : null}
        {layout !== 'compact' ? (
          <div className="date-range-desktop">
            <DateRangeControls {...{ disabled, draft, dirty, maxDate, onApply, onDiscard, onDraftChange, validationMessage }} />
          </div>
        ) : (
          <details className="compact-custom-range period-menu">
            <summary>{i18n.t('Custom range')}</summary>
            <DateRangeControls {...{ disabled, draft, dirty, maxDate, onApply, onDiscard, onDraftChange, validationMessage }} />
          </details>
        )}
      </div>
      <span className="applied-period">
        {i18n.t('Applied period: {from} – {to} · {zone}', { from: appliedRange.fromDate, to: appliedRange.toDate, zone: timeZone })}{appliedPresetNote}
      </span>
      <span className="date-range-message" aria-live="polite">
        {validationMessage ?? (dirty ? i18n.t('Period changes not applied') : activePreset === 'custom' ? i18n.t('Custom period applied') : '')}
        {validationMessage && dirty ? ` · ${i18n.t('Period changes not applied')}` : ''}
      </span>
    </div>
  )
}

type ResponsivePeriodLayout = 'desktop' | 'medium' | 'compact'

function useResponsivePeriodLayout(): ResponsivePeriodLayout {
  const readLayout = (): ResponsivePeriodLayout => {
    if (typeof matchMedia !== 'function') return 'desktop'
    if (matchMedia('(max-width: 700px)').matches) return 'compact'
    if (matchMedia('(max-width: 1199px)').matches) return 'medium'
    return 'desktop'
  }
  const [layout, setLayout] = useState<ResponsivePeriodLayout>(readLayout)
  useEffect(() => {
    if (typeof matchMedia !== 'function') return
    const compact = matchMedia('(max-width: 700px)')
    const medium = matchMedia('(max-width: 1199px)')
    const update = () => setLayout(readLayout())
    compact.addEventListener('change', update)
    medium.addEventListener('change', update)
    return () => {
      compact.removeEventListener('change', update)
      medium.removeEventListener('change', update)
    }
  }, [])
  return layout
}

interface PresetButtonGroupProps {
  readonly activePreset?: AnalysisPreset
  readonly className?: string
  readonly disabled: boolean
  readonly grain: TimeGrain
  readonly idPrefix: string
  readonly label: string
  readonly onPreset: (preset: QuickPreset) => void
  readonly presets: readonly QuickPreset[]
  readonly timeZone: string
}

function PresetButtonGroup({ activePreset, className = '', disabled, grain, idPrefix, label, onPreset, presets, timeZone }: PresetButtonGroupProps) {
  const i18n = useI18n()
  return (
    <div className={`period-presets ${className}`.trim()} role="group" aria-label={label}>
      <span className="period-group-label">{label}</span>
      {presets.map((preset) => {
        const supported = isPresetSupported(preset, grain)
        const reason = supported ? undefined : unsupportedPresetReason(grain, i18n)
        const descriptionId = `${idPrefix}-${preset}-reason`
        const preview = quickDateRange(preset, timeZone, { fromDate: '', toDate: '' })
        return (
          <span className="period-preset-item" key={preset}>
            <button
              aria-describedby={reason ? descriptionId : undefined}
              aria-disabled={!supported}
              aria-pressed={activePreset === preset}
              disabled={disabled}
              onClick={() => { if (supported) onPreset(preset) }}
              title={reason ?? `${preview.fromDate} – ${preview.toDate}`}
              type="button"
            >
              {quickPresetLabel(preset, i18n)}
            </button>
            {reason ? <span className="sr-only" id={descriptionId}>{reason}</span> : null}
          </span>
        )
      })}
    </div>
  )
}

interface DateRangeControlsProps {
  readonly disabled: boolean
  readonly draft: DateRangeDraft
  readonly dirty: boolean
  readonly maxDate: string
  readonly onApply: () => void
  readonly onDiscard: () => void
  readonly onDraftChange: (value: DateRangeDraft) => void
  readonly validationMessage?: string
}

function DateRangeControls({ disabled, draft, dirty, maxDate, onApply, onDiscard, onDraftChange, validationMessage }: DateRangeControlsProps) {
  const i18n = useI18n()
  return (
    <div className="date-range-inputs">
      <label className="date-input">
        <span>{i18n.t('Start date')}</span>
        <input disabled={disabled} max={draft.toDate || maxDate} onChange={(event) => onDraftChange({ ...draft, fromDate: event.target.value })} type="date" value={draft.fromDate} />
      </label>
      <span className="range-separator" aria-hidden="true">~</span>
      <label className="date-input">
        <span>{i18n.t('End date')}</span>
        <input disabled={disabled} max={maxDate} min={draft.fromDate || undefined} onChange={(event) => onDraftChange({ ...draft, toDate: event.target.value })} type="date" value={draft.toDate} />
      </label>
      <button disabled={disabled || !dirty || !!validationMessage} onClick={onApply} type="button">{i18n.t('Apply period')}</button>
      {dirty ? <button className="secondary-action" disabled={disabled} onClick={onDiscard} type="button">{i18n.t('Discard changes')}</button> : null}
    </div>
  )
}

function FilterSelect({ label, value, options, onChange }: FilterSelectProps) {
  return (
    <label className="filter-select">
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map(([optionValue, text]) => <option value={optionValue} key={optionValue}>{text}</option>)}
      </select>
    </label>
  )
}

function createQuerySelection(
  tree: ParticipantTreeConfig,
  dashboard: DashboardState,
  selectedNodeIds: readonly string[],
  includeCurrentIdentity: boolean,
  grain: TimeGrain,
  includeHiddenAssignedAuthors = false,
): {
  readonly mode: ReturnType<typeof modeForSelection>
  readonly authorIds: readonly string[]
  readonly series?: readonly StatisticsSeriesSelection[]
  readonly grain: TimeGrain
} {
  const series = participantTreeSeries(
    tree,
    dashboard.authors,
    selectedNodeIds,
    dashboard.currentAuthorId,
    includeCurrentIdentity,
    includeHiddenAssignedAuthors,
  )
  const authorIds = series.map((selection) => selection.id)
  return {
    mode: modeForSelection(authorIds),
    authorIds,
    ...(series.length > 0 ? { series } : {}),
    grain,
  }
}

function sendQuery(
  selection: {
    readonly mode: ReturnType<typeof modeForSelection>
    readonly authorIds: readonly string[]
    readonly series?: readonly StatisticsSeriesSelection[]
    readonly grain: TimeGrain
  },
  latestRequestId: { current: string | undefined },
): void {
  sendMessage({ version: 1, type: 'query', requestId: createRequestId(), payload: selection }, latestRequestId)
}

function sendAnalysis(
  settings: PersistedDashboardState['settings'],
  selection: {
    readonly mode: ReturnType<typeof modeForSelection>
    readonly authorIds: readonly string[]
    readonly series?: readonly StatisticsSeriesSelection[]
    readonly grain: TimeGrain
  },
  latestRequestId: { current: string | undefined },
): void {
  sendMessage({
    version: 1,
    type: 'analyze',
    requestId: createRequestId(),
    payload: {
      preset: settings.preset,
      ...(settings.preset === 'custom'
        ? { fromDate: settings.fromDate, toDate: settings.toDate }
        : {}),
      revision: settings.revision,
      includeMerges: settings.includeMerges,
      selection,
    },
  }, latestRequestId)
}

function sendMessage(
  message: WebviewToHostMessage,
  latestRequestId: { current: string | undefined },
): void {
  latestRequestId.current = message.requestId
  vscodeApi.postMessage(message)
}

function isHostMessage(value: unknown): value is HostToWebviewMessage {
  if (!value || typeof value !== 'object') return false
  const message = value as Partial<HostToWebviewMessage>
  return message.version === 1 && typeof message.type === 'string' && typeof message.requestId === 'string' && 'payload' in message
}

function settingsFromDashboard(dashboard: DashboardState): PersistedDashboardState['settings'] {
  return {
    preset: dashboard.settings.preset,
    ...(dashboard.settings.preset === 'custom'
      ? { fromDate: dashboard.settings.fromDate, toDate: dashboard.settings.toDate }
      : {}),
    revision: dashboard.settings.revision,
    includeMerges: dashboard.settings.includeMerges,
    grain: dashboard.settings.grain,
  }
}

function dateRangeFromDashboard(dashboard: DashboardState): DateRangeDraft {
  if (dashboard.settings.preset === 'custom' && dashboard.settings.fromDate && dashboard.settings.toDate) {
    return { fromDate: dashboard.settings.fromDate, toDate: dashboard.settings.toDate }
  }
  return {
    fromDate: dateInTimeZone(dashboard.settings.from, dashboard.settings.timeZone),
    toDate: dateInTimeZone(dashboard.settings.to, dashboard.settings.timeZone),
  }
}

function quickDateRange(
  preset: QuickPreset,
  timeZone: string | undefined,
  current: DateRangeDraft,
): DateRangeDraft {
  if (!timeZone) return current
  if (isCalendarPeriodPreset(preset)) {
    const range = resolveCalendarPeriod(preset, timeZone)
    return { fromDate: range.fromDate, toDate: range.toDate }
  }
  const toDate = currentDateInTimeZone(timeZone)
  if (preset === 'all') return { fromDate: current.fromDate, toDate }
  const days = rollingPresetDays[preset]
  return { fromDate: shiftCalendarDate(toDate, -(days - 1)), toDate }
}

function fallbackPresetForGrain(grain: TimeGrain): QuickPreset {
  return { hour: '14d', day: '365d', week: '365d', month: '365d', year: 'all' }[grain] as QuickPreset
}

function dateRangeError(draft: DateRangeDraft, maxDate: string, grain: TimeGrain, i18n: ReturnType<typeof useI18n>): string | undefined {
  if (!draft.fromDate || !draft.toDate) return i18n.t('Enter both start and end dates.')
  if (draft.fromDate > draft.toDate) return i18n.t('The start date cannot be later than the end date.')
  if (draft.toDate > maxDate) return i18n.t('The end date cannot be later than today.')
  const limit = analysisRangeLimitDays[grain]
  const days = inclusiveCalendarDays(draft.fromDate, draft.toDate)
  if (!Number.isFinite(days)) return i18n.t('Enter valid dates.')
  if (limit && days > limit) {
    const label = { hour: 'Hour', day: 'Day', week: 'Week', month: 'Month', year: 'Year' }[grain]
    return i18n.t('The {grain} unit supports a maximum period of {days} days.', { grain: i18n.t(label), days: i18n.number(limit) })
  }
  return undefined
}

function currentDateInTimeZone(timeZone: string): string {
  return dateInTimeZone(new Date().toISOString(), timeZone)
}

function dateInTimeZone(instant: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(instant))
  const values = new Map(parts.map((part) => [part.type, part.value]))
  return `${values.get('year')}-${values.get('month')}-${values.get('day')}`
}

function shiftCalendarDate(value: string, days: number): string {
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(Date.UTC(year!, month! - 1, day! + days))
  return `${String(date.getUTCFullYear()).padStart(4, '0')}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`
}

function inclusiveCalendarDays(fromDate: string, toDate: string): number {
  const from = Date.parse(`${fromDate}T00:00:00Z`)
  const to = Date.parse(`${toDate}T00:00:00Z`)
  return Math.floor((to - from) / 86_400_000) + 1
}

function queryIncludesAuthor(dashboard: DashboardState, authorId?: string): boolean {
  if (!authorId || dashboard.result.query.mode === 'overall') return dashboard.result.query.mode === 'overall'
  return dashboard.result.query.series
    ? dashboard.result.query.series.some((series) => series.authorIds.includes(authorId))
    : dashboard.result.query.authorIds.includes(authorId)
}

function quickPresetLabel(preset: QuickPreset, i18n: ReturnType<typeof useI18n>): string {
  return i18n.t({
    '7d': 'Last 7 days',
    '14d': 'Last 14 days',
    '30d': 'Last 30 days',
    '90d': 'Last 90 days',
    '365d': 'Last 365 days',
    'this-week': 'This week',
    'last-week': 'Last week',
    'this-month': 'This month',
    'last-month': 'Last month',
    'this-year': 'This year',
    'last-year': 'Last year',
    all: 'All history',
  }[preset])
}

const rollingPresetDays = { '7d': 7, '14d': 14, '30d': 30, '90d': 90, '365d': 365 } as const

function isPresetSupported(preset: QuickPreset, grain: TimeGrain): boolean {
  if (preset === 'all') return grain === 'year'
  if (isCalendarPeriodPreset(preset)) return grain !== 'hour' || preset.endsWith('-week')
  const limit = analysisRangeLimitDays[grain]
  return limit === undefined || rollingPresetDays[preset] <= limit
}

function unsupportedPresetReason(grain: TimeGrain, i18n: ReturnType<typeof useI18n>): string {
  const limit = analysisRangeLimitDays[grain]
  if (limit === undefined) return i18n.t('This period is not supported for the selected unit.')
  const label = { hour: 'Hour', day: 'Day', week: 'Week', month: 'Month', year: 'Year' }[grain]
  return i18n.t('The {grain} unit supports a maximum period of {days} days.', { grain: i18n.t(label), days: i18n.number(limit) })
}

function isCurrentCalendarPreset(preset: AnalysisPreset): boolean {
  return preset === 'this-week' || preset === 'this-month' || preset === 'this-year'
}

function sameDateRange(left: DateRangeDraft, right: DateRangeDraft): boolean {
  return left.fromDate === right.fromDate && left.toDate === right.toDate
}

function App() {
  const locale = resolveDocumentLocale()
  useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])
  return <LocalizationProvider locale={locale}><AppContent /></LocalizationProvider>
}

export default App
