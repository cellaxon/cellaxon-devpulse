import { Temporal } from '@js-temporal/polyfill'
import { describe, expect, it } from 'vitest'
import { calendarDayCount, resolveCalendarPeriod } from '@cellaxon/devpulse-statistics-core'

describe('calendar analysis periods', () => {
  const now = Temporal.Instant.from('2024-03-10T16:30:00Z')

  it('uses ISO Monday weeks and full prior calendar boundaries', () => {
    expect(resolveCalendarPeriod('this-week', 'Asia/Seoul', now)).toMatchObject({
      fromDate: '2024-03-11',
      toDate: '2024-03-11',
      to: now.toString(),
    })
    expect(resolveCalendarPeriod('last-week', 'Asia/Seoul', now)).toMatchObject({
      fromDate: '2024-03-04',
      toDate: '2024-03-10',
    })
  })

  it('handles leap years and DST without changing inclusive day counts', () => {
    const leapYear = resolveCalendarPeriod('last-year', 'America/New_York', Temporal.Instant.from('2025-07-01T12:00:00Z'))
    expect(leapYear).toMatchObject({ fromDate: '2024-01-01', toDate: '2024-12-31' })
    expect(calendarDayCount(leapYear.from, leapYear.to, 'America/New_York')).toBe(366)

    const dstWeek = resolveCalendarPeriod('last-week', 'America/New_York', Temporal.Instant.from('2024-03-15T12:00:00Z'))
    expect(calendarDayCount(dstWeek.from, dstWeek.to, 'America/New_York')).toBe(7)
  })

  it('keeps completed period anchors stable while current periods advance by local date', () => {
    const morning = Temporal.Instant.from('2026-07-24T01:00:00Z')
    const evening = Temporal.Instant.from('2026-07-24T10:00:00Z')
    const nextDay = Temporal.Instant.from('2026-07-25T01:00:00Z')
    expect(resolveCalendarPeriod('last-month', 'Asia/Seoul', morning).rangeAnchor)
      .toBe(resolveCalendarPeriod('last-month', 'Asia/Seoul', evening).rangeAnchor)
    expect(resolveCalendarPeriod('this-month', 'Asia/Seoul', morning).rangeAnchor)
      .not.toBe(resolveCalendarPeriod('this-month', 'Asia/Seoul', nextDay).rangeAnchor)
  })
})
