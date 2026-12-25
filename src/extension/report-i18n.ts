import { appLocaleTag } from '@cellaxon/devpulse-dashboard-contract'
import type { AppLocale, DashboardState } from '@cellaxon/devpulse-dashboard-contract'
import { additionalReportTranslations } from './report-translations'

const korean: Readonly<Record<string, string>> = {
  'Generated': '생성 시각',
  'Analysis range': '분석 범위',
  'Time zone': '시간대',
  'Branch': '브랜치',
  'Mode/unit': '모드/단위',
  'Merge': 'merge',
  'Line and file statistics exclude': '줄·파일 통계 제외',
  'Included': '포함',
  'Excluded': '제외',
  'Data source': '데이터 출처',
  'Local cache': '로컬 캐시',
  'Git reanalysis': 'Git 재분석',
  'Git activity is not a measure of working time, quality, or productivity.': 'Git 활동 기록이며 근무 시간·품질·생산성 점수가 아닙니다.',
  'Summary': '요약',
  'Changes by language and directory': '언어·디렉터리별 변경',
  'Language': '언어',
  'Commits counts every commit that touched the item. One commit can touch several items, so these counts do not add up to the total.': '커밋은 해당 항목을 한 번이라도 변경한 커밋 수입니다. 한 커밋이 여러 항목을 바꿀 수 있어 더해도 전체 커밋 수와 같지 않습니다.',
  'Other languages': '기타 언어',
  '(repository root)': '(저장소 루트)',
  '{count} more': '그 외 {count}개',
  'Directory (top level)': '디렉터리(1단계)',
  'Directory (two levels)': '디렉터리(2단계)',
  'Item': '항목',
  'No file changes in this period.': '이 기간에 파일 변경이 없습니다.',
  'Detailed statistics': '상세 통계',
  'Period': '기간',
  'Conditions': '조건',
  'Target': '대상',
  'Contributor': '참여자',
  'Commits': '커밋',
  'Activity days': '활동일',
  'File changes': '파일 변경',
  'Unique files': '고유 파일',
  'Additions': '추가',
  'Deletions': '삭제',
  'Added lines': '추가 라인',
  'Deleted lines': '삭제 라인',
  'Unknown': '알 수 없음',
  'Overall': '전체',
  'Individual': '개인',
  'Compare': '비교',
  'Hourly': '시간별',
  'Daily': '일별',
  'Weekly': '주별',
  'Monthly': '월별',
  'Yearly': '연간',
  'Git activity statistics summary': 'Git 활동 통계 요약',
  'See CSV export for detailed data': '상세 데이터는 CSV 내보내기에서 확인',
  '{grain} commit trend': '{grain} 커밋 수 추이',
  '{grain} additions/deletions': '{grain} 추가/삭제 라인 수',
  'Hourly commit distribution': '시간대별 커밋 분포',
  'Weekday commit distribution': '요일별 커밋 분포',
  'Weekday × hour commit pattern': '요일 × 시간 커밋 패턴',
  'Hour': '시간',
  'Total': '합계',
  '1-hour buckets': '1시간 버킷',
  'Peak {bucket} · {commits} commits': '최다 {bucket} {commits}개',
  'Selected item comparison': '선택 항목 비교',
  '{count} more items · See CSV for all': '외 {count}개 항목 · CSV에서 전체 확인',
  'Chart image is unavailable.': '차트 이미지를 사용할 수 없습니다.',
  'Note': '참고',
  'SQLite cache': 'SQLite 캐시',
  'Monday': '월',
  'Tuesday': '화',
  'Wednesday': '수',
  'Thursday': '목',
  'Friday': '금',
  'Saturday': '토',
  'Sunday': '일',
  '{hour}:00': '{hour}시',
}

export const reportTranslations: Readonly<Partial<Record<AppLocale, Readonly<Record<string, string>>>>> = {
  ko: korean,
  ...additionalReportTranslations,
}

export interface ReportI18n {
  readonly locale: AppLocale
  readonly languageTag: ReturnType<typeof appLocaleTag>
  t(message: string, variables?: Readonly<Record<string, string | number>>): string
  number(value: number): string
  mode(mode: DashboardState['result']['query']['mode']): string
  grain(grain: DashboardState['result']['query']['grain']): string
  weekday(value: string | number): string
}

export function createReportI18n(locale: AppLocale = 'en'): ReportI18n {
  const languageTag = appLocaleTag(locale)
  const numberFormatter = new Intl.NumberFormat(languageTag)
  const t = (message: string, variables?: Readonly<Record<string, string | number>>) => {
    const template = reportTranslations[locale]?.[message] ?? message
    if (!variables) return template
    return template.replace(/\{([a-zA-Z]+)\}/g, (match, key: string) => variables[key] === undefined ? match : String(variables[key]))
  }
  return {
    locale,
    languageTag,
    t,
    number: (value) => numberFormatter.format(value),
    mode: (mode) => t({ overall: 'Overall', individual: 'Individual', compare: 'Compare' }[mode]),
    grain: (grain) => t({ hour: 'Hourly', day: 'Daily', week: 'Weekly', month: 'Monthly', year: 'Yearly' }[grain]),
    weekday: (value) => t(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][Number(value) - 1] ?? String(value)),
  }
}

export function reportI18n(state: Pick<DashboardState, 'locale'>): ReportI18n {
  return createReportI18n(state.locale ?? 'en')
}
