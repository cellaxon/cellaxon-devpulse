import { readFile } from 'node:fs/promises'
import { PDFDocument } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import {
  createCsvReport,
  createMarkdownReport,
  createPdfReport,
  validateChartSnapshots,
} from '../src/extension/report-export'
import { createReportI18n, reportTranslations } from '../src/extension/report-i18n'
import { selectReportFont } from '../src/extension/report-font'

const onePixelPng = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
const placeholders = (value: string) => [...value.matchAll(/\{([a-zA-Z]+)\}/g)].map((match) => match[1]!).sort()

describe('report export', () => {
  it('keeps every translated report locale aligned with the canonical Korean key set', () => {
    const canonicalKeys = Object.keys(reportTranslations.ko ?? {}).sort()
    for (const locale of ['ja', 'zh-cn', 'zh-tw', 'es'] as const) {
      const dictionary = reportTranslations[locale] ?? {}
      expect(Object.keys(dictionary).sort(), `${locale} report keys`).toEqual(canonicalKeys)
      for (const key of canonicalKeys) {
        expect(placeholders(dictionary[key]!), `${locale} placeholders for ${key}`).toEqual(placeholders(key))
      }
    }
  })

  it('creates Markdown and formula-safe UTF-8 CSV from the current dashboard DTO', async () => {
    const { createDemoState } = await import('../webview/src/demo-state.js')
    const state = { ...createDemoState(), repository: { ...createDemoState().repository, displayName: ' \t=danger' } }
    const markdown = createMarkdownReport(state)
    const csv = createCsvReport(state)
    expect(markdown).toContain('김예시')
    expect(markdown).toContain('생산성 점수가 아닙니다')
    expect(csv.startsWith('\uFEFF')).toBe(true)
    expect(csv).toContain('"\' \t=danger"')
    expect(csv).toContain('"detail_rows"')
    expect(csv).toContain('"commit_distribution_by_hour"')
    expect(csv).toContain('"commit_distribution_by_weekday"')
    expect(csv).toContain('"commit_distribution_by_weekday_hour"')
  })

  it('localizes CSV fallback labels and selects a CJK PDF font for mixed-script names', async () => {
    const { createDemoState } = await import('../webview/src/demo-state.js')
    const demo = createDemoState()
    const koreanState = {
      ...demo,
      result: {
        ...demo.result,
        rows: demo.result.rows.map((row, index) => index === 0 ? { ...row, authorId: null } : row),
      },
    }
    expect(createCsvReport(koreanState)).toContain('"전체"')

    const englishWithJapaneseContributor = {
      ...demo,
      locale: 'en' as const,
      authors: demo.authors.map((author, index) => index === 0 ? { ...author, name: '山田 太郎' } : author),
    }
    expect(selectReportFont(englishWithJapaneseContributor)).toBe('cjk')
    expect(selectReportFont({ ...demo, locale: 'es' as const })).toBe('primary')
  })

  it('uses logical participant group names in Markdown and CSV exports', async () => {
    const { createDemoState } = await import('../webview/src/demo-state.js')
    const demo = createDemoState()
    const groupId = 'group-platform'
    const state = {
      ...demo,
      result: {
        ...demo.result,
        query: {
          ...demo.result.query,
          mode: 'individual' as const,
          authorIds: [groupId],
          series: [{ id: groupId, name: '플랫폼 팀', authorIds: [demo.authors[0]!.id, demo.authors[1]!.id] }],
        },
        rows: demo.result.rows.map((row) => ({ ...row, authorId: row.authorId ? groupId : row.authorId })),
        authorSummaries: demo.result.authorSummaries.slice(0, 1).map((summary) => ({
          ...summary,
          authorId: groupId,
          authorName: '플랫폼 팀',
        })),
      },
    }

    expect(createMarkdownReport(state)).toContain('플랫폼 팀')
    expect(createCsvReport(state)).toContain('플랫폼 팀')
    expect(createMarkdownReport(state)).not.toContain('알 수 없음')
  })

  it('rejects spoofed chart data before PDF generation', () => {
    expect(() => validateChartSnapshots([{
      id: 'commits', title: '커밋', mimeType: 'image/png', dataBase64: Buffer.from('not png').toString('base64'), width: 800, height: 360,
    }])).toThrow(/PNG signature/)
    const chart = { id: 'commits', title: '커밋', mimeType: 'image/png' as const, dataBase64: onePixelPng, width: 800, height: 360 }
    expect(() => validateChartSnapshots([chart, chart])).toThrow(/unique/)
  })

  it('embeds Korean summary charts and a value-and-totals weekday-hour heatmap in exactly two PDF pages', async () => {
    const { createDemoState } = await import('../webview/src/demo-state.js')
    const font = await readFile('node_modules/pretendard-gov/dist/public/static/alternative/PretendardGOV-Regular.ttf')
    const bytes = await createPdfReport(createDemoState(), [
      { id: 'commits', title: '일별 커밋 수 추이', mimeType: 'image/png', dataBase64: onePixelPng, width: 800, height: 360 },
      { id: 'churn', title: '일별 추가/삭제 라인 수', mimeType: 'image/png', dataBase64: onePixelPng, width: 800, height: 360 },
      { id: 'commit-hour-distribution', title: '시간대별 커밋 분포', mimeType: 'image/png', dataBase64: onePixelPng, width: 800, height: 360 },
      { id: 'commit-weekday-distribution', title: '요일별 커밋 분포', mimeType: 'image/png', dataBase64: onePixelPng, width: 800, height: 360 },
    ], font)
    expect(Buffer.from(bytes).subarray(0, 4).toString('ascii')).toBe('%PDF')
    expect(bytes.byteLength).toBeGreaterThan(2_500_000)
    expect(bytes.byteLength).toBeLessThan(6_000_000)
    const document = await PDFDocument.load(bytes)
    expect(document.getPageCount()).toBe(2)
  })

  it('localizes Markdown, CSV display values, and PDF metadata to English', async () => {
    const { createDemoState } = await import('../webview/src/demo-state.js')
    const state = { ...createDemoState(), locale: 'en' as const }
    const markdown = createMarkdownReport(state)
    const csv = createCsvReport(state)
    expect(markdown).toContain('## Summary')
    expect(markdown).toContain('Git activity is not a measure of working time, quality, or productivity.')
    expect(csv).toContain('"Monday"')

    const font = await readFile('node_modules/pretendard-gov/dist/public/static/alternative/PretendardGOV-Regular.ttf')
    const bytes = await createPdfReport(state, [], font)
    expect(bytes.byteLength).toBeGreaterThan(2_500_000)
    expect(bytes.byteLength).toBeLessThan(6_000_000)
    const document = await PDFDocument.load(bytes)
    expect(document.getPageCount()).toBe(2)
    expect(document.getAuthor()).toBe('CELLAXON DevPulse')
    expect(document.getCreator()).toBe('CELLAXON DevPulse')
    expect(document.getSubject()).toBe('Git activity statistics summary')
  })

  it.each([
    ['ja', '## 概要', '"月"', 'Git アクティビティ統計の概要'],
    ['zh-cn', '## 摘要', '"周一"', 'Git 活动统计摘要'],
    ['zh-tw', '## 摘要', '"週一"', 'Git 活動統計摘要'],
    ['es', '## Resumen', '"Lunes"', 'Resumen de estadísticas de actividad de Git'],
  ] as const)('localizes report output to %s', async (locale, heading, monday, subject) => {
    const { createDemoState } = await import('../webview/src/demo-state.js')
    const state = { ...createDemoState(), locale }
    expect(createMarkdownReport(state)).toContain(heading)
    expect(createCsvReport(state)).toContain(monday)
    expect(createReportI18n(locale).t('Git activity statistics summary')).toBe(subject)
  })

  it('exports the breakdown with the same totals as the summary', async () => {
    const { createDemoState } = await import('../webview/src/demo-state.js')
    const state = { ...createDemoState(), locale: 'en' as const }
    const markdown = createMarkdownReport(state)
    const table = markdown.slice(markdown.indexOf('### Language'), markdown.indexOf('### Directory (top level)'))
    const rows = table.split('\n').filter((line) => line.startsWith('| ')).slice(2).map((line) => line.split(' | ').map((cell) => cell.replace(/[| ]/g, '')))
    expect(rows).toHaveLength(11)
    expect(rows.at(-1)?.slice(0, 2)).toEqual(['3more', '–'])
    const sum = (index: number) => rows.reduce((total, row) => total + Number(row[index]), 0)
    expect([2, 3, 4, 5].map(sum)).toEqual([
      state.result.summary.fileChanges,
      state.result.summary.uniqueFiles,
      state.result.summary.additions,
      state.result.summary.deletions,
    ])

    const csv = createCsvReport(state).split('\r\n').map((line) => line.split(',').map((cell) => cell.replaceAll('"', '')))
    const start = csv.findIndex((row) => row[0] === 'breakdown_by_language') + 2
    const languages = csv.slice(start, csv.findIndex((row) => row[0] === 'breakdown_by_directory') - 1)
    const lines = (rowsToAdd: string[][]) => rowsToAdd.reduce((total, row) => total + Number(row[5]) + Number(row[6]), 0)
    const expected = state.result.summary.additions + state.result.summary.deletions
    expect(lines(languages.filter((row) => row[1] === 'Total'))).toBe(expected)
    expect(lines(languages.filter((row) => row[1] !== 'Total'))).toBe(expected)
    expect(csv.filter((row) => row[0] === '2' && row[2] === 'Total')).toHaveLength(state.result.breakdown.directory2.length)
  })

  it('keeps unusual directory names inert in Markdown and CSV', async () => {
    const { createDemoState } = await import('../webview/src/demo-state.js')
    const demo = createDemoState()
    const names = ['=cmd', '+plus', '-minus', '@at', 'a|b', '__tests__', '']
    const item = demo.result.breakdown.directory1[0]!
    const state = {
      ...demo,
      locale: 'en' as const,
      result: {
        ...demo.result,
        breakdown: { ...demo.result.breakdown, directory1: names.map((key) => ({ ...item, key })), directory2: [] },
      },
    }
    const markdown = createMarkdownReport(state)
    expect(markdown).toContain('| `a\\|b` |')
    expect(markdown).toContain('| `__tests__` |')
    expect(markdown).toContain('| (repository root) |')
    expect(markdown).toContain('No file changes in this period.')
    const csv = createCsvReport(state)
    for (const name of ['=cmd', '+plus', '-minus', '@at']) expect(csv).toContain(`"1","'${name}","Total"`)
    expect(csv).toContain('"1","a|b","Total"')
  })

  it('records line-statistics exclusions in Markdown, CSV, and PDF exports', async () => {
    const { createDemoState } = await import('../webview/src/demo-state.js')
    const base = createDemoState()
    const state = {
      ...base,
      locale: 'ko' as const,
      settings: { ...base.settings, excludePatterns: ['**/dist/**', '**/yarn.lock'] },
    }
    expect(createMarkdownReport(state)).toContain('- 줄·파일 통계 제외: `**/dist/**`, `**/yarn.lock`')
    expect(createCsvReport(state)).toMatch(/exclude_patterns"?,"?\*\*\/dist\/\*\*;\*\*\/yarn\.lock/u)
    const font = await readFile('node_modules/pretendard-gov/dist/public/static/alternative/PretendardGOV-Regular.ttf')
    const document = await PDFDocument.load(await createPdfReport(state, [], font))
    expect(document.getPageCount()).toBe(2)

    const unfiltered = { ...base, locale: 'ko' as const }
    expect(createMarkdownReport(unfiltered)).not.toContain('줄·파일 통계 제외')
  })

  it('fully embeds the CJK font so Japanese PDF glyphs remain viewer-compatible', async () => {
    const { createDemoState } = await import('../webview/src/demo-state.js')
    const state = { ...createDemoState(), locale: 'ja' as const }
    const font = await readFile('node_modules/noto-fontface-cjk-jp/fonts/Noto/NotoSansCJKjp-Regular.otf')
    const bytes = await createPdfReport(state, [], font)
    expect(bytes.byteLength).toBeGreaterThan(10_000_000)
    expect(bytes.byteLength).toBeLessThan(18_000_000)
    const document = await PDFDocument.load(bytes)
    expect(document.getPageCount()).toBe(2)
    expect(document.getSubject()).toBe('Git アクティビティ統計の概要')
  }, 60_000)
})
