// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest'
import type { DashboardState } from '@cellaxon/devpulse-dashboard-contract'
import type { BreakdownItem } from '@cellaxon/devpulse-statistics-core/types'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { createDemoState } from '../../demo-state'
import { LocalizationProvider } from '../../localization'
import { defaultDashboardViewPreferences } from '../../model/persisted-state'
import { BreakdownPanel } from './BreakdownPanel'

function Harness({ dashboard }: { readonly dashboard: DashboardState }) {
  const [viewPreferences, setViewPreferences] = useState(defaultDashboardViewPreferences)
  return (
    <LocalizationProvider locale="en">
      <BreakdownPanel
        authors={dashboard.authors}
        onViewPreferenceChange={(patch) => setViewPreferences((current) => ({ ...current, ...patch }))}
        result={dashboard.result}
        viewPreferences={viewPreferences}
      />
    </LocalizationProvider>
  )
}

const linesOf = (item: HTMLElement) => Number(/([\d,]+) lines/.exec(item.textContent)![1]!.replaceAll(',', ''))

describe('language and directory breakdown', () => {
  afterEach(cleanup)

  it('shows ten items plus the rest and keeps the summary total', () => {
    const dashboard = createDemoState()
    render(<Harness dashboard={dashboard} />)

    const bars = screen.getAllByRole('listitem')
    expect(bars).toHaveLength(11)
    expect(bars.at(-1)).toHaveTextContent('3 more')
    const { additions, deletions } = dashboard.result.summary
    expect(bars.reduce((total, bar) => total + linesOf(bar), 0)).toBe(additions + deletions)
  })

  it('switches to directories and their depth with the keyboard', async () => {
    render(<Harness dashboard={createDemoState()} />)
    const user = userEvent.setup()
    expect(screen.queryByRole('group', { name: 'Directory depth' })).not.toBeInTheDocument()

    screen.getByRole('button', { name: 'Directory' }).focus()
    await user.keyboard('{Enter}')
    expect(screen.getByRole('button', { name: 'Directory' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'One level' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('packages')).toBeInTheDocument()

    await user.tab()
    await user.tab()
    await user.keyboard(' ')
    expect(screen.getByRole('button', { name: 'Two levels' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('packages/statistics-core')).toBeInTheDocument()
  })

  it('lists every item and contributor in the table and explains commit counts', async () => {
    const dashboard = createDemoState()
    render(<Harness dashboard={dashboard} />)
    const toggle = screen.getByRole('button', { name: 'View all items as table (13)' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await userEvent.setup().click(toggle)

    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    const table = screen.getByRole('table')
    expect(within(table).getAllByRole('rowheader')).toHaveLength(13)
    expect(within(table).getAllByRole('cell', { name: '김예시' })).toHaveLength(13)
    expect(within(table).getByRole('rowheader', { name: 'Other languages' })).toBeInTheDocument()
    expect(screen.getByText(/these counts do not add up to the total/)).toBeInTheDocument()
  })

  it('pages long tables', async () => {
    const dashboard = createDemoState()
    const source = dashboard.result.breakdown.language[0]!
    const language: BreakdownItem[] = Array.from({ length: 120 }, (_, index) => ({ ...source, key: `item-${index}`, series: [] }))
    render(<Harness dashboard={{ ...dashboard, result: { ...dashboard.result, breakdown: { ...dashboard.result.breakdown, language } } }} />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'View all items as table (120)' }))
    expect(screen.getAllByRole('rowheader')).toHaveLength(100)
    await user.click(screen.getByRole('button', { name: 'Next page' }))
    expect(screen.getAllByRole('rowheader')).toHaveLength(20)
  })

  it('explains an empty period', () => {
    const dashboard = createDemoState()
    render(<Harness dashboard={{
      ...dashboard,
      result: { ...dashboard.result, breakdown: { language: [], directory1: [], directory2: [] } },
    }} />)

    expect(screen.getByRole('status')).toHaveTextContent('No file changes in the applied period')
    expect(screen.getByRole('button', { name: 'View all items as table (0)' })).toBeDisabled()
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
  })
})
