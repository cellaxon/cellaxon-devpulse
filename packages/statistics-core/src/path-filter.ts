/**
 * Matches repository-relative paths against simple glob patterns.
 *
 * Supported syntax: `**` (any number of directories), `*` (any characters except `/`)
 * and `?` (one character except `/`). Patterns are matched against the whole
 * repository-relative path, so `**\/dist/**` matches `dist/a.js` and `packages/x/dist/a.js`.
 */
export const maxExcludePatterns = 50
export const maxExcludePatternLength = 200

export function normalizeExcludePatterns(patterns: readonly unknown[]): readonly string[] {
  const normalized: string[] = []
  for (const pattern of patterns) {
    if (typeof pattern !== 'string') continue
    const trimmed = pattern.trim().replaceAll('\\', '/').replace(/^\.?\//u, '')
    if (!trimmed || trimmed.length > maxExcludePatternLength || normalized.includes(trimmed)) continue
    normalized.push(trimmed)
    if (normalized.length >= maxExcludePatterns) break
  }
  return normalized
}

export function createPathExcluder(patterns: readonly string[]): (path: string) => boolean {
  const expressions = normalizeExcludePatterns(patterns).map(globToRegExp)
  if (expressions.length === 0) return () => false
  return (path) => {
    const normalized = path.replaceAll('\\', '/')
    return expressions.some((expression) => expression.test(normalized))
  }
}

function globToRegExp(pattern: string): RegExp {
  let source = ''
  for (let index = 0; index < pattern.length; index += 1) {
    const character = pattern[index]!
    if (character === '*') {
      if (pattern[index + 1] === '*') {
        const atSegmentStart = index === 0 || pattern[index - 1] === '/'
        const followedBySlash = pattern[index + 2] === '/'
        if (atSegmentStart && followedBySlash) {
          source += '(?:.*/)?'
          index += 2
        } else {
          source += '.*'
          index += 1
        }
      } else {
        source += '[^/]*'
      }
    } else if (character === '?') {
      source += '[^/]'
    } else {
      source += character.replace(/[.+^${}()|[\]\\]/gu, '\\$&')
    }
  }
  return new RegExp(`^${source}$`, 'u')
}
