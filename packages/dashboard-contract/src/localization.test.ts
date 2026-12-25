import { describe, expect, it } from 'vitest'
import { appLocaleTag, resolveAppLocale } from './index'

describe('application locale', () => {
  it.each([
    ['en', 'en'],
    ['ko-KR', 'ko'],
    ['ja_JP', 'ja'],
    ['zh-CN', 'zh-cn'],
    ['zh-Hans-SG', 'zh-cn'],
    ['zh-TW', 'zh-tw'],
    ['zh-Hant-HK', 'zh-tw'],
    ['es-MX', 'es'],
    ['fr-FR', 'en'],
    [undefined, 'en'],
  ] as const)('resolves %s to %s', (language, expected) => {
    expect(resolveAppLocale(language)).toBe(expected)
  })

  it('uses stable regional tags for formatting', () => {
    expect(['en', 'ko', 'ja', 'zh-cn', 'zh-tw', 'es'].map((locale) =>
      appLocaleTag(locale as Parameters<typeof appLocaleTag>[0]))).toEqual([
      'en-US', 'ko-KR', 'ja-JP', 'zh-CN', 'zh-TW', 'es-ES',
    ])
  })
})
