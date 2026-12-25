import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { createStatisticsCube } from '@cellaxon/devpulse-statistics-core'
import type { AnalysisSnapshot } from '@cellaxon/devpulse-statistics-core'
import { afterEach, describe, expect, it } from 'vitest'
import { CacheDatabase } from '../src/extension/cache-database'

const temporaryDirectories: string[] = []

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }),
    ),
  )
})

describe('SQLite analysis cache', () => {
  it('stores a compressed snapshot, touches it, and reports repository usage', async () => {
    const { cache } = await createCache()
    const snapshot = createSnapshot('repository-a')
    const key = cache.key({ repositoryId: snapshot.repositoryId, fingerprint: 'head-a' })

    const analysis = cachedAnalysis(snapshot)
    expect(await cache.put(descriptor(key, snapshot, 'head-a'), analysis, 1_000)).toBe(true)
    expect((await cache.get(key, 2_000))?.analysis).toEqual(analysis)
    expect(cache.listRepositories()).toEqual([
      expect.objectContaining({ repositoryId: 'repository-a', snapshotCount: 1, lastAccessedAt: 2_000 }),
    ])
    expect(cache.deleteRepository('repository-a')).toBe(1)
    expect(cache.listRepositories()).toEqual([])
    cache.close()
  })

  it('automatically prunes stale and least-recently-used snapshots', async () => {
    const { cache } = await createCache()
    const snapshot = createSnapshot('repository-a')
    const oldKey = cache.key({ id: 'old' })
    const newKey = cache.key({ id: 'new' })
    const analysis = cachedAnalysis(snapshot)
    await cache.put(descriptor(oldKey, snapshot, 'old'), analysis, 1_000)
    await cache.put(descriptor(newKey, snapshot, 'new'), analysis, 10_000)

    const result = cache.prune({ maxAgeDays: 1, maxSizeBytes: Number.MAX_SAFE_INTEGER }, 2 * 24 * 60 * 60 * 1000)
    expect(result.deletedSnapshots).toBe(2)
    expect(result.remainingSnapshots).toBe(0)
    cache.close()
  })

  it('uses a deterministic key independent of object property order', async () => {
    const { cache } = await createCache()
    expect(cache.key({ a: 1, b: ['x'] })).toBe(cache.key({ b: ['x'], a: 1 }))
    cache.close()
  })

  it('treats a corrupted payload as a cache miss and removes the legacy row', async () => {
    const { cache, path } = await createCache()
    const snapshot = createSnapshot('repository-a')
    const key = cache.key({ id: 'corrupt' })
    await cache.put(descriptor(key, snapshot, 'head-a'), cachedAnalysis(snapshot))
    cache.close()
    const raw = new DatabaseSync(path)
    raw.prepare('UPDATE snapshots SET payload = ? WHERE cache_key = ?').run(Buffer.from('corrupt'), key)
    raw.close()
    const reopened = new CacheDatabase(path)
    expect(await reopened.get(key)).toBeUndefined()
    expect(reopened.listRepositories()).toEqual([])
    reopened.close()
  })

  it('treats a snapshot written before the breakdown existed as a cache miss', async () => {
    const { cache } = await createCache()
    const snapshot = createSnapshot('repository-a')
    const key = cache.key({ id: 'previous' })
    const { breakdown: _breakdown, ...previousCube } = cachedAnalysis(snapshot).cube
    const previous = { schemaVersion: 2, snapshot, cube: { ...previousCube, schemaVersion: 1 } }
    await cache.put(descriptor(key, snapshot, 'head-a'), previous as unknown as ReturnType<typeof cachedAnalysis>)
    expect(await cache.get(key)).toBeUndefined()
    expect(cache.listRepositories()).toEqual([])
    cache.close()
  })

  it('recreates a malformed SQLite file instead of blocking extension activation', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'devpulse-cache-corrupt-file-'))
    temporaryDirectories.push(directory)
    const path = join(directory, 'cache.sqlite3')
    await writeFile(path, 'not a sqlite database')

    const cache = new CacheDatabase(path)
    expect(cache.isPersistent).toBe(true)
    expect(cache.listRepositories()).toEqual([])
    cache.close()

    const reopened = new DatabaseSync(path)
    expect((reopened.prepare('PRAGMA user_version').get() as { user_version: number }).user_version).toBe(1)
    reopened.close()
  })

  it('recreates an unsupported future cache schema', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'devpulse-cache-future-schema-'))
    temporaryDirectories.push(directory)
    const path = join(directory, 'cache.sqlite3')
    const future = new DatabaseSync(path)
    future.exec('PRAGMA user_version = 999')
    future.close()

    const cache = new CacheDatabase(path)
    expect(cache.isPersistent).toBe(true)
    expect(cache.listRepositories()).toEqual([])
    cache.close()
  })

  it('uses a session-only cache when the persistent database cannot be opened', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'devpulse-cache-unavailable-'))
    temporaryDirectories.push(directory)
    const cache = new CacheDatabase(directory)
    const snapshot = createSnapshot('repository-memory')
    const key = cache.key({ repositoryId: snapshot.repositoryId })

    expect(cache.isPersistent).toBe(false)
    expect(cache.initializationError).toBeTruthy()
    expect(await cache.put(descriptor(key, snapshot, 'head-memory'), cachedAnalysis(snapshot))).toBe(true)
    expect((await cache.get(key))?.analysis.snapshot.repositoryId).toBe('repository-memory')
    expect(await cache.fileSizeBytes()).toBe(0)
    cache.close()
  })
})

async function createCache() {
  const directory = await mkdtemp(join(tmpdir(), 'devpulse-cache-'))
  temporaryDirectories.push(directory)
  const path = join(directory, 'cache.sqlite3')
  return { cache: new CacheDatabase(path), path }
}

function descriptor(key: string, snapshot: AnalysisSnapshot, fingerprint: string) {
  return {
    key,
    repositoryId: snapshot.repositoryId,
    rootPath: snapshot.rootPath,
    displayName: 'Repository A',
    fingerprint,
    preset: '90d',
    revision: 'HEAD',
    includeMerges: false,
    timeZone: 'Asia/Seoul',
  }
}

function createSnapshot(repositoryId: string): AnalysisSnapshot {
  return {
    schemaVersion: 1,
    repositoryId,
    rootPath: 'F:\\repository-a',
    revision: 'HEAD',
    head: 'a'.repeat(40),
    generatedAt: '2026-07-15T00:00:00.000Z',
    authors: [],
    commits: [],
    options: {
      revision: 'HEAD',
      from: '2026-04-16T00:00:00.000Z',
      to: '2026-07-15T00:00:00.000Z',
      includeMerges: false,
      excludePatterns: [],
    },
  }
}

function cachedAnalysis(snapshot: AnalysisSnapshot) {
  return {
    schemaVersion: 3 as const,
    snapshot,
    cube: createStatisticsCube(snapshot, 'Asia/Seoul').serialize(),
  }
}
