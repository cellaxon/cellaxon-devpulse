import { execFile } from 'node:child_process'
import { realpath } from 'node:fs/promises'
import path from 'node:path'
import { findGitExecutable, GitNotFoundError } from '@cellaxon/devpulse-statistics-core'
import { LocalizedError } from './localized-error'

export interface RepositoryContext {
  readonly repositoryId: string
  readonly rootPath: string
  readonly displayName: string
  readonly branch: string
  readonly head: string
}

export async function resolveRepositoryContext(candidatePath: string): Promise<RepositoryContext> {
  const candidate = path.resolve(candidatePath)
  const isBare = await runGit(candidate, ['rev-parse', '--is-bare-repository']).catch((error) => {
    if (error instanceof GitNotFoundError) throw new LocalizedError('Git was not found. Install Git and make sure it is available on PATH.')
    throw new LocalizedError('Git repository root could not be resolved for {path}: {message}', { path: candidate, message: messageOf(error) })
  })
  if (isBare === 'true') {
    throw new LocalizedError('Bare Git repositories are not supported by DevPulse.')
  }

  const reportedRoot = await runGit(candidate, ['rev-parse', '--show-toplevel'])
  const rootPath = await realpath(reportedRoot)
  const [head, branch] = await Promise.all([
    runGit(rootPath, ['rev-parse', '--verify', 'HEAD']).catch(() => {
      throw new LocalizedError('This Git repository has no commit at HEAD yet.')
    }),
    runGit(rootPath, ['symbolic-ref', '--short', '-q', 'HEAD']).catch(() => '(detached)'),
  ])

  return {
    repositoryId: repositoryKey(rootPath),
    rootPath,
    displayName: path.basename(rootPath),
    branch,
    head,
  }
}

export function repositoryKey(rootPath: string): string {
  const normalized = path.normalize(rootPath).replace(/[\\/]+$/, '')
  return process.platform === 'win32' ? normalized.toLocaleLowerCase('en-US') : normalized
}

function runGit(rootPath: string, args: readonly string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      findGitExecutable(),
      ['-C', rootPath, ...args],
      { encoding: 'utf8', maxBuffer: 1024 * 1024, windowsHide: true },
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

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
