import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { isAbsolute, join, resolve } from 'node:path'
import type { ChildProcessByStdio } from 'node:child_process'
import type { Readable } from 'node:stream'
import { GitLogStreamParser } from './git-log-parser'
import type { AnalysisOptions, AnalysisSnapshot, GitAuthor, GitAuthorAlias } from './types'
import { authorIdFromEmail } from './author'
import { findGitExecutable } from './git-executable'
import { createPathExcluder } from './path-filter'

const logFormat = '%x1e%H%x00%P%x00%aN%x00%aE%x00%an%x00%ae%x00%at%x00%ai%x00'
type GitChildProcess = ChildProcessByStdio<null, Readable, Readable>

export class GitCommandError extends Error {
  constructor(
    message: string,
    readonly exitCode?: number,
  ) {
    super(message)
    this.name = 'GitCommandError'
  }
}

export class GitCommandCancelledError extends Error {
  constructor() {
    super('Git analysis was cancelled.')
    this.name = 'GitCommandCancelledError'
  }
}

export async function collectGitHistory(
  options: AnalysisOptions,
  signal?: AbortSignal,
): Promise<AnalysisSnapshot> {
  const head = await runGitText(options.rootPath, ['rev-parse', '--verify', 'HEAD'], options.timeoutMs, signal)
  const parser = new GitLogStreamParser()
  const collected = await runGitStream(
    options.rootPath,
    buildLogArguments(options),
    parser,
    options.timeoutMs,
    signal,
  )
  const commits = selectAuthoredCommits(collected, options)
  const authors = collectAuthors(commits)
  const currentAuthorId = await resolveCurrentAuthorId(options.rootPath, authors, options.timeoutMs, signal)

  return {
    schemaVersion: 1,
    repositoryId: options.repositoryId,
    rootPath: options.rootPath,
    revision: options.revision,
    head,
    generatedAt: new Date().toISOString(),
    ...(currentAuthorId ? { currentAuthorId } : {}),
    authors,
    commits,
    options: {
      revision: options.revision,
      ...(options.from ? { from: options.from } : {}),
      ...(options.to ? { to: options.to } : {}),
      includeMerges: options.includeMerges,
      excludePatterns: options.excludePatterns,
    },
  }
}

export async function collectGitStateFingerprint(
  rootPath: string,
  revision: AnalysisOptions['revision'],
  signal?: AbortSignal,
): Promise<string> {
  const refs = revision === 'all'
    ? await runGitText(rootPath, ['for-each-ref', '--format=%(refname)%00%(objectname)'], 30_000, signal)
    : await runGitText(rootPath, ['rev-parse', '--verify', 'HEAD'], 30_000, signal)
  const mailmapFile = await runGitText(rootPath, ['config', '--path', '--get', 'mailmap.file'], 30_000, signal).catch(() => '')
  const mailmapBlob = await runGitText(rootPath, ['config', '--get', 'mailmap.blob'], 30_000, signal).catch(() => '')
  const defaultMailmap = await readFile(join(rootPath, '.mailmap')).catch(() => Buffer.alloc(0))
  const configuredMailmap = mailmapFile
    ? await readFile(isAbsolute(mailmapFile) ? mailmapFile : resolve(rootPath, mailmapFile)).catch(() => Buffer.alloc(0))
    : Buffer.alloc(0)
  return createHash('sha256')
    .update('devpulse-git-state-v1\0')
    .update(revision)
    .update('\0')
    .update(refs)
    .update('\0')
    .update(mailmapBlob)
    .update('\0')
    .update(defaultMailmap)
    .update('\0')
    .update(configuredMailmap)
    .digest('hex')
}

export function buildLogArguments(options: AnalysisOptions): readonly string[] {
  const args = [
    '-c',
    'core.quotepath=false',
    'log',
    options.revision === 'all' ? '--all' : 'HEAD',
    '--use-mailmap',
    '--no-show-signature',
    `--format=${logFormat}`,
    '--numstat',
    '-z',
  ]
  if (!options.includeMerges) args.push('--no-merges')
  // Git date limits use the committer date, while statistics use the author date.
  // `--since` is safe because a commit is normally committed at or after it was
  // authored; `--until` is omitted so rebased or cherry-picked commits authored in
  // range are not lost. The exact author-date range is applied after parsing.
  if (options.from) args.push(`--since=${options.from}`)
  return args
}

/**
 * Keeps commits authored inside the requested range and removes excluded paths
 * from their file changes. Commits are kept even when every changed path is
 * excluded, so commit counts are not affected by line-statistics exclusions.
 */
export function selectAuthoredCommits(
  commits: AnalysisSnapshot['commits'],
  options: Pick<AnalysisOptions, 'from' | 'to' | 'excludePatterns'>,
): AnalysisSnapshot['commits'] {
  const fromSeconds = options.from ? Date.parse(options.from) / 1000 : Number.NEGATIVE_INFINITY
  const toSeconds = options.to ? Date.parse(options.to) / 1000 : Number.POSITIVE_INFINITY
  if (Number.isNaN(fromSeconds) || Number.isNaN(toSeconds)) throw new Error('Analysis range must use ISO instants.')
  const isExcluded = createPathExcluder(options.excludePatterns)
  const selected: AnalysisSnapshot['commits'][number][] = []
  for (const commit of commits) {
    if (commit.authoredAtEpochSeconds < fromSeconds || commit.authoredAtEpochSeconds > toSeconds) continue
    const fileChanges = commit.fileChanges.filter((change) => !isExcluded(change.path))
    selected.push(fileChanges.length === commit.fileChanges.length ? commit : { ...commit, fileChanges })
  }
  return selected
}

