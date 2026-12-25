import path from 'node:path'
import * as vscode from 'vscode'
import { localize } from './localization'

interface GitExtension {
  getAPI(version: 1): GitApi
}

interface GitApi {
  readonly repositories: readonly GitRepository[]
}

interface GitRepository {
  readonly rootUri: vscode.Uri
}

interface SourceControlContext {
  readonly rootUri?: vscode.Uri
}

interface RepositoryPick extends vscode.QuickPickItem {
  readonly rootUri: vscode.Uri
}

export async function selectRepositoryRoot(commandContext?: unknown): Promise<vscode.Uri | undefined> {
  const contextRoot = extractRootUri(commandContext)
  if (contextRoot) {
    return contextRoot
  }

  const gitExtension = vscode.extensions.getExtension<GitExtension>('vscode.git')
  if (!gitExtension) {
    throw new Error(localize('The built-in VS Code Git extension is unavailable.'))
  }
  const exports = gitExtension.isActive ? gitExtension.exports : await gitExtension.activate()
  const repositories = exports.getAPI(1).repositories
  if (repositories.length === 0) {
    throw new Error(localize('No open Git repository was found in Source Control.'))
  }
  if (repositories.length === 1) {
    return repositories[0]?.rootUri
  }

  const picks: RepositoryPick[] = repositories.map((repository) => ({
    label: path.basename(repository.rootUri.fsPath),
    description: repository.rootUri.fsPath,
    rootUri: repository.rootUri,
  }))
  const selected = await vscode.window.showQuickPick(picks, {
    title: localize('DevPulse: Select a Git repository'),
    placeHolder: localize('Choose the repository to analyze'),
    matchOnDescription: true,
  })
  return selected?.rootUri
}

function extractRootUri(value: unknown): vscode.Uri | undefined {
  const candidate = Array.isArray(value) ? value[0] : value
  if (!candidate || typeof candidate !== 'object' || !('rootUri' in candidate)) {
    return undefined
  }
  const rootUri = (candidate as SourceControlContext).rootUri
  return rootUri?.scheme === 'file' && rootUri.fsPath ? rootUri : undefined
}
