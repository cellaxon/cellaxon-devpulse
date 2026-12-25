import type {
  AnalysisPreset,
  AppLocale,
  HostToWebviewMessage,
  RevisionScope,
  WebviewToHostMessage,
} from '@cellaxon/devpulse-dashboard-contract'
import type { StatisticsMode, StatisticsSeriesSelection, TimeGrain } from '@cellaxon/devpulse-statistics-core'
import * as vscode from 'vscode'
import { AnalysisCoordinator, GitCommandCancelledError } from './analysis-coordinator'
import type { RepositoryContext } from './repository-context'
import { createWebviewHtml } from './webview-html'
import { ExportService } from './export-service'
import { isWebviewMessage } from './dashboard-message'
import { resolveRepositoryContext } from './repository-context'
import type { ParticipantTreeStore } from './participant-tree-store'
import { localize, localizedErrorMessage } from './localization'

const defaultAnalysis = { preset: '90d', revision: 'HEAD', includeMerges: false } as const

export class DashboardPanelManager implements vscode.Disposable {
  readonly #panels = new Map<string, PanelEntry>()
  readonly #extensionUri: vscode.Uri
  readonly #output: vscode.LogOutputChannel
  readonly #coordinator: AnalysisCoordinator
  readonly #exportService: ExportService
  readonly #participantTreeStore: ParticipantTreeStore
  readonly #locale: AppLocale

  constructor(
    extensionUri: vscode.Uri,
    output: vscode.LogOutputChannel,
    coordinator: AnalysisCoordinator,
    participantTreeStore: ParticipantTreeStore,
    locale: AppLocale = 'en',
  ) {
    this.#extensionUri = extensionUri
    this.#output = output
    this.#coordinator = coordinator
    this.#participantTreeStore = participantTreeStore
    this.#locale = locale
    this.#exportService = new ExportService(extensionUri)
  }

