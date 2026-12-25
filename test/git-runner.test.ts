import { execFile } from 'node:child_process'
import { mkdtemp, mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildLogArguments, collectGitHistory, collectGitStateFingerprint, GitCommandCancelledError } from '../packages/statistics-core/src/git-runner'
import { createStatisticsCube } from '../packages/statistics-core/src/statistics-engine'

let fixtureRoot: string
let repositoryRoot: string

beforeAll(async () => {
  fixtureRoot = await mkdtemp(path.join(tmpdir(), 'devpulse-git-runner-'))
  repositoryRoot = path.join(fixtureRoot, 'repository')
  await mkdir(repositoryRoot)
  await git(repositoryRoot, ['init', '-b', 'main'])
  await git(repositoryRoot, ['config', 'user.name', 'Canonical User'])
  await git(repositoryRoot, ['config', 'user.email', 'canonical@example.test'])
  await writeFile(path.join(repositoryRoot, '한글 파일.txt'), 'first\n', 'utf8')
  await git(repositoryRoot, ['add', '.'])
  await git(repositoryRoot, ['commit', '-m', 'root'])

  await rename(path.join(repositoryRoot, '한글 파일.txt'), path.join(repositoryRoot, 'renamed 한글.txt'))
  await writeFile(
    path.join(repositoryRoot, '.mailmap'),
    'Canonical User <canonical@example.test> Alias User <alias@example.test>\n',
    'utf8',
  )
  await git(repositoryRoot, ['add', '.'])
  await git(repositoryRoot, ['commit', '-m', 'alias rename'], {
    GIT_AUTHOR_NAME: 'Alias User',
    GIT_AUTHOR_EMAIL: 'alias@example.test',
  })
})

afterAll(async () => {
  await rm(fixtureRoot, { force: true, recursive: true, maxRetries: 5, retryDelay: 100 })
})

