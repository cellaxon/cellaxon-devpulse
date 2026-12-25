// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDemoState } from '../../demo-state'
import { LocalizationProvider } from '../../localization'
import type { DashboardViewPreferences } from '../../model/persisted-state'

const capturedHeatmapOptions = vi.hoisted(() => [] as unknown[])

vi.mock('../../components/charts/EChartsPanel', () => ({
  EChartsPanel: ({ ariaLabel, exportId, option }: { readonly ariaLabel: string; readonly exportId: string; readonly option: unknown }) => {
    if (exportId === 'commit-weekday-hour-heatmap') capturedHeatmapOptions.push(option)
    return <div aria-label={ariaLabel} role="img" />
  },
}))

import { DashboardCharts } from './DashboardCharts'

const defaultPreferences: DashboardViewPreferences = {
  breakdownDimension: 'language',
  heatmapHourSpan: 1,
  participantsCollapsedNarrow: false,
  showHeatmapValuesAndTotals: false,
}

describe('weekday and hour heatmap controls', () => {
  afterEach(() => {
    cleanup()
    capturedHeatmapOptions.length = 0
  })

  it('emits display-only preference patches from resolution and totals controls', async () => {
    const dashboard = createDemoState()
    const onChange = vi.fn()
    render(
      <LocalizationProvider locale="ko">
        <DashboardCharts
          authors={dashboard.authors}
          onViewPreferenceChange={onChange}
          result={dashboard.result}
          viewPreferences={defaultPreferences}
        />
      </LocalizationProvider>,
    )
    const user = userEvent.setup()

    expect(screen.getByRole('button', { name: '1시간' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('switch', { name: '값과 합계 표시' })).not.toBeChecked()
    await user.click(screen.getByRole('button', { name: '3시간' }))
    await user.click(screen.getByRole('switch', { name: '값과 합계 표시' }))

    expect(onChange).toHaveBeenNthCalledWith(1, { heatmapHourSpan: 3 })
    expect(onChange).toHaveBeenNthCalledWith(2, { showHeatmapValuesAndTotals: true })
  })

  it('offers an exact semantic table with matching row, column, and grand totals', async () => {
    const dashboard = createDemoState()
    render(
      <LocalizationProvider locale="ko">
        <DashboardCharts
          authors={dashboard.authors}
          onViewPreferenceChange={vi.fn()}
          result={dashboard.result}
          viewPreferences={{ ...defaultPreferences, heatmapHourSpan: 3, showHeatmapValuesAndTotals: true }}
        />
      </LocalizationProvider>,
    )

    const user = userEvent.setup()
    const tableButton = screen.getByRole('button', { name: '히트맵을 표로 보기' })
    await user.click(tableButton)
    const table = screen.getByRole('table')
    const bodyRows = within(table).getAllByRole('row').slice(1, -1)
    expect(bodyRows).toHaveLength(7)
    expect(within(table).getAllByRole('columnheader')).toHaveLength(10)

    const rowTotals = bodyRows.map((row) => Number(within(row).getAllByRole('cell').at(-1)?.textContent.replaceAll(',', '')))
    const footerCells = within(table).getAllByRole('row').at(-1)!
    const footerValues = within(footerCells).getAllByRole('cell').map((cell) => Number(cell.textContent.replaceAll(',', '')))
    const grandTotal = footerValues.at(-1)
    expect(rowTotals.reduce((sum, value) => sum + value, 0)).toBe(grandTotal)
    expect(footerValues.slice(0, -1).reduce((sum, value) => sum + value, 0)).toBe(grandTotal)

    const heatmapOption = capturedHeatmapOptions.at(-1) as { readonly xAxis: { readonly axisLabel: { readonly hideOverlap: boolean; readonly interval: number } } }
    expect(heatmapOption.xAxis.axisLabel).toMatchObject({ hideOverlap: false, interval: 0 })

    await user.click(tableButton)
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(tableButton).toHaveFocus()
  })
})
