export { authorIdFromEmail } from './author'
export { GitNotFoundError, findGitExecutable } from './git-executable'
export { GitLogStreamParser, parseGitLog } from './git-log-parser'
export { isCalendarPeriodPreset, resolveCalendarPeriod } from './calendar-period'
export type { CalendarPeriodPreset, CalendarPeriodRange } from './calendar-period'
export {
  GitCommandCancelledError,
  GitCommandError,
  buildLogArguments,
  collectGitHistory,
  collectGitStateFingerprint,
  selectAuthoredCommits,
} from './git-runner'
export { createPathExcluder, maxExcludePatternLength, maxExcludePatterns, normalizeExcludePatterns } from './path-filter'
export {
  StatisticsCube,
  calendarDayCount,
  createCalendarRange,
  createRecentRange,
  createStatisticsCube,
  restoreStatisticsCube,
} from './statistics-engine'
export { changedLines, summarizeBreakdown } from './breakdown-summary'
export type { BreakdownSummary } from './breakdown-summary'
export { directoryOf, languageOf, otherLanguageKey, rootDirectoryKey } from './path-classification'
export type { DirectoryDepth } from './path-classification'
export { buildWeekdayHourMatrix } from './weekday-hour-matrix'
export type { WeekdayHourMatrix } from './weekday-hour-matrix'
export type * from './types'