describe('Git history collector', () => {
  it('streams numstat and applies mailmap while retaining alias metadata', async () => {
    const snapshot = await collectGitHistory({
      repositoryId: 'fixture',
      rootPath: repositoryRoot,
      revision: 'HEAD',
      includeMerges: false,
      excludePatterns: [],
    })

    expect(snapshot.commits).toHaveLength(2)
    expect(snapshot.authors).toHaveLength(1)
    expect(snapshot.authors[0]?.name).toBe('Canonical User')
    expect(snapshot.authors[0]?.aliases.map((alias) => alias.name)).toContain('Alias User')
    expect(snapshot.currentAuthorId).toBe(snapshot.authors[0]?.id)
    expect(snapshot.commits.flatMap((commit) => commit.fileChanges).some((change) => change.renamed)).toBe(true)
    expect(snapshot.commits.flatMap((commit) => commit.fileChanges).some((change) => change.path === 'renamed 한글.txt')).toBe(true)

    const from = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    const to = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
    const result = createStatisticsCube(snapshot, 'UTC').project({
      mode: 'overall',
      authorIds: [],
      grain: 'day',
      from,
      to,
      timeZone: 'UTC',
    })
    expect(result.summary.commits).toBe(2)
    expect(result.summary.fileChanges).toBe(3)
    expect(result.summary.additions).toBe(2)
  })

  it('removes excluded paths from collected file changes', async () => {
    const snapshot = await collectGitHistory({
      repositoryId: 'fixture',
      rootPath: repositoryRoot,
      revision: 'HEAD',
      includeMerges: false,
      excludePatterns: ['.mailmap'],
    })

    expect(snapshot.commits.flatMap((commit) => commit.fileChanges).some((change) => change.path === '.mailmap')).toBe(false)
  })

  it('invalidates fingerprints for mailmap and all-ref changes without changing HEAD', async () => {
    const root = path.join(fixtureRoot, 'fingerprint-repository')
    await mkdir(root)
    await git(root, ['init', '-b', 'main'])
    await git(root, ['config', 'user.name', 'Fingerprint User'])
    await git(root, ['config', 'user.email', 'fingerprint@example.test'])
    await writeFile(path.join(root, 'file.txt'), 'root\n', 'utf8')
    await git(root, ['add', '.'])
    await git(root, ['commit', '-m', 'root'])
    const headBefore = await collectGitStateFingerprint(root, 'HEAD')
    const allBefore = await collectGitStateFingerprint(root, 'all')

    await writeFile(path.join(root, '.mailmap'), 'Canonical <canonical@example.test> Fingerprint User <fingerprint@example.test>\n', 'utf8')
    const headAfterMailmap = await collectGitStateFingerprint(root, 'HEAD')
    const allAfterMailmap = await collectGitStateFingerprint(root, 'all')
    await git(root, ['branch', 'legacy'])
    const allAfterRef = await collectGitStateFingerprint(root, 'all')

    expect(headAfterMailmap).not.toBe(headBefore)
    expect(allAfterMailmap).not.toBe(allBefore)
    expect(allAfterRef).not.toBe(allAfterMailmap)
  })

  it('limits Git by committer date only and passes no pathspec exclusions', () => {
    const args = buildLogArguments({
      repositoryId: 'fixture',
      rootPath: repositoryRoot,
      revision: 'all',
      from: '2026-01-01T00:00:00Z',
      to: '2026-01-31T23:59:59Z',
      includeMerges: false,
      excludePatterns: ['**/generated/**', '**/*.lock'],
    })

    expect(args).toContain('--all')
    expect(args).toContain('--no-merges')
    expect(args).toContain('--since=2026-01-01T00:00:00Z')
    expect(args.some((arg) => arg.startsWith('--until'))).toBe(false)
    expect(args).not.toContain('--')
    expect(args.some((arg) => arg.includes('exclude'))).toBe(false)
  })

  it('selects commits by author date even when they were committed outside the range', async () => {
    const root = path.join(fixtureRoot, 'author-date-repository')
    await mkdir(root)
    await git(root, ['init', '-b', 'main'])
    await git(root, ['config', 'user.name', 'Date User'])
    await git(root, ['config', 'user.email', 'date@example.test'])
    const commitAt = async (file: string, author: string, committer: string) => {
      await writeFile(path.join(root, file), `${file}\n`, 'utf8')
      await git(root, ['add', '.'])
      await git(root, ['commit', '-m', file], { GIT_AUTHOR_DATE: author, GIT_COMMITTER_DATE: committer })
    }
    await commitAt('rebased.txt', '2026-10-15T12:00:00Z', '2026-11-20T12:00:00Z')
    await commitAt('late.txt', '2026-09-29T12:00:00Z', '2026-10-02T12:00:00Z')
    await commitAt('inside.txt', '2026-10-20T12:00:00Z', '2026-10-20T12:00:00Z')

    const snapshot = await collectGitHistory({
      repositoryId: 'author-date',
      rootPath: root,
      revision: 'HEAD',
      from: '2026-10-01T00:00:00.000Z',
      to: '2026-10-31T23:59:59.999Z',
      includeMerges: false,
      excludePatterns: [],
    })

    expect(snapshot.commits.map((commit) => commit.fileChanges[0]?.path).sort()).toEqual(['inside.txt', 'rebased.txt'])
    const project = (grain: 'day' | 'week' | 'month') => createStatisticsCube(snapshot, 'UTC').project({
      mode: 'overall',
      authorIds: [],
      grain,
      from: '2026-10-01T00:00:00.000Z',
      to: '2026-10-31T23:59:59.999Z',
      timeZone: 'UTC',
    }).summary.commits
    expect([project('day'), project('week'), project('month')]).toEqual([2, 2, 2])
  })

  it('keeps commits whose changed files are all excluded from line statistics', async () => {
    const root = path.join(fixtureRoot, 'exclusion-repository')
    await mkdir(path.join(root, 'packages', 'app', 'dist'), { recursive: true })
    await git(root, ['init', '-b', 'main'])
    await git(root, ['config', 'user.name', 'Exclude User'])
    await git(root, ['config', 'user.email', 'exclude@example.test'])
    await writeFile(path.join(root, 'package-lock.json'), '{}\n', 'utf8')
    await git(root, ['add', '.'])
    await git(root, ['commit', '-m', 'lockfile only'])
    await writeFile(path.join(root, 'packages', 'app', 'dist', 'bundle.js'), 'built\n', 'utf8')
    await writeFile(path.join(root, 'source.ts'), 'source\n', 'utf8')
    await git(root, ['add', '.'])
    await git(root, ['commit', '-m', 'source and nested dist'])

    const snapshot = await collectGitHistory({
      repositoryId: 'exclusion',
      rootPath: root,
      revision: 'HEAD',
      includeMerges: false,
      excludePatterns: ['**/package-lock.json', '**/dist/**'],
    })

    expect(snapshot.commits).toHaveLength(2)
    expect(snapshot.options.excludePatterns).toEqual(['**/package-lock.json', '**/dist/**'])
    expect(snapshot.commits.flatMap((commit) => commit.fileChanges.map((change) => change.path))).toEqual(['source.ts'])
  })

  it('honors an already-cancelled analysis signal', async () => {
    const controller = new AbortController()
    controller.abort()

    await expect(
      collectGitHistory(
        {
          repositoryId: 'fixture',
          rootPath: repositoryRoot,
          revision: 'HEAD',
          includeMerges: false,
          excludePatterns: [],
        },
        controller.signal,
      ),
    ).rejects.toBeInstanceOf(GitCommandCancelledError)
  })

  it('includes or excludes merge commits according to the snapshot option', async () => {
    const mergeRoot = path.join(fixtureRoot, 'merge-repository')
    await mkdir(mergeRoot)
    await git(mergeRoot, ['init', '-b', 'main'])
    await git(mergeRoot, ['config', 'user.name', 'Merge User'])
    await git(mergeRoot, ['config', 'user.email', 'merge@example.test'])
    await writeFile(path.join(mergeRoot, 'root.txt'), 'root\n', 'utf8')
    await git(mergeRoot, ['add', '.'])
    await git(mergeRoot, ['commit', '-m', 'root'])
    await git(mergeRoot, ['checkout', '-b', 'feature'])
    await writeFile(path.join(mergeRoot, 'feature.txt'), 'feature\n', 'utf8')
    await git(mergeRoot, ['add', '.'])
    await git(mergeRoot, ['commit', '-m', 'feature'])
    await git(mergeRoot, ['checkout', 'main'])
    await writeFile(path.join(mergeRoot, 'main.txt'), 'main\n', 'utf8')
    await git(mergeRoot, ['add', '.'])
    await git(mergeRoot, ['commit', '-m', 'main'])
    await git(mergeRoot, ['merge', '--no-ff', 'feature', '-m', 'merge feature'])

    const baseOptions = {
      repositoryId: 'merge-fixture',
      rootPath: mergeRoot,
      revision: 'HEAD' as const,
      excludePatterns: [],
    }
    const excluded = await collectGitHistory({ ...baseOptions, includeMerges: false })
    const included = await collectGitHistory({ ...baseOptions, includeMerges: true })

    expect(excluded.commits).toHaveLength(3)
    expect(included.commits).toHaveLength(4)
    expect(excluded.commits.every((commit) => commit.parentHashes.length < 2)).toBe(true)
    expect(included.commits.some((commit) => commit.parentHashes.length === 2)).toBe(true)
  })
})

function git(
  cwd: string,
  args: readonly string[],
  extraEnvironment: Readonly<Record<string, string>> = {},
): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      ['-C', cwd, ...args],
      { encoding: 'utf8', env: { ...process.env, ...extraEnvironment }, windowsHide: true },
      (error, stdout, stderr) => {
        if (error) {
          reject(new Error(stderr.trim() || error.message))
          return
        }
        resolve(stdout.trim())
      },
    )
  })
}
