import { writeFile } from 'node:fs/promises'
import * as vscode from 'vscode'
import { authorIdFromEmail } from '@cellaxon/devpulse-statistics-core'
import type { ParticipantTreeConfig } from '@cellaxon/devpulse-dashboard-contract'
import type { AnalysisRequest } from './analysis-coordinator'
import type { DashboardPanelManager } from './dashboard-panel'
import type { ParticipantTreeStore } from './participant-tree-store'
import { resolveRepositoryContext } from './repository-context'

/**
 * Guide screenshot scenes. Used only by `scripts/guide/capture.ps1`, which sets
 * `DEVPULSE_CAPTURE_SCENE` and opens the demo repository from
 * `scripts/guide/create-demo-repository.mjs`. Without the environment variable
 * nothing here runs. When a scene has settled, the file named by
 * `DEVPULSE_CAPTURE_READY` is written so the script knows when to take the shot.
 */
export const captureScenes = ['overview', 'commands', 'compare', 'groups', 'heatmap', 'breakdown', 'table', 'cache', 'settings'] as const
export type CaptureScene = typeof captureScenes[number]

const demoAuthors = {
  mina: 'mina.park@example.com',
  daniel: 'daniel.kim@example.com',
  sora: 'sora.lee@example.com',
  jiho: 'jiho.han@example.com',
  alex: 'alex.chen@example.com',
  yuna: 'yuna.choi@example.com',
} as const

export function captureSceneFromEnvironment(): CaptureScene | undefined {
  const scene = process.env.DEVPULSE_CAPTURE_SCENE
  return captureScenes.find((candidate) => candidate === scene)
}

/** Dashboard language for guide screenshots when the VS Code language pack is unavailable. */
export function captureLocaleFromEnvironment(): string | undefined {
  return captureSceneFromEnvironment() ? process.env.DEVPULSE_CAPTURE_LOCALE : undefined
}

export async function runCaptureScene(
  scene: CaptureScene,
  panelManager: DashboardPanelManager,
  participantTreeStore: ParticipantTreeStore,
): Promise<void> {
  const folder = vscode.workspace.workspaceFolders?.[0]
  if (!folder) return
  if (scene === 'settings') {
    await vscode.commands.executeCommand('workbench.action.openSettings', '@ext:cellaxon.cellaxon-devpulse')
    await markReady(2_500)
    return
  }
  if (scene === 'commands') {
    await showSourceControl()
    await vscode.commands.executeCommand('workbench.action.quickOpen', '>DevPulse: Open')
    await markReady(2_500)
    return
  }
  const repository = await resolveRepositoryContext(folder.uri.fsPath)
  const id = (email: string) => authorIdFromEmail(email)
  if (scene === 'groups') {
    const tree: ParticipantTreeConfig = {
      schemaVersion: 1,
      repositoryId: repository.repositoryId,
      groups: [
        { id: 'group-web', label: 'Web' },
        { id: 'group-api', label: 'API' },
        { id: 'group-platform', label: 'Platform' },
      ],
      assignments: [
        { authorId: id(demoAuthors.mina), groupId: 'group-web' },
        { authorId: id(demoAuthors.jiho), groupId: 'group-web' },
        { authorId: id(demoAuthors.daniel), groupId: 'group-api' },
        { authorId: id(demoAuthors.sora), groupId: 'group-api' },
        { authorId: id(demoAuthors.alex), groupId: 'group-platform' },
        { authorId: id(demoAuthors.yuna), groupId: 'group-platform' },
      ],
    }
    await participantTreeStore.save(tree)
  }
  const analysis = captureAnalysis(scene, id)
  if (scene === 'overview' || scene === 'cache') {
    await showSourceControl()
  } else {
    await vscode.commands.executeCommand('workbench.action.closeSidebar')
  }
  const delivered = new Promise<void>((resolve) => {
    panelManager.show(repository, { analysis, captureScene: scene, onAnalysisDelivered: resolve })
  })
  await delivered
  if (scene === 'cache') {
    // The first analysis has populated the cache; show it in the Cache view.
    await vscode.commands.executeCommand('cellaxonDevPulse.refreshCache')
    await vscode.commands.executeCommand('cellaxonDevPulse.cache.focus')
  }
  // Charts load lazily; the heatmap scene also re-renders with values and scrolls.
  await markReady(scene === 'heatmap' || scene === 'breakdown' ? 9_000 : 4_000)
}

async function markReady(delayMs: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, delayMs))
  const marker = process.env.DEVPULSE_CAPTURE_READY
  if (marker) await writeFile(marker, new Date().toISOString(), 'utf8')
}

async function showSourceControl(): Promise<void> {
  await vscode.commands.executeCommand('workbench.view.scm')
  await new Promise((resolve) => setTimeout(resolve, 1_500))
  // The repository row actions, including the DevPulse graph action, live in the Repositories view.
  await vscode.commands.executeCommand('workbench.scm.repositories.focus').then(undefined, () => undefined)
  await vscode.commands.executeCommand('workbench.action.increaseViewSize')
}

function captureAnalysis(scene: CaptureScene, id: (email: string) => string): AnalysisRequest {
  const base = { preset: '90d', revision: 'HEAD', includeMerges: false } as const
  if (scene === 'compare') {
    return {
      ...base,
      selection: { mode: 'compare', authorIds: [id(demoAuthors.mina), id(demoAuthors.daniel), id(demoAuthors.jiho)], grain: 'week' },
    }
  }
  if (scene === 'groups') {
    const series = [
      { id: 'group-web', name: 'Web', authorIds: [id(demoAuthors.mina), id(demoAuthors.jiho)] },
      { id: 'group-api', name: 'API', authorIds: [id(demoAuthors.daniel), id(demoAuthors.sora)] },
      { id: 'group-platform', name: 'Platform', authorIds: [id(demoAuthors.alex), id(demoAuthors.yuna)] },
    ]
    return { ...base, preset: 'last-month', selection: { mode: 'compare', authorIds: series.map((item) => item.id), series, grain: 'week' } }
  }
  if (scene === 'heatmap' || scene === 'breakdown' || scene === 'table') {
    return { ...base, selection: { mode: 'overall', authorIds: [], grain: 'week' } }
  }
  return { ...base, selection: { mode: 'overall', authorIds: [], grain: 'day' } }
}
