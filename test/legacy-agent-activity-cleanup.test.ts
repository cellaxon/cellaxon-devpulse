import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  legacyAgentActivityKeys,
  legacyAgentActivityStoreFiles,
  removeLegacyAgentActivityData,
} from '../src/extension/legacy-agent-activity-cleanup'

class MemoryState {
  readonly values = new Map<string, unknown>()
  get<T>(key: string): T | undefined {
    return this.values.get(key) as T | undefined
  }
  async update(key: string, value: unknown): Promise<void> {
    if (value === undefined) this.values.delete(key)
    else this.values.set(key, value)
  }
}

const directories: string[] = []

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

async function createContext() {
  const storage = await mkdtemp(join(tmpdir(), 'devpulse-legacy-agent-'))
  directories.push(storage)
  return {
    storage,
    context: {
      globalStorageUri: { fsPath: storage },
      globalState: new MemoryState(),
      workspaceState: new MemoryState(),
    },
  }
}

describe('legacy agent activity cleanup', () => {
  it('removes the retired agent store and state keys while keeping the Git cache', async () => {
    const { storage, context } = await createContext()
    for (const file of [...legacyAgentActivityStoreFiles, 'devpulse-cache.sqlite3']) await writeFile(join(storage, file), 'x')
    context.globalState.values.set(legacyAgentActivityKeys.globalSources, [{ id: 'source' }])
    context.globalState.values.set('cellaxonDevPulse.participantTree', { keep: true })
    context.workspaceState.values.set(legacyAgentActivityKeys.workspaceSavedFilters, [{ id: 'filter' }])

    await removeLegacyAgentActivityData(context as never)

    expect(await readdir(storage)).toEqual(['devpulse-cache.sqlite3'])
    expect(context.globalState.values.has(legacyAgentActivityKeys.globalSources)).toBe(false)
    expect(context.globalState.values.get('cellaxonDevPulse.participantTree')).toEqual({ keep: true })
    expect(context.workspaceState.values.has(legacyAgentActivityKeys.workspaceSavedFilters)).toBe(false)
  })

  it('is a no-op when no legacy data exists', async () => {
    const { storage, context } = await createContext()
    await expect(removeLegacyAgentActivityData(context as never)).resolves.toBeUndefined()
    expect(await readdir(storage)).toEqual([])
  })
})
