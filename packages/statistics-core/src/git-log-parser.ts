import { authorIdFromEmail } from './author'
import type { GitCommitEvent, GitFileChange } from './types'

const recordSeparator = '\u001e'
const nul = '\0'
const headerFieldCount = 8

export class GitLogStreamParser {
  #buffer = ''
  #started = false
  readonly #commits: GitCommitEvent[] = []

  push(chunk: string): void {
    this.#buffer += chunk
    if (!this.#started) {
      const firstRecord = this.#buffer.indexOf(recordSeparator)
      if (firstRecord < 0) {
        this.#buffer = this.#buffer.slice(-1)
        return
      }
      this.#buffer = this.#buffer.slice(firstRecord)
      this.#started = true
    }

    let nextRecord = this.#buffer.indexOf(recordSeparator, 1)
    while (nextRecord >= 0) {
      this.#commits.push(parseRecord(this.#buffer.slice(1, nextRecord)))
      this.#buffer = this.#buffer.slice(nextRecord)
      nextRecord = this.#buffer.indexOf(recordSeparator, 1)
    }
  }

  finish(): readonly GitCommitEvent[] {
    if (this.#started && this.#buffer.length > 1) {
      this.#commits.push(parseRecord(this.#buffer.slice(1)))
    }
    this.#buffer = ''
    return this.#commits
  }
}

export function parseGitLog(output: string): readonly GitCommitEvent[] {
  const parser = new GitLogStreamParser()
  parser.push(output)
  return parser.finish()
}

function parseRecord(record: string): GitCommitEvent {
  const fields: string[] = []
  let cursor = 0
  for (let index = 0; index < headerFieldCount; index += 1) {
    const end = record.indexOf(nul, cursor)
    if (end < 0) {
      throw new Error(`Malformed Git log record: expected ${headerFieldCount} NUL-terminated fields.`)
    }
    fields.push(record.slice(cursor, end))
    cursor = end + 1
  }

  const [hash, parents, authorName, authorEmail, rawAuthorName, rawAuthorEmail, epoch, authoredAt] = fields
  if (!hash || !authorName || !authorEmail || !rawAuthorName || !rawAuthorEmail || !epoch || !authoredAt) {
    throw new Error('Malformed Git log record: a required commit field is empty.')
  }
  const authoredAtEpochSeconds = Number.parseInt(epoch, 10)
  if (!Number.isSafeInteger(authoredAtEpochSeconds)) {
    throw new Error(`Malformed Git log record: invalid author timestamp ${epoch}.`)
  }

  return {
    hash,
    parentHashes: parents ? parents.split(' ').filter(Boolean) : [],
    authorId: authorIdFromEmail(authorEmail),
    authorName,
    authorEmail,
    rawAuthorName,
    rawAuthorEmail,
    authoredAtEpochSeconds,
    authoredAt,
    fileChanges: parseNumstat(record.slice(cursor)),
  }
}

function parseNumstat(input: string): readonly GitFileChange[] {
  const tokens = input.split(nul)
  const changes: GitFileChange[] = []
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]?.replace(/^\r?\n/, '')
    if (!token) continue
    const firstTab = token.indexOf('\t')
    const secondTab = firstTab < 0 ? -1 : token.indexOf('\t', firstTab + 1)
    if (firstTab < 0 || secondTab < 0) {
      throw new Error('Malformed --numstat record: additions, deletions, and path are required.')
    }

    const additionsText = token.slice(0, firstTab)
    const deletionsText = token.slice(firstTab + 1, secondTab)
    let filePath = token.slice(secondTab + 1)
    let previousPath: string | undefined
    if (!filePath) {
      previousPath = tokens[index + 1]
      filePath = tokens[index + 2] ?? ''
      index += 2
      if (!previousPath || !filePath) {
        throw new Error('Malformed --numstat rename record: old and new paths are required.')
      }
    }

    const binary = additionsText === '-' || deletionsText === '-'
    changes.push({
      path: filePath,
      ...(previousPath ? { previousPath } : {}),
      additions: binary ? null : parseCount(additionsText),
      deletions: binary ? null : parseCount(deletionsText),
      binary,
      renamed: previousPath !== undefined,
    })
  }
  return changes
}

function parseCount(value: string): number {
  const count = Number.parseInt(value, 10)
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new Error(`Malformed --numstat count: ${value}.`)
  }
  return count
}
