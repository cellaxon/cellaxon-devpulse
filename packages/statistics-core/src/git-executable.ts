import { accessSync, constants, statSync } from 'node:fs'
import path from 'node:path'

export class GitNotFoundError extends Error {
  constructor() {
    super('Git was not found. Install Git and make sure it is available on PATH.')
    this.name = 'GitNotFoundError'
  }
}

/**
 * Returns the full path of Git from the absolute folders on PATH.
 *
 * Starting a program by its bare name is unsafe here: Windows looks in the
 * current directory before PATH, so a `git.exe` committed to a repository could
 * run instead of the installed Git. Relative PATH entries have the same problem
 * and are skipped.
 */
export function findGitExecutable(searchPath: string | undefined = process.env.PATH): string {
  const windows = process.platform === 'win32'
  for (const entry of (searchPath ?? '').split(path.delimiter)) {
    const folder = windows ? entry.trim().replace(/^"(.*)"$/u, '$1') : entry
    if (!isFullyQualified(folder, windows)) continue
    const candidate = path.join(folder, windows ? 'git.exe' : 'git')
    if (isExecutableFile(candidate, windows)) return candidate
  }
  throw new GitNotFoundError()
}

/** `\tools` and `C:tools` depend on the current drive or directory, so they do not count on Windows. */
function isFullyQualified(folder: string, windows: boolean): boolean {
  return windows ? /^(?:[a-z]:[\\/]|[\\/]{2}[^\\/])/iu.test(folder) : path.isAbsolute(folder)
}

function isExecutableFile(candidate: string, windows: boolean): boolean {
  try {
    if (!statSync(candidate).isFile()) return false
    if (!windows) accessSync(candidate, constants.X_OK)
    return true
  } catch {
    return false
  }
}
