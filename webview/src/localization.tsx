/* oxlint-disable react/only-export-components -- localization values and the provider share one stable context */
import { appLocaleTag, resolveAppLocale } from '@cellaxon/devpulse-dashboard-contract'
import type { AppLocale } from '@cellaxon/devpulse-dashboard-contract'
import { createContext, useContext, useMemo } from 'react'
import type { ReactNode } from 'react'
import type { StatisticsMode, TimeGrain } from '@cellaxon/devpulse-statistics-core/types'
import { additionalTranslations } from './localization-additional'

const korean: Readonly<Record<string, string>> = {
  'Configuration saved': '구성 저장됨',
  'Saving...': '저장 중...',
  '{name} saved': '{name} 저장 완료',
  'Report': '리포트',
  'Report export failed.': '리포트 내보내기에 실패했습니다.',
  'Analyzing Git activity in this repository.': '저장소의 Git 활동을 분석하고 있습니다.',
  'Overall': '전체',
  'Individual · {name}': '개인 · {name}',
  'Compare · {count} items': '비교 · {count}개 항목',
  'Refresh': '새로고침',
  'Export format': '내보내기 형식',
  'PDF report (2 pages)': 'PDF 리포트 (2페이지)',
  'CSV detailed data': 'CSV 상세 데이터',
  'Exporting...': '내보내는 중...',
  'Export': '내보내기',
  'Statistics filters': '통계 필터',
  'Unit': '단위',
  'Hour': '시간',
  'Day': '일',
  'Week': '주',
  'Month': '월',
  'Year': '연간',
  'Scope': '범위',
  'Current branch': '현재 브랜치',
  'All refs': '모든 ref',
  'Merge': '병합',
  'Exclude merges': 'merge 제외',
  'Include merges': 'merge 포함',
  'SQLite cache': 'SQLite 캐시',
  'Preparing the latest statistics...': '최신 통계를 준비하고 있습니다...',
  'Loading charts...': '차트를 불러오는 중...',
  'Reference time: {time} ({zone})': '기준 시간: {time} ({zone})',
  'Git activity is not a productivity score.': 'Git 활동 기록이며 생산성 점수가 아닙니다.',
  'Resize contributor area': '참여자 영역 너비 조절',
  '{width} pixels': '{width}픽셀',
  'Drag to resize · Double-click to restore default width': '드래그하여 폭 조절 · 두 번 클릭하여 기본 폭 복원',
  'Use Left and Right Arrow to resize by 16 pixels, Home and End for minimum and maximum width, and double-click to restore the default width.': '좌우 화살표로 16픽셀씩 조절하고, Home과 End로 최소·최대 폭을 선택합니다. 두 번 클릭하면 기본 폭으로 돌아갑니다.',
  'Period': '기간',
  'Period · maximum {days} days': '기간 · 최대 {days}일',
  'Quick period selection': '빠른 기간 선택',
  'Rolling period': '이동 기간',
  'Calendar period': '달력 기간',
  'Last 7 days': '최근 7일',
  'Last 14 days': '최근 14일',
  'Last 30 days': '최근 30일',
  'Last 90 days': '최근 90일',
  'Last 365 days': '최근 365일',
  'This week': '이번 주',
  'Last week': '지난주',
  'This month': '이번 달',
  'Last month': '지난달',
  'This year': '올해',
  'Last year': '지난해',
  'All history': '전체',
  'Custom range': '맞춤 기간',
  'Start date': '시작일',
  'End date': '종료일',
  'Apply period': '기간 적용',
  'Discard changes': '변경 취소',
  'Custom period applied': '맞춤 기간 적용됨',
  'Applied period: {from} – {to} · {zone}': '적용 기간: {from} – {to} · {zone}',
  'Period changes not applied': '기간 변경 사항이 적용되지 않음',
  'Apply or discard period changes before exporting': '내보내기 전에 기간 변경을 적용하거나 취소하세요',
  'through today': '오늘까지',
  'Enter both start and end dates.': '시작일과 종료일을 입력해 주세요.',
  'The start date cannot be later than the end date.': '시작일은 종료일보다 늦을 수 없습니다.',
  'The end date cannot be later than today.': '종료일은 오늘보다 늦을 수 없습니다.',
  'Enter valid dates.': '올바른 날짜를 입력해 주세요.',
  'The {grain} unit supports a maximum period of {days} days.': '{grain} 단위는 최대 {days}일까지 설정할 수 있습니다.',
  'Contributors': '참여자',
  'Contributors · {selected} selected': '참여자 · {selected}개 선택',
  'Me included': '나 포함',
  'Me excluded': '나 제외',
  'Show overall': '전체 보기',
  'New group name': '새 그룹 이름',
  'Parent group': '상위 그룹',
  'Top level': '최상위',
  'Add': '추가',
  'Search contributors or groups': '참여자 또는 그룹 검색',
  'Search contributors or groups...': '참여자·그룹 검색...',
  'Contributors and groups to compare': '비교할 참여자와 그룹',
  'Ungrouped': '그룹 없음',
  'No search results.': '검색 결과가 없습니다.',
  'Drop here to move to top level or ungrouped': '여기에 놓으면 최상위/그룹 없음으로 이동',
  'Selecting a group combines the activity of its contributors.': '그룹을 선택하면 하위 참여자의 활동을 합산합니다.',
  'Include me when comparing multiple items': '여러 항목 비교 시 나 포함',
  'No contributor matches your Git identity.': 'Git 사용자 정보와 일치하는 참여자를 찾지 못했습니다.',
  'New group': '새 그룹',
  'Select {name}': '{name} 선택',
  'Aliases: {aliases}': '별칭: {aliases}',
  'You': '나',
  'Your Git identity': '내 Git 사용자 정보',
  'Includes you': '내가 속한 그룹',
  'Move {name}': '{name} 이동',
  'Expand {name}': '{name} 펼치기',
  'Collapse {name}': '{name} 접기',
  'Select {name} group': '{name} 그룹 선택',
  'Group name': '그룹 이름',
  'Press Enter to save or Escape to cancel': 'Enter로 저장, Esc로 취소',
  '1 contributor': '1명',
  '{count} contributors': '{count}명',
  'Rename {name}': '{name} 이름 바꾸기',
  'Rename': '이름 바꾸기',
  'Ungroup {name}': '{name} 그룹 해제',
  'Remove only the group and keep its contributors': '그룹만 해제하고 구성원은 유지',
  'Move {name} group': '{name} 그룹 이동',
  'Contributors in {name}': '{name} 구성원',
  'Move': '이동',
  'Statistics summary': '통계 요약',
  'Commits': '커밋',
  'Activity days': '활동일',
  'File changes': '파일 변경',
  'Unique files': '고유 파일',
  'Additions': '추가',
  'Deletions': '삭제',
  'Unknown': '알 수 없음',
  'Changes by language and directory': '언어·디렉터리별 변경',
  'Changed lines · whole period': '변경한 줄 수 · 기간 전체',
  'Breakdown display controls': '분포 표시 설정',
  'Group changes by': '분류 기준',
  'Language': '언어',
  'Directory': '디렉터리',
  'Directory depth': '디렉터리 깊이',
  'One level': '1단계',
  'Two levels': '2단계',
  'View all items as table ({count})': '전체 항목을 표로 보기({count}개)',
  'No file changes in the applied period': '적용한 기간에 파일 변경이 없습니다',
  '{lines} lines': '{lines}줄',
  'Breakdown table scroll area': '분포 표 스크롤 영역',
  'Commits counts every commit that touched the item. One commit can touch several items, so these counts do not add up to the total.': '커밋은 해당 항목을 한 번이라도 변경한 커밋 수입니다. 한 커밋이 여러 항목을 바꿀 수 있어 더해도 전체 커밋 수와 같지 않습니다.',
  'Other languages': '기타 언어',
  '(repository root)': '(저장소 루트)',
  '{count} more': '그 외 {count}개',
  'Detailed statistics': '상세 통계',
  'Table pages': '테이블 페이지',
  '{rows} rows · {page}/{pages}': '{rows}개 행 · {page}/{pages}',
  'Previous page': '이전 페이지',
  'Next page': '다음 페이지',
  'Statistics table scroll area': '통계 테이블 스크롤 영역',
  'Contributor': '참여자',
  'Commit trends by contributor': '참여자별 커밋 추이',
  '6 or more items · individual axes': '6명 이상 · 개별 축',
  'Selected items total': '선택 항목 합계',
  'Commit total trend for {count} selected items': '선택한 {count}개 항목의 커밋 합계 추이',
  '{grain} selected-item commit total trend': '{grain} 선택 항목 커밋 합계 추이',
  '{name} {grain} commit trend': '{name}의 {grain} 커밋 추이',
  '{name} · {grain} commit trend': '{name} · {grain} 커밋 수 추이',
  'Statistics charts': '통계 차트',
  '{grain} commit trend': '{grain} 커밋 수 추이',
  'Weekday × hour commit pattern': '요일×시간대 커밋 패턴',
  'Applied {period} · {zone} · {name} · {hours}-hour buckets': '적용 {period} · {zone} · {name} · {hours}시간 단위',
  '{commits} commits total': '총 {commits}개 커밋',
  'Heatmap display controls': '히트맵 표시 설정',
  'Hour resolution': '시간 해상도',
  '1 hour': '1시간',
  '3 hours': '3시간',
  'Show values and totals': '값과 합계 표시',
  'View heatmap as table': '히트맵을 표로 보기',
  'Scale 0–{max}': '범위 0–{max}',
  'No commits in the applied period': '적용 기간에 커밋이 없습니다',
  'Try a wider period or select different contributors.': '기간을 늘리거나 다른 참여자를 선택해 보세요.',
  'Scrollable weekday and hour heatmap': '스크롤 가능한 요일·시간대 히트맵',
  'Combined weekday and hourly commit distribution for {period}. {names}. {commits} commits total. Use View heatmap as table for exact values.': '{period}의 요일·시간대 결합 커밋 분포. {names}. 총 {commits}개 커밋. 정확한 값은 히트맵을 표로 보기에서 확인할 수 있습니다.',
  'Total': '합계',
  'Weekday × hour commit table for {period} · {zone} · {names} · {hours}-hour buckets': '{period} · {zone} · {names} · {hours}시간 단위의 요일×시간대 커밋 표',
  'Weekday': '요일',
  'Total for {count} selected items': '선택 {count}개 항목 합계',
  '{name} · {commits} commits · {hours}-hour buckets': '{name} · {commits}개 · {hours}시간 단위',
  'Combined weekday and hourly commit distribution for the selected period. {names}. {commits} commits total.': '선택 기간의 요일과 시간대 결합 커밋 분포. {names}. 총 {commits}개',
  'Show separate hourly and weekday distributions': '시간대·요일별 개별 분포 보기',
  'Hourly and weekday commit distribution charts': '커밋 시간대와 요일 개별 분포 차트',
  'Hourly commit distribution': '시간대별 커밋 분포',
  'Weekday commit distribution': '요일별 커밋 분포',
  'Peak': '최다',
  'Highest total': '합계 최다',
  'Local time': '현지 시간 기준',
  'Commit distribution by hour for the selected period. {names}': '선택 기간의 시간대별 커밋 분포. {names}',
  'Commit distribution by weekday for the selected period. {names}': '선택 기간의 요일별 커밋 분포. {names}',
  '{grain} additions/deletions': '{grain} 추가/삭제 라인 수',
  '{title}. Deletions are shown below zero.': '{title}. 삭제는 음수 방향으로 표시',
  '{title} by contributor': '참여자별 {title}',
  'Same period · individual axes': '동일 기간 · 개별 축',
  '{name} {title}. Additions are above zero and deletions are below zero.': '{name}의 {title}. 추가는 위, 삭제는 아래 방향',
  '{name} additions': '{name} 추가',
  '{name} deletions': '{name} 삭제',
  'High': '많음',
  'Low': '적음',
  '{hour}:00': '{hour}시',
  '{start}:00–{end}:00': '{start}–{end}시',
  '{weekday} {hour}<br/>Commits {commits}': '{weekday} {hour}<br/>커밋 {commits}개',
  'Monday': '월',
  'Tuesday': '화',
  'Wednesday': '수',
  'Thursday': '목',
  'Friday': '금',
  'Saturday': '토',
  'Sunday': '일',
  'Hourly': '시간별',
  'Daily': '일별',
  'Weekly': '주별',
  'Monthly': '월별',
  'Yearly': '연간',
  'Load the charts before exporting a PDF.': '차트가 로드된 후 PDF를 내보내 주세요.',
  'A PDF chart is not ready for export yet.': 'PDF용 차트가 아직 내보내기 준비되지 않았습니다.',
  'Cancel': '취소',
  'Analysis cancelled.': '분석을 취소했습니다.',
  'Retry': '다시 시도',
  'Line and file statistics exclude: {patterns}': '줄·파일 통계 제외: {patterns}',
}

