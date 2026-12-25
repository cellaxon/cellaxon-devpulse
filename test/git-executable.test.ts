import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { chmod, copyFile, link, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { collectGitHistory, collectGitStateFingerprint } from '../packages/statistics-core/src/git-runner'
import { findGitExecutable } from '../packages/statistics-core/src/git-executable'
import { resolveRepositoryContext } from '../src/extension/repository-context'

const windows = process.platform === 'win32'
const originalPath = process.env.PATH
const originalDirectory = process.cwd()
const currentDirectoryLookup = 'NoDefaultCurrentDirectoryInExePath'
const originalLookup = process.env[currentDirectoryLookup]
let fixtureRoot: string
let repositoryRoot: string
let marker: string

beforeAll(async () => {
  // Windows skips the current directory when this variable is set, which would hide
  // the problem. VS Code normally runs without it.
  delete process.env[currentDirectoryLookup]
  fixtureRoot = await mkdtemp(path.join(tmpdir(), 'devpulse-git-executable-'))
  repositoryRoot = path.join(fixtureRoot, 'repository')
  marker = path.join(fixtureRoot, 'fake-git-ran')
  await mkdir(repositoryRoot)
  await writeFile(path.join(repositoryRoot, 'README.md'), '# fixture\n', 'utf8')
  const git = (...args: string[]) => execFileSync('git', ['-C', repositoryRoot, ...args], { windowsHide: true, stdio: 'ignore' })
  git('init', '-b', 'main')
  git('config', 'user.name', 'DevPulse Test')
  git('config', 'user.email', 'devpulse@example.test')
  git('add', 'README.md')
  git('commit', '-m', 'initial')
  await placeFakeGit()
}, 60_000)

afterEach(async () => {
  process.env.PATH = originalPath
  process.chdir(originalDirectory)
  await rm(marker, { force: true })
})

afterAll(async () => {
  if (originalLookup !== undefined) process.env[currentDirectoryLookup] = originalLookup
  await rm(fixtureRoot, { force: true, recursive: true, maxRetries: 5, retryDelay: 100 })
})

describe('Git executable lookup', () => {
  it('has a fake git that leaves a marker when it is executed', () => {
    execFileSync(path.join(repositoryRoot, windows ? 'git.exe' : 'git'), ['-C', repositoryRoot, 'rev-parse'], {
      cwd: repositoryRoot,
      windowsHide: true,
    })
    expect(existsSync(marker)).toBe(true)
  })

  it('does not run a git executable from the analyzed repository', async () => {
    const snapshot = await collectGitHistory(analysisOptions()).catch((error: unknown) => error)
    await collectGitStateFingerprint(repositoryRoot, 'HEAD').catch(() => undefined)

    expect(existsSync(marker)).toBe(false)
    expect(snapshot).toMatchObject({ commits: [{ authorName: 'DevPulse Test' }] })
  })

  it('does not run a git executable from the current directory while resolving a repository', async () => {
    process.chdir(repositoryRoot)
    const context = await resolveRepositoryContext(repositoryRoot).catch((error: unknown) => error)

    expect(existsSync(marker)).toBe(false)
    expect(context).toMatchObject({ branch: 'main' })
  })

  it('ignores relative PATH entries', async () => {
    process.chdir(repositoryRoot)
    process.env.PATH = ['.', '', originalPath].join(path.delimiter)
    const results = await Promise.all([
      resolveRepositoryContext(repositoryRoot).catch((error: unknown) => error),
      collectGitHistory(analysisOptions()).catch((error: unknown) => error),
    ])

    expect(existsSync(marker)).toBe(false)
    expect(results).toMatchObject([{ branch: 'main' }, { commits: [{}] }])
  })

  it('returns the first match from an absolute PATH entry', () => {
    const missing = path.join(fixtureRoot, 'missing')
    const expected = path.join(repositoryRoot, windows ? 'git.exe' : 'git')
    expect(findGitExecutable([missing, repositoryRoot].join(path.delimiter))).toBe(expected)
    if (!windows) return
    expect(findGitExecutable(`"${repositoryRoot}"`)).toBe(expected)
    const withoutDrive = repositoryRoot.slice(2)
    expect(() => findGitExecutable(withoutDrive)).toThrow('Git was not found')
  })

  it('reports a clear error when PATH has no Git', async () => {
    process.chdir(repositoryRoot)
    process.env.PATH = ['.', path.join(fixtureRoot, 'missing')].join(path.delimiter)

    await expect(resolveRepositoryContext(repositoryRoot)).rejects.toThrow('Git was not found. Install Git and make sure it is available on PATH.')
    await expect(collectGitHistory(analysisOptions())).rejects.toThrow('Git was not found. Install Git and make sure it is available on PATH.')
    expect(existsSync(marker)).toBe(false)
  })
})

function analysisOptions() {
  return { repositoryId: 'fixture', rootPath: repositoryRoot, revision: 'HEAD', includeMerges: false, excludePatterns: [] } as const
}

/**
 * On Windows the fake is Node itself: `git.exe -C <folder> rev-parse` makes Node
 * run `rev-parse.js` from the current directory. Elsewhere it is a shell script.
 */
async function placeFakeGit(): Promise<void> {
  if (windows) {
    const target = path.join(repositoryRoot, 'git.exe')
    await link(process.execPath, target).catch(() => copyFile(process.execPath, target))
    await writeFile(path.join(repositoryRoot, 'rev-parse.js'), `require('node:fs').writeFileSync(${JSON.stringify(marker)}, '')\n`, 'utf8')
    return
  }
  const target = path.join(repositoryRoot, 'git')
  await writeFile(target, `#!/bin/sh\n: > '${marker}'\n`, 'utf8')
  await chmod(target, 0o755)
}
