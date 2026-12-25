import { describe, expect, it, vi } from 'vitest'
import type { AnalysisCoordinator } from '../src/extension/analysis-coordinator'
import type { HostToWebviewMessage, WebviewToHostMessage } from '@cellaxon/devpulse-dashboard-contract'

const harness = vi.hoisted(() => {
  const repository = {
    repositoryId: 'demo-repository',
    rootPath: 'F:\\repository',
    displayName: 'repository',
    branch: 'main',
    head: 'a'.repeat(40),
  }
  let receive: ((message: unknown) => void) | undefined
  let releaseInitialResult: (() => void) | undefined
  let initialResultStarted: Promise<void>
  let queryResultPosted: Promise<void>
  let resolveInitialResultStarted: (() => void) | undefined
  let resolveQueryResultPosted: (() => void) | undefined
  let blockedResult: Promise<void>
  const messages: HostToWebviewMessage[] = []

  function reset() {
    receive = undefined
    messages.length = 0
    initialResultStarted = new Promise((resolve) => { resolveInitialResultStarted = resolve })
    queryResultPosted = new Promise((resolve) => { resolveQueryResultPosted = resolve })
    blockedResult = new Promise((resolve) => { releaseInitialResult = resolve })
  }
  reset()

  const panel = {
    title: '',
    viewColumn: 1,
    reveal: vi.fn(),
    dispose: vi.fn(),
    onDidDispose: vi.fn(() => ({ dispose: vi.fn() })),
    webview: {
      html: '',
      onDidReceiveMessage: vi.fn((listener: (message: unknown) => void) => {
        receive = listener
        return { dispose: vi.fn() }
      }),
      postMessage: vi.fn((message: HostToWebviewMessage) => {
        messages.push(message)
        if (message.type === 'analysisResult' && message.requestId === 'ready-request') {
          resolveInitialResultStarted?.()
          return blockedResult
        }
        if (message.type === 'analysisResult' && message.requestId === 'query-request') {
          resolveQueryResultPosted?.()
        }
        return Promise.resolve(true)
      }),
    },
  }

  return {
    repository,
    panel,
    messages,
    reset,
    send(message: WebviewToHostMessage) {
      if (!receive) throw new Error('Webview receiver is not registered.')
      receive(message)
    },
    get initialResultStarted() { return initialResultStarted },
    get queryResultPosted() { return queryResultPosted },
    releaseInitialResult() { releaseInitialResult?.() },
  }
})

vi.mock('vscode', () => ({
  ProgressLocation: { Window: 1 },
  ViewColumn: { Active: 1 },
  Uri: { joinPath: (...parts: { fsPath?: string }[]) => ({ fsPath: parts.map((part) => part.fsPath ?? String(part)).join('/') }) },
  window: {
    createWebviewPanel: () => harness.panel,
    withProgress: async (_options: unknown, task: (progress: unknown, token: unknown) => Promise<unknown>) => task({}, {
      onCancellationRequested: () => ({ dispose: vi.fn() }),
    }),
  },
}))
vi.mock('../src/extension/repository-context', () => ({
  resolveRepositoryContext: async () => harness.repository,
}))
vi.mock('../src/extension/webview-html', () => ({ createWebviewHtml: () => '<html></html>' }))
vi.mock('../src/extension/export-service', () => ({ ExportService: class {} }))

import { DashboardPanelManager } from '../src/extension/dashboard-panel'

describe('dashboard panel request coordination', () => {
  it('aborts the running analysis when the Webview requests cancellation', async () => {
    harness.reset()
    const { GitCommandCancelledError } = await import('@cellaxon/devpulse-statistics-core')
    const coordinator = {
      get: vi.fn(() => undefined),
      analyze: vi.fn((_repository: unknown, _request: unknown, signal: AbortSignal) => new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new GitCommandCancelledError()), { once: true })
      })),
      query: vi.fn(),
      forget: vi.fn(),
    } as unknown as AnalysisCoordinator
    const manager = new DashboardPanelManager(
      { fsPath: 'F:\\extension' } as never,
      { warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as never,
      coordinator,
      { load: vi.fn(), save: vi.fn() } as never,
      'en',
    )
    manager.show(harness.repository)
    harness.send({ version: 1, type: 'ready', requestId: 'ready-cancel' })
    await vi.waitFor(() => expect(coordinator.analyze).toHaveBeenCalled())
    harness.send({ version: 1, type: 'cancel', requestId: 'cancel-request' })

    await vi.waitFor(() => expect(harness.messages.at(-1)).toMatchObject({
      type: 'analysisError',
      payload: { cancelled: true },
    }))
    manager.dispose()
  })

  it('projects a query received while the completed analysis result is being delivered', async () => {
    harness.reset()
    const { createDemoState } = await import('../webview/src/demo-state.js')
    const dashboard = { ...createDemoState(), repository: harness.repository }
    const coordinator = {
      get: vi.fn(() => undefined),
      analyze: vi.fn(async () => dashboard),
      query: vi.fn(() => dashboard),
      forget: vi.fn(),
    }
    const output = { warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
    const participantTreeStore = {
      load: vi.fn((repositoryId: string) => ({ schemaVersion: 1, repositoryId, groups: [], assignments: [] })),
      save: vi.fn(async () => undefined),
    }
    const manager = new DashboardPanelManager(
      { fsPath: 'F:\\extension' } as never,
      output as never,
      coordinator as unknown as AnalysisCoordinator,
      participantTreeStore as never,
    )
    manager.show(harness.repository)

    harness.send({ version: 1, type: 'ready', requestId: 'ready-request' })
    await harness.initialResultStarted
    harness.send({
      version: 1,
      type: 'query',
      requestId: 'query-request',
      payload: { mode: 'individual', authorIds: ['author-me'], grain: 'week' },
    })
    await harness.queryResultPosted

    expect(coordinator.query).toHaveBeenCalledWith('demo-repository', {
      mode: 'individual', authorIds: ['author-me'], grain: 'week',
    })
    expect(harness.messages).toContainEqual(expect.objectContaining({
      type: 'analysisResult', requestId: 'query-request',
    }))
    harness.releaseInitialResult()
    manager.dispose()
  })

  it('persists a repository tree and acknowledges the background save', async () => {
    harness.reset()
    const coordinator = {
      get: vi.fn(() => undefined),
      analyze: vi.fn(),
      query: vi.fn(),
      forget: vi.fn(),
    }
    const participantTreeStore = {
      load: vi.fn((repositoryId: string) => ({ schemaVersion: 1, repositoryId, groups: [], assignments: [] })),
      save: vi.fn(async () => undefined),
    }
    const manager = new DashboardPanelManager(
      { fsPath: 'F:\\extension' } as never,
      { warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as never,
      coordinator as unknown as AnalysisCoordinator,
      participantTreeStore as never,
    )
    manager.show(harness.repository)
    const tree = {
      schemaVersion: 1 as const,
      repositoryId: harness.repository.repositoryId,
      groups: [{ id: 'group-team', label: 'Team' }],
      assignments: [{ authorId: 'author-a', groupId: 'group-team' }],
    }

    harness.send({
      version: 1,
      type: 'saveParticipantTree',
      requestId: 'save-tree-request',
      payload: tree,
    })

    await vi.waitFor(() => expect(participantTreeStore.save).toHaveBeenCalledWith(tree))
    expect(harness.messages).toContainEqual({
      version: 1,
      type: 'participantTreeSaved',
      requestId: 'save-tree-request',
      payload: { repositoryId: harness.repository.repositoryId },
    })
    manager.dispose()
  })
})
