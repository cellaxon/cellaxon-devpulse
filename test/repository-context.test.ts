import { execFile } from 'node:child_process'
import { mkdtemp, mkdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { repositoryKey, resolveRepositoryContext } from '../src/extension/repository-context'

let fixtureRoot: string
let repositoryRoot: string

beforeAll(async () => {
  fixtureRoot = await mkdtemp(path.join(tmpdir(), 'devpulse-stage1-'))
  repositoryRoot = path.join(fixtureRoot, 'primary')
  await mkdir(repositoryRoot)
  await git(repositoryRoot, ['init', '-b', 'main'])
  await git(repositoryRoot, ['config', 'user.name', 'DevPulse Test'])
  await git(repositoryRoot, ['config', 'user.email', 'devpulse@example.test'])
  await writeFile(path.join(repositoryRoot, 'README.md'), '# fixture\n', 'utf8')
  await git(repositoryRoot, ['add', 'README.md'])
  await git(repositoryRoot, ['commit', '-m', 'initial'])
})

afterAll(async () => {
  await rm(fixtureRoot, { force: true, recursive: true, maxRetries: 5, retryDelay: 100 })
})

describe('repository context', () => {
  it('resolves a nested path to its canonical repository root, branch, and HEAD', async () => {
    const nestedPath = path.join(repositoryRoot, 'nested', 'folder')
    await mkdir(nestedPath, { recursive: true })

    const context = await resolveRepositoryContext(nestedPath)

    expect(context.rootPath).toBe(await realpath(repositoryRoot))
    expect(context.branch).toBe('main')
    expect(context.head).toMatch(/^[0-9a-f]{40}$/)
    expect(context.repositoryId).toBe(repositoryKey(context.rootPath))
  })

  it('keeps a linked Git worktree distinct from its primary worktree', async () => {
    const worktreeRoot = path.join(fixtureRoot, 'linked-worktree')
    await git(repositoryRoot, ['worktree', 'add', '-b', 'stage1-worktree', worktreeRoot])

    const primary = await resolveRepositoryContext(repositoryRoot)
    const linked = await resolveRepositoryContext(worktreeRoot)

    expect(linked.rootPath).toBe(await realpath(worktreeRoot))
    expect(linked.repositoryId).not.toBe(primary.repositoryId)
    expect(linked.branch).toBe('stage1-worktree')
  })

  it('rejects bare repositories with an actionable message', async () => {
    const bareRoot = path.join(fixtureRoot, 'bare.git')
    await git(fixtureRoot, ['init', '--bare', bareRoot])

    await expect(resolveRepositoryContext(bareRoot)).rejects.toThrow('Bare Git repositories are not supported')
  })

  it('rejects repositories without a HEAD commit', async () => {
    const emptyRoot = path.join(fixtureRoot, 'empty')
    await mkdir(emptyRoot)
    await git(emptyRoot, ['init', '-b', 'main'])

    await expect(resolveRepositoryContext(emptyRoot)).rejects.toThrow('no commit at HEAD')
  })
})

function git(cwd: string, args: readonly string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile('git', ['-C', cwd, ...args], { encoding: 'utf8', windowsHide: true }, (error, stdout, stderr) => {
      if (error) {
        reject(new Error(stderr.trim() || error.message))
        return
      }
      resolve(stdout.trim())
    })
  })
}
