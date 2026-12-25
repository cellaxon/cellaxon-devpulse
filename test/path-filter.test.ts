import { describe, expect, it } from 'vitest'
import { createPathExcluder, normalizeExcludePatterns } from '../packages/statistics-core/src/path-filter'

describe('path exclusion globs', () => {
  it('matches nested directories and file names with double-star prefixes', () => {
    const excluded = createPathExcluder(['**/dist/**', '**/package-lock.json'])
    expect(excluded('dist/index.js')).toBe(true)
    expect(excluded('packages/app/dist/nested/index.js')).toBe(true)
    expect(excluded('package-lock.json')).toBe(true)
    expect(excluded('packages/app/package-lock.json')).toBe(true)
    expect(excluded('src/distance.ts')).toBe(false)
    expect(excluded('packages/dist.ts')).toBe(false)
  })

  it('keeps single-star and question-mark matching inside one path segment', () => {
    const excluded = createPathExcluder(['src/*.gen.ts', 'docs/v?.md'])
    expect(excluded('src/api.gen.ts')).toBe(true)
    expect(excluded('src/nested/api.gen.ts')).toBe(false)
    expect(excluded('docs/v1.md')).toBe(true)
    expect(excluded('docs/v10.md')).toBe(false)
  })

  it('escapes regular-expression characters and normalizes separators', () => {
    const excluded = createPathExcluder(['./vendor/(legacy)+/**'])
    expect(excluded('vendor/(legacy)+/lib.js')).toBe(true)
    expect(excluded('vendor\\(legacy)+\\lib.js')).toBe(true)
    expect(excluded('vendor/legacy/lib.js')).toBe(false)
  })

  it('drops invalid, empty, duplicate, and oversized patterns', () => {
    expect(normalizeExcludePatterns(['**/dist/**', '', '  ', 42, '**/dist/**', 'x'.repeat(201)])).toEqual(['**/dist/**'])
    expect(normalizeExcludePatterns(Array.from({ length: 60 }, (_, index) => `p${index}`))).toHaveLength(50)
    expect(createPathExcluder([])('anything')).toBe(false)
  })
})
