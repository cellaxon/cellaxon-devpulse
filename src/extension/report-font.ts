import type { DashboardState } from '@cellaxon/devpulse-dashboard-contract'

export type ReportFontKind = 'primary' | 'cjk'

const cjkScript = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u

export function selectReportFont(state: DashboardState): ReportFontKind {
  if (state.locale === 'ja' || state.locale === 'zh-cn' || state.locale === 'zh-tw') return 'cjk'

  const visibleText = [
    state.repository.displayName,
    state.repository.branch,
    ...state.authors.flatMap((author) => [author.name, ...author.aliases]),
    ...(state.result.query.series ?? []).map((series) => series.name),
    ...state.result.authorSummaries.map((summary) => summary.authorName),
  ]
  return visibleText.some((value) => cjkScript.test(value)) ? 'cjk' : 'primary'
}
