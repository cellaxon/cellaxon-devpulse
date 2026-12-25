import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AnalysisSnapshot, GitCommitEvent } from '@cellaxon/devpulse-statistics-core'
import { createStatisticsCube, restoreStatisticsCube } from '@cellaxon/devpulse-statistics-core'
import { CacheDatabase } from '../src/extension/cache-database'

const sizes = [10_000, 100_000] as const
const extensions = ['ts', 'tsx', 'css', 'json', 'md', 'py', 'go'] as const

async function main(): Promise<void> {
  const results = []
  for (const commitCount of sizes) results.push(await benchmark(commitCount))
  console.log(JSON.stringify({ generatedAt: new Date().toISOString(), node: process.version, platform: `${process.platform}-${process.arch}`, results }, null, 2))
}

void main()

async function benchmark(commitCount: number) {
  const startedRss = process.memoryUsage().rss
  const snapshot = createSnapshot(commitCount)
  const cubeStarted = performance.now()
  const cube = createStatisticsCube(snapshot, 'Asia/Seoul')
  const cubeMs = performance.now() - cubeStarted
  const queryStarted = performance.now()
  const result = cube.project({
    mode: 'compare',
    authorIds: snapshot.authors.slice(0, 5).map((author) => author.id),
    grain: 'day',
    from: snapshot.options.from!,
    to: snapshot.options.to!,
    timeZone: 'Asia/Seoul',
  })
  const queryMs = performance.now() - queryStarted

  const directory = await mkdtemp(join(tmpdir(), 'devpulse-benchmark-'))
  const cache = new CacheDatabase(join(directory, 'cache.sqlite3'))
  const key = cache.key({ commitCount, fingerprint: snapshot.head })
  const cacheWriteStarted = performance.now()
  const cachedSnapshot = { ...snapshot, commits: [] }
  const cached = await cache.put({
    key,
    repositoryId: snapshot.repositoryId,
    rootPath: snapshot.rootPath,
    displayName: `benchmark-${commitCount}`,
    fingerprint: snapshot.head,
    preset: '365d',
    revision: 'HEAD',
    includeMerges: false,
    timeZone: 'Asia/Seoul',
  }, { schemaVersion: 3, snapshot: cachedSnapshot, cube: cube.serialize() })
  const cacheWriteMs = performance.now() - cacheWriteStarted
  const cacheReadStarted = performance.now()
  const hit = await cache.get(key)
  const cacheReadMs = performance.now() - cacheReadStarted
  const hydrateStarted = performance.now()
  if (hit) restoreStatisticsCube(hit.analysis.snapshot, 'Asia/Seoul', hit.analysis.cube)
  const hydrateMs = performance.now() - hydrateStarted
  const compressedBytes = cache.listRepositories()[0]?.compressedBytes ?? 0
  cache.close()
  await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  return {
    commitCount,
    cubeMs: round(cubeMs),
    queryMs: round(queryMs),
    cacheWriteMs: round(cacheWriteMs),
    cacheReadMs: round(cacheReadMs),
    hydrateMs: round(hydrateMs),
    cacheHit: cached && hit?.analysis.cube.head === snapshot.head,
    compressedBytes,
    rssDeltaMb: round((process.memoryUsage().rss - startedRss) / 1024 / 1024),
    projectedRows: result.rows.length,
  }
}

function createSnapshot(commitCount: number): AnalysisSnapshot {
  const authorCount = 20
  const authors = Array.from({ length: authorCount }, (_, index) => ({
    id: `author-${index}`,
    name: `Author ${index}`,
    email: `author-${index}@example.test`,
    aliases: [{ name: `Author ${index}`, email: `author-${index}@example.test` }],
  }))
  const from = Date.parse('2025-07-16T00:00:00.000Z')
  const span = Date.parse('2026-07-15T00:00:00.000Z') - from
  const commits: GitCommitEvent[] = Array.from({ length: commitCount }, (_, index) => {
    const author = authors[index % authorCount]!
    const epoch = Math.floor((from + Math.floor((span * index) / commitCount)) / 1000)
    return {
      hash: index.toString(16).padStart(40, '0'),
      parentHashes: index === 0 ? [] : [(index - 1).toString(16).padStart(40, '0')],
      authorId: author.id,
      authorName: author.name,
      authorEmail: author.email,
      rawAuthorName: author.name,
      rawAuthorEmail: author.email,
      authoredAtEpochSeconds: epoch,
      authoredAt: new Date(epoch * 1000).toISOString(),
      // One to three files per commit, spread over several languages and nested directories.
      fileChanges: Array.from({ length: 1 + index % 3 }, (_, offset) => {
        const file = (index + offset * 3_331) % 10_000
        return {
          path: `packages/package-${file % 40}/module-${file % 500}/file-${file}.${extensions[file % extensions.length]}`,
          additions: (index + offset) % 73,
          deletions: (index + offset) % 29,
          binary: false,
          renamed: false,
        }
      }),
    }
  })
  return {
    schemaVersion: 1,
    repositoryId: `benchmark-${commitCount}`,
    rootPath: `benchmark-${commitCount}`,
    revision: 'HEAD',
    head: commits.at(-1)!.hash,
    generatedAt: new Date().toISOString(),
    currentAuthorId: authors[0]!.id,
    authors,
    commits,
    options: {
      revision: 'HEAD',
      from: '2025-07-16T00:00:00.000Z',
      to: '2026-07-15T00:00:00.000Z',
      includeMerges: false,
      excludePatterns: [],
    },
  }
}

function round(value: number): number {
  return Math.round(value * 10) / 10
}
