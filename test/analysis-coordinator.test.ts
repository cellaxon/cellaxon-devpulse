import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import { AnalysisCoordinator } from '../src/extension/analysis-coordinator'
import { CacheDatabase } from '../src/extension/cache-database'

const temporaryDirectories: string[] = []

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }),
    ),
  )
})

describe('analysis coordinator SQLite integration', () => {
  it('restores a serialized cube on repeated open and bypasses it on refresh', { timeout: 30_000 }, async () => {
    const directory = await mkdtemp(join(tmpdir(), 'devpulse-coordinator-'))
    temporaryDirectories.push(directory)
    const repositoryRoot = join(directory, 'repository')
    await mkdir(repositoryRoot)
    await git(repositoryRoot, ['init', '-b', 'main'])
    await git(repositoryRoot, ['config', 'user.name', 'Cache User'])
    await git(repositoryRoot, ['config', 'user.email', 'cache-user@example.test'])
    await writeFile(join(repositoryRoot, 'file.ts'), 'export const value = 1\n', 'utf8')
    await git(repositoryRoot, ['add', '.'])
    await git(repositoryRoot, ['commit', '-m', 'fixture'])
    const head = await git(repositoryRoot, ['rev-parse', 'HEAD'])
    const cache = new CacheDatabase(join(directory, 'cache.sqlite3'))
    const repository = {
      repositoryId: 'repository-cache-test',
      rootPath: repositoryRoot,
      displayName: 'repository',
      branch: 'main',
      head,
    }
    const request = { preset: '30d' as const, revision: 'HEAD' as const, includeMerges: false }

    try {
      const first = await new AnalysisCoordinator(cache).analyze(repository, request)
      const second = await new AnalysisCoordinator(cache).analyze(repository, request)
      const refreshed = await new AnalysisCoordinator(cache).analyze(repository, request, undefined, true)

      expect(first.analysis.source).toBe('fresh')
      expect(second.analysis.source).toBe('cache')
      expect(second.result.rows).toEqual(first.result.rows)
      expect(second.result.summary).toEqual(first.result.summary)

      const raw = new DatabaseSync(join(directory, 'cache.sqlite3'))
      const row = raw.prepare('SELECT cache_key, payload FROM snapshots LIMIT 1').get() as {
        cache_key: string
        payload: Uint8Array
      }
      const corrupted = JSON.parse(gunzipSync(row.payload).toString('utf8')) as {
        cube: { cells: { commits: number }[] }
      }
      corrupted.cube.cells[0]!.commits = -1
      raw.prepare('UPDATE snapshots SET payload = ? WHERE cache_key = ?').run(
        gzipSync(Buffer.from(JSON.stringify(corrupted))),
        row.cache_key,
      )
      raw.close()
      const recovered = await new AnalysisCoordinator(cache).analyze(repository, request)
      expect(recovered.analysis.source).toBe('fresh')
      expect(recovered.result.summary).toEqual(first.result.summary)

      expect(refreshed.analysis.source).toBe('fresh')
    } finally {
      cache.close()
    }
  })

  it('rejects unsafe grain ranges before accessing Git', async () => {
    const repository = {
      repositoryId: 'missing-repository',
      rootPath: join(tmpdir(), 'devpulse-range-guard-missing'),
      displayName: 'missing',
      branch: 'main',
      head: 'missing',
    }
    const coordinator = new AnalysisCoordinator()
    await expect(coordinator.analyze(repository, {
      preset: 'custom',
      fromDate: '2000-01-01',
      toDate: '2000-01-15',
      revision: 'HEAD',
      includeMerges: false,
      selection: { mode: 'overall', authorIds: [], grain: 'hour' },
    })).rejects.toThrow('maximum analysis period of 14 days')
    await expect(coordinator.analyze(repository, {
      preset: 'all',
      revision: 'HEAD',
      includeMerges: false,
      selection: { mode: 'overall', authorIds: [], grain: 'day' },
    })).rejects.toThrow('All history can only be analyzed with the yearly unit')
  })
})

function git(cwd: string, args: readonly string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile('git', ['-C', cwd, ...args], { encoding: 'utf8', windowsHide: true }, (error, stdout, stderr) => {
      if (error) reject(new Error(stderr.trim() || error.message))
      else resolve(stdout.trim())
    })
  })
}