export interface I18n {
  readonly locale: AppLocale
  readonly languageTag: ReturnType<typeof appLocaleTag>
  t(message: string, variables?: Readonly<Record<string, string | number>>): string
  number(value: number, compact?: boolean): string
  grain(grain: TimeGrain): string
  weekday(weekday: number | string): string
  mode(mode: StatisticsMode): string
}

function interpolate(template: string, variables?: Readonly<Record<string, string | number>>): string {
  if (!variables) return template
  return template.replace(/\{([a-zA-Z]+)\}/g, (match, key: string) => variables[key] === undefined ? match : String(variables[key]))
}

export const webviewTranslations: Readonly<Partial<Record<AppLocale, Readonly<Record<string, string>>>>> = {
  ko: korean,
  ja: additionalTranslations.ja,
  'zh-cn': additionalTranslations['zh-cn'],
  'zh-tw': additionalTranslations['zh-tw'],
  es: additionalTranslations.es,
}
const i18nCache = new Map<AppLocale, I18n>()

export function createI18n(locale: AppLocale): I18n {
  const cached = i18nCache.get(locale)
  if (cached) return cached
  const languageTag = appLocaleTag(locale)
  const standardNumber = new Intl.NumberFormat(languageTag)
  const compactNumber = new Intl.NumberFormat(languageTag, { notation: 'compact' })
  const t = (message: string, variables?: Readonly<Record<string, string | number>>) =>
    interpolate(webviewTranslations[locale]?.[message] ?? message, variables)
  const i18n: I18n = {
    locale,
    languageTag,
    t,
    number: (value, compact = false) => (compact && value >= 100_000 ? compactNumber : standardNumber).format(value),
    grain: (grain) => t({ hour: 'Hourly', day: 'Daily', week: 'Weekly', month: 'Monthly', year: 'Yearly' }[grain]),
    weekday: (weekday) => t(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][Number(weekday) - 1] ?? String(weekday)),
    mode: (mode) => t({ overall: 'Overall', individual: 'Individual', compare: 'Compare' }[mode]),
  }
  i18nCache.set(locale, i18n)
  return i18n
}

export function resolveDocumentLocale(): AppLocale {
  if (typeof document === 'undefined') return 'ko'
  const previewLocale = import.meta.env.DEV && typeof window !== 'undefined'
    ? new URLSearchParams(window.location.search).get('locale') ?? undefined
    : undefined
  return resolveAppLocale(previewLocale ?? (document.documentElement.lang || 'ko'))
}

export const documentI18n = createI18n(resolveDocumentLocale())
const LocalizationContext = createContext(documentI18n)

export function LocalizationProvider({ locale, children }: { readonly locale: AppLocale; readonly children: ReactNode }) {
  const value = useMemo(() => createI18n(locale), [locale])
  return <LocalizationContext.Provider value={value}>{children}</LocalizationContext.Provider>
}

export function useI18n(): I18n {
  return useContext(LocalizationContext)
}