function runGitStream(
  rootPath: string,
  args: readonly string[],
  parser: GitLogStreamParser,
  timeoutMs: number | undefined,
  signal?: AbortSignal,
): Promise<ReturnType<GitLogStreamParser['finish']>> {
  return new Promise((resolve, reject) => {
    const child = spawnGit(rootPath, args)
    let stderr = ''
    let parserError: Error | undefined
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      if (parserError) return
      try {
        parser.push(chunk)
      } catch (error) {
        parserError = error instanceof Error ? error : new Error(String(error))
        child.kill()
      }
    })
    child.stderr.on('data', (chunk: string) => {
      stderr = appendBounded(stderr, chunk)
    })
    attachLifecycle(
      child,
      timeoutMs,
      signal,
      () => parser.finish(),
      resolve,
      reject,
      () => stderr,
      () => parserError,
    )
  })
}

function runGitText(
  rootPath: string,
  args: readonly string[],
  timeoutMs = 30_000,
  signal?: AbortSignal,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawnGit(rootPath, args)
    let stdout = ''
    let stderr = ''
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      stdout = appendBounded(stdout, chunk)
    })
    child.stderr.on('data', (chunk: string) => {
      stderr = appendBounded(stderr, chunk)
    })
    attachLifecycle(child, timeoutMs, signal, () => stdout.trim(), resolve, reject, () => stderr)
  })
}

function attachLifecycle<T>(
  child: GitChildProcess,
  timeoutMs: number | undefined,
  signal: AbortSignal | undefined,
  value: () => T,
  resolve: (result: T) => void,
  reject: (error: Error) => void,
  stderr: () => string,
  failure?: () => Error | undefined,
): void {
  let cancelled = signal?.aborted ?? false
  let timedOut = false
  const abort = () => {
    cancelled = true
    child.kill()
  }
  if (cancelled) child.kill()
  else signal?.addEventListener('abort', abort, { once: true })
  // History streaming has no default limit; users cancel long analyses instead.
  const timer = timeoutMs && timeoutMs > 0
    ? setTimeout(() => {
      timedOut = true
      child.kill()
    }, timeoutMs)
    : undefined
  child.once('error', (error) => {
    cleanup()
    reject(new GitCommandError(error.message))
  })
  child.once('close', (code) => {
    cleanup()
    if (cancelled) {
      reject(new GitCommandCancelledError())
      return
    }
    if (timedOut) {
      reject(new GitCommandError(`Git command timed out after ${timeoutMs} ms.`))
      return
    }
    const failureError = failure?.()
    if (failureError) {
      reject(failureError)
      return
    }
    if (code !== 0) {
      reject(new GitCommandError(stderr().trim() || `Git exited with code ${code}.`, code ?? undefined))
      return
    }
    try {
      resolve(value())
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)))
    }
  })

  function cleanup(): void {
    clearTimeout(timer)
    signal?.removeEventListener('abort', abort)
  }
}

function spawnGit(rootPath: string, args: readonly string[]): GitChildProcess {
  // No `cwd`: Git gets the repository through -C, see findGitExecutable.
  return spawn(findGitExecutable(), ['-C', rootPath, ...args], {
    env: { ...process.env, LC_ALL: 'C.UTF-8' },
    shell: false,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  })
}

function collectAuthors(commits: AnalysisSnapshot['commits']): readonly GitAuthor[] {
  const authors = new Map<string, { name: string; email: string; aliases: Map<string, GitAuthorAlias> }>()
  for (const commit of commits) {
    let author = authors.get(commit.authorId)
    if (!author) {
      author = { name: commit.authorName, email: commit.authorEmail, aliases: new Map() }
      authors.set(commit.authorId, author)
    }
    const aliasKey = `${commit.rawAuthorName}\0${commit.rawAuthorEmail.toLocaleLowerCase('en-US')}`
    author.aliases.set(aliasKey, { name: commit.rawAuthorName, email: commit.rawAuthorEmail })
  }
  return [...authors.entries()]
    .map(([id, author]) => ({ id, name: author.name, email: author.email, aliases: [...author.aliases.values()] }))
    .sort((left, right) => left.name.localeCompare(right.name))
}

async function resolveCurrentAuthorId(
  rootPath: string,
  authors: readonly GitAuthor[],
  timeoutMs: number | undefined,
  signal: AbortSignal | undefined,
): Promise<string | undefined> {
  const [name, email] = await Promise.all([
    runGitText(rootPath, ['config', '--get', 'user.name'], timeoutMs, signal).catch(() => ''),
    runGitText(rootPath, ['config', '--get', 'user.email'], timeoutMs, signal).catch(() => ''),
  ])
  if (!name || !email) return undefined
  const identity = `${name} <${email}>`
  const canonical = await runGitText(rootPath, ['check-mailmap', identity], timeoutMs, signal).catch(() => identity)
  const canonicalEmail = /<([^<>]+)>\s*$/.exec(canonical)?.[1] ?? email
  const id = authorIdFromEmail(canonicalEmail)
  return authors.some((author) => author.id === id) ? id : undefined
}

function appendBounded(existing: string, chunk: string): string {
  const combined = existing + chunk
  return combined.length > 1024 * 1024 ? combined.slice(-1024 * 1024) : combined
}
