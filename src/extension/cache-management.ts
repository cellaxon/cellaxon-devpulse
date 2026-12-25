import type { CacheRepositorySummary } from './cache-database'
import { CacheDatabase } from './cache-database'
import * as vscode from 'vscode'
import { localize } from './localization'

const viewId = 'cellaxonDevPulse.cache'
const refreshCommand = 'cellaxonDevPulse.refreshCache'
const pruneCommand = 'cellaxonDevPulse.pruneCache'
const clearCommand = 'cellaxonDevPulse.clearCache'
const deleteRepositoryCommand = 'cellaxonDevPulse.deleteRepositoryCache'
const openLocationCommand = 'cellaxonDevPulse.openCacheLocation'

export function registerCacheManagement(
  context: vscode.ExtensionContext,
  cache: CacheDatabase,
  output: vscode.LogOutputChannel,
): void {
  const provider = new CacheTreeProvider(cache, output)
  const tree = vscode.window.createTreeView(viewId, { treeDataProvider: provider, showCollapseAll: false })
  context.subscriptions.push(provider, tree, { dispose: () => cache.close() })
  context.subscriptions.push(
    vscode.commands.registerCommand(refreshCommand, () => provider.refresh()),
    vscode.commands.registerCommand(pruneCommand, async () => {
      await runCacheCommand(output, async () => {
        const result = pruneUsingConfiguration(cache)
        provider.refresh()
        await vscode.window.showInformationMessage(
          localize('DevPulse cache: pruned {deleted} snapshots ({remaining} remaining).', {
            deleted: result.deletedSnapshots,
            remaining: result.remainingSnapshots,
          }),
        )
      })
    }),
    vscode.commands.registerCommand(clearCommand, async () => {
      const answer = await vscode.window.showWarningMessage(
        localize('Delete all local DevPulse statistics caches? The source Git repositories will not be changed.'),
        { modal: true },
        localize('Delete All'),
      )
      if (answer !== localize('Delete All')) return
      await runCacheCommand(output, async () => {
        const deleted = cache.clear()
        provider.refresh()
        await vscode.window.showInformationMessage(localize('DevPulse cache: deleted {deleted} snapshots.', { deleted }))
      })
    }),
    vscode.commands.registerCommand(deleteRepositoryCommand, async (item?: CacheTreeItem) => {
      if (!item) return
      const answer = await vscode.window.showWarningMessage(
        localize('Delete the DevPulse cache for {repository}?', { repository: item.summary.displayName }),
        { modal: true },
        localize('Delete'),
      )
      if (answer !== localize('Delete')) return
      await runCacheCommand(output, async () => {
        const deleted = cache.deleteRepository(item.summary.repositoryId)
        provider.refresh()
        await vscode.window.showInformationMessage(localize('DevPulse cache: deleted {deleted} snapshots.', { deleted }))
      })
    }),
    vscode.commands.registerCommand(openLocationCommand, async () => {
      if (!cache.isPersistent) {
        await vscode.window.showWarningMessage(localize('The DevPulse SQLite file is unavailable, so this session is using an in-memory cache.'))
        return
      }
      await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(cache.path))
    }),
  )
  const autoPrune = vscode.workspace.getConfiguration('cellaxonDevPulse.cache').get('autoPrune', true)
  cache.setAutoPruneOptions(autoPrune ? pruneOptionsFromConfiguration() : undefined)
  if (autoPrune) {
    try {
      const result = pruneUsingConfiguration(cache)
      if (result.deletedSnapshots > 0) output.info(`Auto-pruned ${result.deletedSnapshots} DevPulse cache snapshots.`)
    } catch (error) {
      output.warn(`Could not auto-prune the DevPulse cache: ${messageOf(error)}`)
    }
  }
}

export function pruneUsingConfiguration(cache: CacheDatabase) {
  return cache.prune(pruneOptionsFromConfiguration())
}

function pruneOptionsFromConfiguration() {
  const configuration = vscode.workspace.getConfiguration('cellaxonDevPulse.cache')
  const maxAgeDays = configuration.get('maxAgeDays', 30)
  const maxSizeMb = configuration.get('maxSizeMb', 512)
  return { maxAgeDays, maxSizeBytes: maxSizeMb * 1024 * 1024 }
}

class CacheTreeProvider implements vscode.TreeDataProvider<CacheTreeItem>, vscode.Disposable {
  readonly #changed = new vscode.EventEmitter<CacheTreeItem | undefined | void>()
  readonly #unsubscribe: () => void
  readonly onDidChangeTreeData = this.#changed.event

  constructor(readonly cache: CacheDatabase, readonly output: vscode.LogOutputChannel) {
    this.#unsubscribe = cache.onDidChange(() => this.refresh())
  }

  getTreeItem(element: CacheTreeItem): vscode.TreeItem {
    return element
  }

  getChildren(): CacheTreeItem[] {
    try {
      return this.cache.listRepositories().map((summary) => new CacheTreeItem(summary))
    } catch (error) {
      this.output.warn(`Could not read the DevPulse cache inventory: ${messageOf(error)}`)
      return []
    }
  }

  refresh(): void {
    this.#changed.fire()
  }

  dispose(): void {
    this.#unsubscribe()
    this.#changed.dispose()
  }
}

class CacheTreeItem extends vscode.TreeItem {
  override readonly contextValue = 'devpulseCacheRepository'

  constructor(readonly summary: CacheRepositorySummary) {
    super(summary.displayName, vscode.TreeItemCollapsibleState.None)
    this.iconPath = new vscode.ThemeIcon('database')
    this.description = localize('{count} snapshots · {size}', { count: summary.snapshotCount, size: formatBytes(summary.compressedBytes) })
    this.tooltip = new vscode.MarkdownString([
      `**${escapeMarkdown(summary.displayName)}**`,
      '',
      `- ${localize('Path')}: \`${escapeMarkdown(summary.rootPath)}\``,
      `- ${localize('Snapshots')}: ${summary.snapshotCount}`,
      `- ${localize('Compressed size')}: ${formatBytes(summary.compressedBytes)}`,
      `- ${localize('Original size')}: ${formatBytes(summary.uncompressedBytes)}`,
      `- ${localize('Last used')}: ${new Date(summary.lastAccessedAt).toLocaleString(vscode.env.language)}`,
    ].join('\n'))
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function escapeMarkdown(value: string): string {
  return value.replace(/[\\`*_[\]<>]/g, '\\$&')
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

async function runCacheCommand(output: vscode.LogOutputChannel, command: () => Promise<void>): Promise<void> {
  try {
    await command()
  } catch (error) {
    const message = localize('DevPulse cache operation failed: {message}', { message: messageOf(error) })
    output.error(message)
    await vscode.window.showErrorMessage(message)
  }
}
