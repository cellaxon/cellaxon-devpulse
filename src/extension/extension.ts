import { join } from 'node:path'
import * as vscode from 'vscode'
import { CacheDatabase } from './cache-database'
import { registerCacheManagement } from './cache-management'
import { DashboardPanelManager } from './dashboard-panel'
import { AnalysisCoordinator, defaultExcludePatterns } from './analysis-coordinator'
import { resolveRepositoryContext } from './repository-context'
import { selectRepositoryRoot } from './repository-selector'
import { ParticipantTreeStore } from './participant-tree-store'
import { resolveAppLocale } from '@cellaxon/devpulse-dashboard-contract'
import { localize, localizedErrorMessage } from './localization'
import { removeLegacyAgentActivityData } from './legacy-agent-activity-cleanup'
import { captureLocaleFromEnvironment, captureSceneFromEnvironment, runCaptureScene } from './capture-scene'

const commandId = 'cellaxonDevPulse.openRepositoryStatistics'

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const output = vscode.window.createOutputChannel('DevPulse', { log: true })
  void removeLegacyAgentActivityData(context).catch(() => output.warn('Legacy agent activity data could not be removed.'))
  const analysisCache = new CacheDatabase(join(context.globalStorageUri.fsPath, 'devpulse-cache.sqlite3'))
  if (!analysisCache.isPersistent) {
    output.warn(`SQLite cache is unavailable; using a session-only in-memory cache. ${analysisCache.initializationError ?? ''}`.trim())
  }
  registerCacheManagement(context, analysisCache, output)
  const cacheEnabled = vscode.workspace.getConfiguration('cellaxonDevPulse.cache').get('enabled', true)
  const analysisCoordinator = new AnalysisCoordinator(
    cacheEnabled ? analysisCache : undefined,
    () => vscode.workspace.getConfiguration('cellaxonDevPulse.analysis').get<readonly string[]>('excludePatterns', defaultExcludePatterns),
  )
  const participantTreeStore = new ParticipantTreeStore(context.globalState)
  const locale = resolveAppLocale(captureLocaleFromEnvironment() ?? vscode.env.language)
  const panelManager = new DashboardPanelManager(
    context.extensionUri,
    output,
    analysisCoordinator,
    participantTreeStore,
    locale,
  )
  context.subscriptions.push(output, panelManager)
  const captureScene = captureSceneFromEnvironment()
  if (captureScene) {
    void runCaptureScene(captureScene, panelManager, participantTreeStore)
      .catch(() => output.warn(`Guide capture scene ${captureScene} failed.`))
  }
  context.subscriptions.push(
    vscode.commands.registerCommand(commandId, async (commandContext?: unknown) => {
      if (!vscode.workspace.isTrusted) {
        await vscode.window.showWarningMessage(
          localize('DevPulse needs a trusted workspace before it can run local Git analysis.'),
        )
        return
      }

      try {
        const rootUri = await selectRepositoryRoot(commandContext)
        if (!rootUri) {
          return
        }

        const repository = await resolveRepositoryContext(rootUri.fsPath)
        panelManager.show(repository)
        output.info(
          `Opened repository statistics: root=${repository.rootPath}, branch=${repository.branch}, head=${repository.head}`,
        )
      } catch (error) {
        const message = localizedErrorMessage(error, 'Unknown repository error.')
        output.error(message)
        const showOutput = localize('Show Output')
        const action = await vscode.window.showErrorMessage(`DevPulse: ${message}`, showOutput)
        if (action === showOutput) {
          output.show(true)
        }
      }
    }),
  )
}

export function deactivate(): void {}
