import { createHash } from 'node:crypto'
import { mkdirSync, rmSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { promisify } from 'node:util'
import { gzip, gunzip } from 'node:zlib'
import type { AnalysisSnapshot, SerializedStatisticsCube } from '@cellaxon/devpulse-statistics-core'

const gzipAsync = promisify(gzip)
const gunzipAsync = promisify(gunzip)
const schemaVersion = 1
const payloadSchemaVersion = 3
const maxSnapshotBytes = 64 * 1024 * 1024
const cacheBusyTimeoutMs = 250

export interface CacheDescriptor {
  readonly key: string
  readonly repositoryId: string
  readonly rootPath: string
  readonly displayName: string
  readonly fingerprint: string
  readonly preset: string
  readonly revision: string
  readonly includeMerges: boolean
  readonly timeZone: string
}

export interface CacheHit {
  readonly analysis: CachedAnalysisPayload
  readonly ageMs: number
}

export interface CachedAnalysisPayload {
  readonly schemaVersion: 3
  readonly snapshot: AnalysisSnapshot
  readonly cube: SerializedStatisticsCube
}

export interface CacheRepositorySummary {
  readonly repositoryId: string
  readonly displayName: string
  readonly rootPath: string
  readonly snapshotCount: number
  readonly compressedBytes: number
  readonly uncompressedBytes: number
  readonly lastAccessedAt: number
  readonly oldestCreatedAt: number
}

export interface CachePruneOptions {
  readonly maxAgeDays: number
  readonly maxSizeBytes: number
}

export interface CachePruneResult {
  readonly deletedSnapshots: number
  readonly remainingSnapshots: number
  readonly remainingBytes: number
}

export class CacheDatabase {
  readonly #database: DatabaseSync
  readonly #listeners = new Set<() => void>()
  readonly isPersistent: boolean
  readonly initializationError?: string
  #autoPruneOptions?: CachePruneOptions

  constructor(readonly path: string) {
    try {
      mkdirSync(dirname(path), { recursive: true })
      this.#database = openPersistentDatabase(path)
      this.isPersistent = true
    } catch (error) {
      this.#database = openInitializedDatabase(':memory:')
      this.isPersistent = false
      this.initializationError = messageOf(error)
    }
  }

  key(value: unknown): string {
    return createHash('sha256').update(stableStringify(value)).digest('hex')
  }

  onDidChange(listener: () => void): () => void {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  setAutoPruneOptions(options: CachePruneOptions | undefined): void {
    this.#autoPruneOptions = options
  }

  async get(key: string, now = Date.now()): Promise<CacheHit | undefined> {
    if (!isCacheKey(key)) return undefined
    try {
      const row = this.#database.prepare(`
        SELECT payload, created_at
        FROM snapshots
        WHERE cache_key = ?
      `).get(key) as { payload: Uint8Array; created_at: number } | undefined
      if (!row) return undefined
      const json = await gunzipAsync(row.payload, { maxOutputLength: maxSnapshotBytes })
      const analysis = JSON.parse(json.toString('utf8')) as unknown
      if (!isCachedAnalysis(analysis)) throw new Error('Invalid cache snapshot schema.')
      this.#database.prepare('UPDATE snapshots SET last_accessed_at = ? WHERE cache_key = ?').run(now, key)
      this.#database.prepare('UPDATE repositories SET last_accessed_at = ? WHERE repository_id = ?').run(now, analysis.snapshot.repositoryId)
      return { analysis, ageMs: Math.max(0, now - row.created_at) }
    } catch {
      try {
        this.#database.prepare('DELETE FROM snapshots WHERE cache_key = ?').run(key)
        this.#database.exec('DELETE FROM repositories WHERE NOT EXISTS (SELECT 1 FROM snapshots WHERE snapshots.repository_id = repositories.repository_id)')
        this.#emit()
      } catch {
        // A locked database is treated as a cache miss and never blocks Git analysis.
      }
      return undefined
    }
  }

  async put(descriptor: CacheDescriptor, analysis: CachedAnalysisPayload, now = Date.now()): Promise<boolean> {
    if (!isCacheKey(descriptor.key)) return false
    let inTransaction = false
    try {
      const json = Buffer.from(JSON.stringify(analysis), 'utf8')
      if (json.length > maxSnapshotBytes) return false
      const payload = await gzipAsync(json, { level: 6 })
      this.#database.exec('BEGIN IMMEDIATE')
      inTransaction = true
      this.#database.prepare(`
        INSERT INTO repositories(repository_id, root_path, display_name, created_at, updated_at, last_accessed_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(repository_id) DO UPDATE SET
          root_path = excluded.root_path,
          display_name = excluded.display_name,
          updated_at = excluded.updated_at,
          last_accessed_at = excluded.last_accessed_at
      `).run(descriptor.repositoryId, descriptor.rootPath, descriptor.displayName, now, now, now)
      this.#database.prepare(`
        INSERT INTO snapshots(
          cache_key, repository_id, fingerprint, preset, revision, include_merges, timezone,
          created_at, last_accessed_at, uncompressed_bytes, payload
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(cache_key) DO UPDATE SET
          fingerprint = excluded.fingerprint,
          created_at = excluded.created_at,
          last_accessed_at = excluded.last_accessed_at,
          uncompressed_bytes = excluded.uncompressed_bytes,
          payload = excluded.payload
      `).run(
        descriptor.key,
        descriptor.repositoryId,
        descriptor.fingerprint,
        descriptor.preset,
        descriptor.revision,
        descriptor.includeMerges ? 1 : 0,
        descriptor.timeZone,
        now,
        now,
        json.length,
        payload,
      )
      this.#database.exec('COMMIT')
      inTransaction = false
      try {
        if (this.#autoPruneOptions) this.prune(this.#autoPruneOptions, now)
      } catch {
        // A maintenance failure does not invalidate the committed snapshot.
      }
      this.#emit()
      return true
    } catch {
      if (inTransaction) {
        try {
          this.#database.exec('ROLLBACK')
        } catch {
          // The cache remains an optional optimization.
        }
      }
      return false
    }
  }

  listRepositories(): readonly CacheRepositorySummary[] {
    return this.#database.prepare(`
      SELECT
        repositories.repository_id AS repositoryId,
        repositories.display_name AS displayName,
        repositories.root_path AS rootPath,
        COUNT(snapshots.cache_key) AS snapshotCount,
        COALESCE(SUM(length(snapshots.payload)), 0) AS compressedBytes,
        COALESCE(SUM(snapshots.uncompressed_bytes), 0) AS uncompressedBytes,
        MAX(repositories.last_accessed_at) AS lastAccessedAt,
        COALESCE(MIN(snapshots.created_at), repositories.created_at) AS oldestCreatedAt
      FROM repositories
      LEFT JOIN snapshots ON snapshots.repository_id = repositories.repository_id
      GROUP BY repositories.repository_id
      ORDER BY lastAccessedAt DESC, displayName ASC
    `).all() as unknown as readonly CacheRepositorySummary[]
  }

  deleteRepository(repositoryId: string): number {
    const before = this.#snapshotCount()
    this.#database.prepare('DELETE FROM repositories WHERE repository_id = ?').run(repositoryId)
    const deleted = before - this.#snapshotCount()
    if (deleted > 0) this.#afterDelete()
    return deleted
  }

  deleteSnapshot(key: string): boolean {
    if (!isCacheKey(key)) return false
    try {
      const deleted = Number(this.#database.prepare('DELETE FROM snapshots WHERE cache_key = ?').run(key).changes) > 0
      if (deleted) {
        this.#database.exec('DELETE FROM repositories WHERE NOT EXISTS (SELECT 1 FROM snapshots WHERE snapshots.repository_id = repositories.repository_id)')
        this.#afterDelete()
      }
      return deleted
    } catch {
      return false
    }
  }

  clear(): number {
    const deleted = this.#snapshotCount()
    this.#database.exec('DELETE FROM repositories; PRAGMA incremental_vacuum;')
    if (deleted > 0) this.#emit()
    return deleted
  }

  prune(options: CachePruneOptions, now = Date.now()): CachePruneResult {
    const before = this.#snapshotCount()
    const cutoff = now - Math.max(1, options.maxAgeDays) * 24 * 60 * 60 * 1000
    this.#database.prepare('DELETE FROM snapshots WHERE last_accessed_at < ?').run(cutoff)
    let remainingBytes = this.#payloadBytes()
    if (remainingBytes > options.maxSizeBytes) {
      const rows = this.#database.prepare('SELECT cache_key, length(payload) AS bytes FROM snapshots ORDER BY last_accessed_at ASC').all() as unknown as readonly { cache_key: string; bytes: number }[]
      const remove = this.#database.prepare('DELETE FROM snapshots WHERE cache_key = ?')
      for (const row of rows) {
        if (remainingBytes <= options.maxSizeBytes) break
        remove.run(row.cache_key)
        remainingBytes -= row.bytes
      }
    }
    this.#database.exec(`
      DELETE FROM repositories
      WHERE NOT EXISTS (SELECT 1 FROM snapshots WHERE snapshots.repository_id = repositories.repository_id);
      PRAGMA optimize;
      PRAGMA incremental_vacuum;
    `)
    const remainingSnapshots = this.#snapshotCount()
    const deletedSnapshots = before - remainingSnapshots
    if (deletedSnapshots > 0) this.#emit()
    return { deletedSnapshots, remainingSnapshots, remainingBytes: this.#payloadBytes() }
  }

  async fileSizeBytes(): Promise<number> {
    if (!this.isPersistent) return 0
    const files = [this.path, `${this.path}-wal`, `${this.path}-shm`]
    const sizes = await Promise.all(files.map((file) => stat(file).then((item) => item.size).catch(() => 0)))
    return sizes.reduce((total, size) => total + size, 0)
  }

  close(): void {
    this.#database.close()
  }

  #snapshotCount(): number {
    const row = this.#database.prepare('SELECT COUNT(*) AS count FROM snapshots').get() as { count: number }
    return row.count
  }

  #payloadBytes(): number {
    const row = this.#database.prepare('SELECT COALESCE(SUM(length(payload)), 0) AS bytes FROM snapshots').get() as { bytes: number }
    return row.bytes
  }

  #afterDelete(): void {
    this.#database.exec('PRAGMA optimize; PRAGMA incremental_vacuum;')
    this.#emit()
  }

  #emit(): void {
    for (const listener of this.#listeners) {
      try {
        listener()
      } catch {
        // Cache observers must not change the outcome of a committed write or cleanup.
      }
    }
  }
}

class CacheSchemaError extends Error {}

function openPersistentDatabase(path: string): DatabaseSync {
  try {
    return openInitializedDatabase(path)
  } catch (error) {
    if (!shouldResetCache(error)) throw error
    removeCacheFiles(path)
    return openInitializedDatabase(path)
  }
}

function openInitializedDatabase(path: string): DatabaseSync {
  const database = new DatabaseSync(path, { timeout: cacheBusyTimeoutMs })
  try {
    const version = database.prepare('PRAGMA user_version').get() as { user_version: number }
    if (version.user_version !== 0 && version.user_version !== schemaVersion) {
      throw new CacheSchemaError(`Unsupported DevPulse cache schema ${version.user_version}.`)
    }
    database.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = ${cacheBusyTimeoutMs};
      PRAGMA auto_vacuum = INCREMENTAL;
      CREATE TABLE IF NOT EXISTS repositories (
        repository_id TEXT PRIMARY KEY,
        root_path TEXT NOT NULL,
        display_name TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        last_accessed_at INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS snapshots (
        cache_key TEXT PRIMARY KEY,
        repository_id TEXT NOT NULL REFERENCES repositories(repository_id) ON DELETE CASCADE,
        fingerprint TEXT NOT NULL,
        preset TEXT NOT NULL,
        revision TEXT NOT NULL,
        include_merges INTEGER NOT NULL CHECK(include_merges IN (0, 1)),
        timezone TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        last_accessed_at INTEGER NOT NULL,
        uncompressed_bytes INTEGER NOT NULL,
        payload BLOB NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS snapshots_repository_accessed
        ON snapshots(repository_id, last_accessed_at DESC);
      CREATE INDEX IF NOT EXISTS snapshots_accessed
        ON snapshots(last_accessed_at ASC);
      PRAGMA user_version = ${schemaVersion};
    `)
    database.prepare('SELECT repository_id, root_path, display_name, last_accessed_at FROM repositories LIMIT 0').all()
    database.prepare('SELECT cache_key, repository_id, uncompressed_bytes, payload FROM snapshots LIMIT 0').all()
    return database
  } catch (error) {
    try {
      database.close()
    } catch {
      // Preserve the original initialization error.
    }
    throw error
  }
}

function shouldResetCache(error: unknown): boolean {
  if (error instanceof CacheSchemaError) return true
  return /database disk image is malformed|file is not a database|no such (?:table|column)|has no column named/iu.test(messageOf(error))
}

function removeCacheFiles(path: string): void {
  for (const file of [path, `${path}-wal`, `${path}-shm`]) {
    rmSync(file, { force: true, maxRetries: 3, retryDelay: 50 })
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`)
      .join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

function isSnapshot(value: unknown): value is AnalysisSnapshot {
  if (!value || typeof value !== 'object') return false
  const snapshot = value as Partial<AnalysisSnapshot>
  return (
    snapshot.schemaVersion === schemaVersion &&
    typeof snapshot.repositoryId === 'string' &&
    typeof snapshot.rootPath === 'string' &&
    typeof snapshot.head === 'string' &&
    Array.isArray(snapshot.authors) &&
    Array.isArray(snapshot.commits) &&
    !!snapshot.options
  )
}

function isCachedAnalysis(value: unknown): value is CachedAnalysisPayload {
  if (!value || typeof value !== 'object') return false
  const analysis = value as Partial<CachedAnalysisPayload>
  return (
    analysis.schemaVersion === payloadSchemaVersion &&
    isSnapshot(analysis.snapshot) &&
    !!analysis.cube &&
    analysis.cube.schemaVersion === 2 &&
    analysis.cube.repositoryId === analysis.snapshot.repositoryId &&
    analysis.cube.head === analysis.snapshot.head &&
    Array.isArray(analysis.cube.cells)
  )
}

function isCacheKey(value: string): boolean {
  return /^[a-f0-9]{64}$/.test(value)
}
