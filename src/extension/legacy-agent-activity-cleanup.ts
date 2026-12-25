import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import type * as vscode from 'vscode'

/** Agent activity tracing was removed in 0.7.0. This removes data that earlier versions stored locally. */
export const legacyAgentActivityKeys = {
  globalSources: 'cellaxonDevPulse.agentSources.v1',
  workspaceSavedFilters: 'cellaxonDevPulse.agentActivity.savedFilters.v1',
} as const

export const legacyAgentActivityStoreFiles = ['agent-activity.sqlite3', 'agent-activity.sqlite3-wal', 'agent-activity.sqlite3-shm'] as const

type CleanupContext = Pick<vscode.ExtensionContext, 'globalState' | 'workspaceState'> & {
  readonly globalStorageUri: Pick<vscode.Uri, 'fsPath'>
}

export async function removeLegacyAgentActivityData(context: CleanupContext): Promise<void> {
  const tasks: Promise<unknown>[] = legacyAgentActivityStoreFiles.map((file) =>
    rm(join(context.globalStorageUri.fsPath, file), { force: true, maxRetries: 3, retryDelay: 50 }))
  if (context.globalState.get(legacyAgentActivityKeys.globalSources) !== undefined) {
    tasks.push(Promise.resolve(context.globalState.update(legacyAgentActivityKeys.globalSources, undefined)))
  }
  if (context.workspaceState.get(legacyAgentActivityKeys.workspaceSavedFilters) !== undefined) {
    tasks.push(Promise.resolve(context.workspaceState.update(legacyAgentActivityKeys.workspaceSavedFilters, undefined)))
  }
  const results = await Promise.allSettled(tasks)
  if (results.some((result) => result.status === 'rejected')) throw new Error('Legacy agent activity cleanup was incomplete.')
}
