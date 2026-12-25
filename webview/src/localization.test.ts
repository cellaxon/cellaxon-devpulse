import { describe, expect, it } from 'vitest'
import type { AppLocale } from '@cellaxon/devpulse-dashboard-contract'
import { createI18n, webviewTranslations } from './localization'

const translatedLocales = ['ko', 'ja', 'zh-cn', 'zh-tw', 'es'] as const satisfies readonly AppLocale[]
const placeholders = (value: string) => [...value.matchAll(/\{([a-zA-Z]+)\}/g)].map((match) => match[1]!).sort()

describe('dashboard localization', () => {
  it('keeps every translated locale aligned with the canonical Korean key set', () => {
    const canonicalKeys = Object.keys(webviewTranslations.ko ?? {}).sort()
    expect(canonicalKeys.length).toBeGreaterThan(100)
    for (const locale of translatedLocales) {
      const dictionary = webviewTranslations[locale] ?? {}
      expect(Object.keys(dictionary).sort(), `${locale} translation keys`).toEqual(canonicalKeys)
      for (const key of canonicalKeys) {
        expect(placeholders(dictionary[key]!), `${locale} placeholders for ${key}`).toEqual(placeholders(key))
      }
    }
  })

  it.each([
    ['ja', '更新', '月', 'ja-JP'],
    ['zh-cn', '刷新', '周一', 'zh-CN'],
    ['zh-tw', '重新整理', '週一', 'zh-TW'],
    ['es', 'Actualizar', 'Lun', 'es-ES'],
  ] as const)('translates representative %s dashboard content', (locale, refresh, monday, languageTag) => {
    const i18n = createI18n(locale)
    expect(i18n.t('Refresh')).toBe(refresh)
    expect(i18n.weekday(1)).toBe(monday)
    expect(i18n.t('Compare · {count} items', { count: 3 })).toContain('3')
    expect(i18n.languageTag).toBe(languageTag)
  })
})