  show(
    repository: RepositoryContext,
    options: {
      readonly analysis?: AnalysisRequestDto
      readonly captureScene?: string
      /** Guide capture only: called once the first analysis result reaches the Webview. */
      readonly onAnalysisDelivered?: () => void
    } = {},
  ): void {
    const existing = this.#panels.get(repository.repositoryId)
    if (existing) {
      existing.repository = repository
      existing.pendingQueryRequestId = undefined
      existing.panel.title = `DevPulse · ${repository.displayName}`
      existing.panel.reveal(existing.panel.viewColumn ?? vscode.ViewColumn.Active, true)
      void this.#analyze(existing, existing.analysis, 'initial', crypto.randomUUID())
      return
    }

    const panel = vscode.window.createWebviewPanel(
      'cellaxonDevPulse.statistics',
      `DevPulse · ${repository.displayName}`,
      vscode.ViewColumn.Active,
      {
        enableScripts: true,
        localResourceRoots: [vscode.Uri.joinPath(this.#extensionUri, 'dist', 'webview')],
      },
    )
    const entry: PanelEntry = {
      panel,
      repository,
      analysis: options.analysis ?? defaultAnalysis,
      ...(options.onAnalysisDelivered ? { onAnalysisDelivered: options.onAnalysisDelivered } : {}),
    }
    this.#panels.set(repository.repositoryId, entry)
    panel.webview.html = createWebviewHtml(panel.webview, this.#extensionUri, this.#locale, options.captureScene)
    panel.webview.onDidReceiveMessage((message: unknown) => {
      if (isWebviewMessage(message)) void this.#handleMessage(entry, message)
      else this.#output.warn('Ignored an invalid Webview message.')
    })
    panel.onDidDispose(() => {
      entry.controller?.abort()
      this.#panels.delete(repository.repositoryId)
      this.#coordinator.forget(repository.repositoryId)
      this.#output.debug(`Disposed dashboard panel: ${repository.rootPath}`)
    })
  }

  dispose(): void {
    for (const entry of this.#panels.values()) {
      entry.controller?.abort()
      entry.panel.dispose()
    }
    this.#panels.clear()
  }

  async #handleMessage(entry: PanelEntry, message: WebviewToHostMessage): Promise<void> {
    if (message.type === 'ready') {
      await postMessage(entry.panel, {
        version: 1,
        type: 'repositoryContext',
        requestId: message.requestId,
        payload: entry.repository,
      })
      const current = this.#coordinator.get(entry.repository.repositoryId)
      if (current) {
        await postMessage(entry.panel, {
          version: 1,
          type: 'analysisResult',
          requestId: message.requestId,
          payload: this.#withParticipantTree(current),
        })
      } else {
        await this.#analyze(entry, entry.analysis, 'initial', message.requestId)
      }
      return
    }
    if (message.type === 'analyze') {
      entry.pendingQueryRequestId = undefined
      entry.analysis = message.payload
      await this.#analyze(entry, entry.analysis, 'filters', message.requestId)
      return
    }
    if (message.type === 'cancel') {
      entry.controller?.abort()
      return
    }
    if (message.type === 'refresh') {
      entry.pendingQueryRequestId = undefined
      await this.#analyze(entry, entry.analysis, 'refresh', message.requestId)
      return
    }
    if (message.type === 'query') {
      entry.analysis = { ...entry.analysis, selection: message.payload }
      if (entry.controller) {
        entry.pendingQueryRequestId = message.requestId
        return
      }
      try {
        const state = this.#coordinator.query(entry.repository.repositoryId, message.payload)
        await postMessage(entry.panel, {
          version: 1,
          type: 'analysisResult',
          requestId: message.requestId,
          payload: this.#withParticipantTree(state),
        })
      } catch (error) {
        await this.#postError(entry, message.requestId, error)
      }
      return
    }
    if (message.type === 'saveParticipantTree') {
      try {
        if (message.payload.repositoryId !== entry.repository.repositoryId) {
          throw new Error(localize('The contributor groups belong to a different repository.'))
        }
        await this.#participantTreeStore.save(message.payload)
        await postMessage(entry.panel, {
          version: 1,
          type: 'participantTreeSaved',
          requestId: message.requestId,
          payload: { repositoryId: entry.repository.repositoryId },
        })
      } catch (error) {
        const errorMessage = localizedErrorMessage(error, 'Could not save the contributor groups.')
        this.#output.error(errorMessage)
        await postMessage(entry.panel, {
          version: 1,
          type: 'participantTreeSaveError',
          requestId: message.requestId,
          payload: { message: errorMessage },
        })
      }
      return
    }
    try {
      const state = this.#coordinator.get(entry.repository.repositoryId)
      if (!state) throw new Error(localize('Reports can be exported after analysis is complete.'))
      const outcome = await this.#exportService.save(message.payload.format, { ...state, locale: this.#locale }, message.payload.charts)
      await postMessage(entry.panel, {
        version: 1,
        type: 'exportResult',
        requestId: message.requestId,
        payload: outcome,
      })
    } catch (error) {
      await this.#postError(entry, message.requestId, error)
    }
  }

  async #analyze(
    entry: PanelEntry,
    analysis: AnalysisRequestDto,
    reason: 'initial' | 'filters' | 'refresh',
    requestId: string,
  ): Promise<void> {
    entry.controller?.abort()
    const controller = new AbortController()
    entry.controller = controller
    await postMessage(entry.panel, {
      version: 1,
      type: 'analysisStarted',
      requestId,
      payload: { reason },
    })
    try {
      const repository = await resolveRepositoryContext(entry.repository.rootPath)
      if (entry.controller !== controller || controller.signal.aborted) return
      entry.repository = repository
      const state = await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Window,
          title: localize('DevPulse: Analyzing {repository}', { repository: entry.repository.displayName }),
          cancellable: true,
        },
        async (_progress, token) => {
          const cancellation = token.onCancellationRequested(() => controller.abort())
          try {
            return await this.#coordinator.analyze(entry.repository, analysis, controller.signal, reason === 'refresh')
          } finally {
            cancellation.dispose()
          }
        },
      )
      if (entry.controller !== controller || controller.signal.aborted) return
      const pendingQueryRequestId = entry.pendingQueryRequestId
      const response = pendingQueryRequestId && entry.analysis.selection
        ? this.#coordinator.query(entry.repository.repositoryId, entry.analysis.selection)
        : state
      entry.pendingQueryRequestId = undefined
      // The cube/session is ready before delivery. Queries triggered while the
      // Webview handles this result must project immediately instead of being
      // stranded behind a controller whose work has already completed.
      entry.controller = undefined
      await postMessage(entry.panel, {
        version: 1,
        type: 'analysisResult',
        requestId: pendingQueryRequestId ?? requestId,
        payload: this.#withParticipantTree(response),
      })
      const delivered = entry.onAnalysisDelivered
      entry.onAnalysisDelivered = undefined
      delivered?.()
    } catch (error) {
      if (entry.controller !== controller) return
      const responseRequestId = entry.pendingQueryRequestId ?? requestId
      entry.pendingQueryRequestId = undefined
      entry.controller = undefined
      await this.#postError(entry, responseRequestId, error)
    } finally {
      if (entry.controller === controller) entry.controller = undefined
    }
  }

  async #postError(entry: PanelEntry, requestId: string, error: unknown): Promise<void> {
    const cancelled = error instanceof GitCommandCancelledError
    const message = localizedErrorMessage(error, 'Unknown analysis error.')
    if (!cancelled) this.#output.error(message)
    await postMessage(entry.panel, {
      version: 1,
      type: 'analysisError',
      requestId,
      payload: { message, cancelled },
    })
  }

  #withParticipantTree(state: import('@cellaxon/devpulse-dashboard-contract').DashboardState) {
    return {
      ...state,
      locale: this.#locale,
      participantTree: this.#participantTreeStore.load(state.repository.repositoryId),
    }
  }
}

interface AnalysisRequestDto {
  readonly preset: AnalysisPreset
  readonly fromDate?: string
  readonly toDate?: string
  readonly revision: RevisionScope
  readonly includeMerges: boolean
  readonly selection?: {
    readonly mode: StatisticsMode
    readonly authorIds: readonly string[]
    readonly series?: readonly StatisticsSeriesSelection[]
    readonly grain: TimeGrain
  }
}

interface PanelEntry {
  readonly panel: vscode.WebviewPanel
  repository: RepositoryContext
  analysis: AnalysisRequestDto
  controller?: AbortController
  pendingQueryRequestId?: string
  onAnalysisDelivered?: () => void
}

async function postMessage(panel: vscode.WebviewPanel, message: HostToWebviewMessage): Promise<void> {
  await panel.webview.postMessage(message)
}
