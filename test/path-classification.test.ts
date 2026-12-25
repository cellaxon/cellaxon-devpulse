import { describe, expect, it } from 'vitest'
import { directoryOf, languageOf, otherLanguageKey, rootDirectoryKey } from '../packages/statistics-core/src/path-classification'

describe('path classification', () => {
  it.each([
    ['src/app.ts', 'TypeScript'],
    ['src/App.TSX', 'TypeScript'],
    ['types/index.d.ts', 'TypeScript'],
    ['include/api.h', 'C/C++'],
    ['src/main.cpp', 'C/C++'],
    ['Dockerfile', 'Docker'],
    ['deploy/Dockerfile.dev', 'Docker'],
    ['Makefile', 'Makefile'],
    ['native/CMakeLists.txt', 'CMake'],
    ['docs/notes.txt', 'Text'],
    ['문서/안내서.md', 'Markdown'],
    ['.editorconfig', 'INI/Properties'],
    ['LICENSE', otherLanguageKey],
    ['assets/logo.png', otherLanguageKey],
    ['dir.ts/file', otherLanguageKey],
    ['trailing.', otherLanguageKey],
    ['src/constructor', otherLanguageKey],
    ['src/x.constructor', otherLanguageKey],
  ])('classifies %s by name or extension', (path, language) => {
    expect(languageOf(path)).toBe(language)
  })

  it.each([
    ['README.md', rootDirectoryKey, rootDirectoryKey],
    ['src/app.ts', 'src', 'src'],
    ['packages/core/index.ts', 'packages', 'packages/core'],
    ['packages/core/src/deep/index.ts', 'packages', 'packages/core'],
    ['문서/가이드/시작.md', '문서', '문서/가이드'],
  ])('finds the directories of %s', (path, first, second) => {
    expect(directoryOf(path, 1)).toBe(first)
    expect(directoryOf(path, 2)).toBe(second)
  })
})
