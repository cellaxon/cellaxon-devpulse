import { Temporal } from '@js-temporal/polyfill'

export type CalendarPeriodPreset =
  | 'this-week'
  | 'last-week'
  | 'this-month'
  | 'last-month'
  | 'this-year'
  | 'last-year'

export interface CalendarPeriodRange {
  readonly from: string
  readonly to: string
  readonly fromDate: string
  readonly toDate: string
  readonly rangeAnchor: string
}

export function isCalendarPeriodPreset(value: unknown): value is CalendarPeriodPreset {
  return value === 'this-week' || value === 'last-week' ||
    value === 'this-month' || value === 'last-month' ||
    value === 'this-year' || value === 'last-year'
}

export function resolveCalendarPeriod(
  preset: CalendarPeriodPreset,
  timeZone: string,
  now = Temporal.Now.instant(),
): CalendarPeriodRange {
  const current = now.toZonedDateTimeISO(timeZone)
  const today = current.toPlainDate()
  let fromDate: Temporal.PlainDate
  let toDate: Temporal.PlainDate
  let throughCurrentInstant = false

  if (preset === 'this-week') {
    fromDate = today.subtract({ days: today.dayOfWeek - 1 })
    toDate = today
    throughCurrentInstant = true
  } else if (preset === 'last-week') {
    const thisWeek = today.subtract({ days: today.dayOfWeek - 1 })
    fromDate = thisWeek.subtract({ weeks: 1 })
    toDate = thisWeek.subtract({ days: 1 })
  } else if (preset === 'this-month') {
    fromDate = today.with({ day: 1 })
    toDate = today
    throughCurrentInstant = true
  } else if (preset === 'last-month') {
    const thisMonth = today.with({ day: 1 })
    fromDate = thisMonth.subtract({ months: 1 })
    toDate = thisMonth.subtract({ days: 1 })
  } else if (preset === 'this-year') {
    fromDate = today.with({ month: 1, day: 1 })
    toDate = today
    throughCurrentInstant = true
  } else {
    const thisYear = today.with({ month: 1, day: 1 })
    fromDate = thisYear.subtract({ years: 1 })
    toDate = thisYear.subtract({ days: 1 })
  }

  const from = fromDate.toZonedDateTime({ timeZone, plainTime: '00:00' }).toInstant()
  const to = throughCurrentInstant
    ? now
    : toDate.add({ days: 1 })
      .toZonedDateTime({ timeZone, plainTime: '00:00' })
      .toInstant()
      .subtract({ milliseconds: 1 })
  const fromText = fromDate.toString()
  const toText = toDate.toString()
  return {
    from: from.toString(),
    to: to.toString(),
    fromDate: fromText,
    toDate: toText,
    rangeAnchor: `${preset}:${fromText}:${toText}`,
  }
}
