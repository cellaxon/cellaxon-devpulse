// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WebviewToHostMessage } from '@cellaxon/devpulse-dashboard-contract'
import { createDemoState } from './demo-state'
import type { PersistedDashboardState } from './model/persisted-state'

const vscode = vi.hoisted(() => {
  let state: unknown
  let sequence = 0
  const messages: WebviewToHostMessage[] = []
  return {
    messages,
    reset() {
      state = undefined
      sequence = 0
      messages.length = 0
    },
    setInitialState(value: unknown) {
      state = value
    },
    currentState() {
      return state
    },
    api: {
      postMessage(message: WebviewToHostMessage) {
        messages.push(message)
      },
      getState<T>() {
        return state as T | undefined
      },
      setState<T>(value: T) {
        state = value
        return value
      },
    },
    requestId() {
      sequence += 1
      return `request-${sequence}`
    },
  }
})

vi.mock('./vscode', () => ({ vscodeApi: vscode.api, createRequestId: vscode.requestId }))
vi.mock('./features/statistics/DashboardCharts', () => ({
  DashboardCharts: ({ onViewPreferenceChange, viewPreferences }: {
    readonly onViewPreferenceChange: (patch: { readonly showHeatmapValuesAndTotals: boolean }) => void
    readonly viewPreferences: { readonly showHeatmapValuesAndTotals: boolean }
  }) => (
    <button
      aria-pressed={viewPreferences.showHeatmapValuesAndTotals}
      onClick={() => onViewPreferenceChange({ showHeatmapValuesAndTotals: !viewPreferences.showHeatmapValuesAndTotals })}
      type="button"
    >mock charts</button>
  ),
}))

import App from './App'

describe('dashboard restoration', () => {
  beforeEach(() => {
    vscode.reset()
    document.documentElement.lang = 'ko'
  })
  afterEach(() => cleanup())

  it('persists display-only preferences without sending analysis or query messages', async () => {
    const dashboard = createDemoState()
    render(<App />)
    act(() => window.dispatchEvent(new MessageEvent('message', {
      data: { version: 1, type: 'analysisResult', requestId: 'request-1', payload: dashboard },
    })))
    const messageCount = vscode.messages.length

    await userEvent.setup().click(await screen.findByRole('button', { name: 'mock charts' }))

    expect(vscode.messages).toHaveLength(messageCount)
    expect(vscode.currentState()).toMatchObject({
      schemaVersion: 3,
      viewPreferences: { showHeatmapValuesAndTotals: true },
    })
  })

  it('cancels the initial analysis and offers a retry', async () => {
    render(<App />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: '취소' }))
    expect(vscode.messages.at(-1)).toMatchObject({ version: 1, type: 'cancel' })

    act(() => window.dispatchEvent(new MessageEvent('message', {
      data: { version: 1, type: 'analysisError', requestId: 'request-1', payload: { message: 'cancelled', cancelled: true } },
    })))
    expect(await screen.findByText('분석을 취소했습니다.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '다시 시도' }))
    expect(vscode.messages.at(-1)).toMatchObject({ version: 1, type: 'refresh' })
  })

  it('marks the current Git identity with a localized badge', async () => {
    const dashboard = createDemoState()
    render(<App />)
    act(() => window.dispatchEvent(new MessageEvent('message', {
      data: { version: 1, type: 'analysisResult', requestId: 'request-1', payload: dashboard },
    })))
    const badge = await screen.findByTitle('내 Git 사용자 정보')
    expect(badge).toHaveTextContent('나')
    expect(screen.queryByText('MY')).not.toBeInTheDocument()
  })

  it('shows configured line-statistics exclusions', async () => {
    const dashboard = createDemoState()
    render(<App />)
    act(() => window.dispatchEvent(new MessageEvent('message', {
      data: {
        version: 1,
        type: 'analysisResult',
        requestId: 'request-1',
        payload: { ...dashboard, settings: { ...dashboard.settings, excludePatterns: ['**/dist/**', '**/yarn.lock'] } },
      },
    })))
    expect(await screen.findByText('줄·파일 통계 제외: **/dist/**, **/yarn.lock')).toBeInTheDocument()
  })

  it('collapses a valid participant selection by default and restores focus when toggled', async () => {
    const dashboard = createDemoState()
    render(<App />)
    act(() => window.dispatchEvent(new MessageEvent('message', {
      data: { version: 1, type: 'analysisResult', requestId: 'request-1', payload: dashboard },
    })))
    const disclosure = await screen.findByRole('button', { name: /참여자 · 3개 선택/ })
    const messageCount = vscode.messages.length

    expect(disclosure).toHaveAttribute('aria-expanded', 'false')
    await userEvent.setup().click(disclosure)
    expect(disclosure).toHaveAttribute('aria-expanded', 'true')
    expect(disclosure).toHaveFocus()
    expect(vscode.messages).toHaveLength(messageCount)
    expect(vscode.currentState()).toMatchObject({
      viewPreferences: { participantsCollapsedNarrow: false },
    })
  })

  it('keeps participant controls expanded while Git identity is unresolved', async () => {
    const dashboard = { ...createDemoState(), currentAuthorId: undefined }
    render(<App />)
    act(() => window.dispatchEvent(new MessageEvent('message', {
      data: { version: 1, type: 'analysisResult', requestId: 'request-1', payload: dashboard },
    })))

    expect(await screen.findByRole('button', { name: /참여자 · 3개 선택/ }))
      .toHaveAttribute('aria-expanded', 'true')
  })

  it('falls back to the consistent initial result when persisted-filter analysis fails', async () => {
    const dashboard = createDemoState()
    vscode.setInitialState({
      schemaVersion: 1,
      repositoryId: dashboard.repository.repositoryId,
      selectedAuthorIds: [dashboard.authors[3]!.id],
      includeCurrentIdentity: false,
      settings: { preset: '30d', revision: 'HEAD', includeMerges: false, grain: 'week' },
    })
    render(<App />)

    act(() => window.dispatchEvent(new MessageEvent('message', {
      data: { version: 1, type: 'analysisResult', requestId: 'request-1', payload: dashboard },
    })))
    await waitFor(() => expect(vscode.messages.at(-1)).toMatchObject({
      type: 'analyze',
      requestId: 'request-2',
      payload: { preset: '30d', selection: { authorIds: [dashboard.authors[3]!.id], grain: 'week' } },
    }))

    act(() => window.dispatchEvent(new MessageEvent('message', {
      data: {
        version: 1,
        type: 'analysisError',
        requestId: 'request-2',
        payload: { message: 'restore failed', cancelled: false },
      },
    })))

    expect(await screen.findByRole('heading', { level: 1, name: 'aurora-shop' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '최근 90일' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('combobox', { name: '단위' })).toHaveValue('day')
    expect(screen.getByRole('alert')).toHaveTextContent('restore failed')
    expect(within(screen.getByRole('region', { name: '통계 요약' })).getAllByText('김예시')).not.toHaveLength(0)
  })

  it('saves a repository tree and queries a moved participant as a logical group', async () => {
    const user = userEvent.setup()
    const dashboard = createDemoState()
    const { container } = render(<App />)
    act(() => window.dispatchEvent(new MessageEvent('message', {
      data: { version: 1, type: 'analysisResult', requestId: 'request-1', payload: dashboard },
    })))

    await user.type(within(container).getByRole('textbox', { name: '새 그룹 이름' }), '플랫폼 팀')
    await user.click(within(container).getByRole('button', { name: '추가' }))
    const firstSave = vscode.messages.findLast((message) => message.type === 'saveParticipantTree')
    expect(firstSave).toMatchObject({
      payload: { repositoryId: dashboard.repository.repositoryId, groups: [{ label: '플랫폼 팀' }] },
    })
    if (firstSave?.type !== 'saveParticipantTree') throw new Error('Expected participant tree save message.')
    const groupId = firstSave.payload.groups[0]!.id

    await user.selectOptions(within(container).getByRole('combobox', { name: '김개발 이동' }), groupId)
    const secondSave = vscode.messages.findLast((message) => message.type === 'saveParticipantTree')
    expect(secondSave).toMatchObject({
      payload: { assignments: [{ authorId: 'author-kim', groupId }] },
    })

    await user.click(within(container).getByRole('checkbox', { name: '플랫폼 팀 그룹 선택' }))
    expect(vscode.messages.findLast((message) => message.type === 'query')).toMatchObject({
      payload: {
        mode: 'compare',
        authorIds: ['author-me', 'author-lee', groupId],
        series: [
          { id: 'author-me', authorIds: ['author-me'] },
          { id: 'author-lee', authorIds: ['author-lee'] },
          { id: groupId, name: '플랫폼 팀', authorIds: ['author-kim'] },
        ],
      },
    })
  })

  it('uses quick-period buttons and sends explicit custom date ranges', async () => {
    const dashboard = createDemoState()
    const { unmount } = render(<App />)
    act(() => window.dispatchEvent(new MessageEvent('message', {
      data: { version: 1, type: 'analysisResult', requestId: 'request-1', payload: dashboard },
    })))

    await userEvent.setup().click(await screen.findByRole('button', { name: '최근 30일' }))
    expect(vscode.messages.findLast((message) => message.type === 'analyze')).toMatchObject({
      payload: { preset: '30d', selection: { grain: 'day' } },
    })
    expect(vscode.messages.findLast((message) => message.type === 'analyze')).not.toHaveProperty('payload.fromDate')

    unmount()
    vscode.reset()
    render(<App />)
    act(() => window.dispatchEvent(new MessageEvent('message', {
      data: { version: 1, type: 'analysisResult', requestId: 'request-1', payload: dashboard },
    })))
    fireEvent.change(await screen.findByLabelText('시작일'), { target: { value: '2026-06-01' } })
    fireEvent.change(screen.getByLabelText('종료일'), { target: { value: '2026-06-15' } })
    await userEvent.setup().click(screen.getByRole('button', { name: '기간 적용' }))
    expect(vscode.messages.findLast((message) => message.type === 'analyze')).toMatchObject({
      payload: {
        preset: 'custom',
        fromDate: '2026-06-01',
        toDate: '2026-06-15',
        selection: { grain: 'day' },
      },
    })
  })

  it('keeps calendar periods distinct from rolling days and blocks stale-draft exports', async () => {
    const dashboard = createDemoState()
    const { unmount } = render(<App />)
    act(() => window.dispatchEvent(new MessageEvent('message', {
      data: { version: 1, type: 'analysisResult', requestId: 'request-1', payload: dashboard },
    })))

    expect(await screen.findByRole('button', { name: '최근 365일' })).toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole('button', { name: '지난해' }))
    expect(vscode.messages.findLast((message) => message.type === 'analyze')).toMatchObject({
      payload: { preset: 'last-year', selection: { grain: 'day' } },
    })

    unmount()
    vscode.reset()
    render(<App />)
    act(() => window.dispatchEvent(new MessageEvent('message', {
      data: { version: 1, type: 'analysisResult', requestId: 'request-1', payload: dashboard },
    })))
    fireEvent.change(screen.getByLabelText('시작일'), { target: { value: '2026-06-01' } })
    expect(screen.getByText('기간 변경 사항이 적용되지 않음')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /내보내기/ })).toBeDisabled()
    await userEvent.setup().click(screen.getByRole('button', { name: '변경 취소' }))
    expect(screen.getByRole('button', { name: /내보내기/ })).toBeEnabled()
  })

  it('preserves the last successful applied period when a custom analysis fails', async () => {
    const dashboard = createDemoState()
    render(<App />)
    act(() => window.dispatchEvent(new MessageEvent('message', {
      data: { version: 1, type: 'analysisResult', requestId: 'request-1', payload: dashboard },
    })))
    const applied = await screen.findByText(/적용 기간:/)
    const appliedText = applied.textContent

    fireEvent.change(screen.getByLabelText('시작일'), { target: { value: '2026-06-01' } })
    fireEvent.change(screen.getByLabelText('종료일'), { target: { value: '2026-06-15' } })
    await userEvent.setup().click(screen.getByRole('button', { name: '기간 적용' }))
    const request = vscode.messages.findLast((message) => message.type === 'analyze')
    if (!request) throw new Error('Expected analysis request.')
    act(() => window.dispatchEvent(new MessageEvent('message', {
      data: {
        version: 1,
        type: 'analysisError',
        requestId: request.requestId,
        payload: { message: 'analysis failed', cancelled: false },
      },
    })))

    expect(screen.getByText(/적용 기간:/)).toHaveTextContent(appliedText ?? '')
    expect(screen.getByRole('alert')).toHaveTextContent('analysis failed')
    expect(screen.getByText('기간 변경 사항이 적용되지 않음')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /내보내기/ })).toBeDisabled()
  })

  it('re-analyzes with the largest safe quick period when a finer grain exceeds its limit', async () => {
    const dashboard = createDemoState()
    render(<App />)
    act(() => window.dispatchEvent(new MessageEvent('message', {
      data: { version: 1, type: 'analysisResult', requestId: 'request-1', payload: dashboard },
    })))

    await userEvent.setup().selectOptions(await screen.findByRole('combobox', { name: '단위' }), 'hour')
    expect(vscode.messages.findLast((message) => message.type === 'analyze')).toMatchObject({
      payload: { preset: '14d', selection: { grain: 'hour' } },
    })
    expect(screen.getByText('기간 · 최대 14일')).toBeInTheDocument()
  })

  it('resizes the participant panel with the keyboard and persists the width', async () => {
    const dashboard = createDemoState()
    const { container } = render(<App />)
    act(() => window.dispatchEvent(new MessageEvent('message', {
      data: { version: 1, type: 'analysisResult', requestId: 'request-1', payload: dashboard },
    })))

    const separator = await screen.findByRole('separator', { name: '참여자 영역 너비 조절' })
    fireEvent.keyDown(separator, { key: 'ArrowRight' })
    expect(separator).toHaveAttribute('aria-valuenow', '316')
    expect(container.querySelector('.dashboard-shell')).toHaveStyle('--participants-width: 316px')
    await waitFor(() => expect(vscode.api.getState<PersistedDashboardState>()).toMatchObject({ participantsWidth: 316 }))

    Object.defineProperties(separator, {
      releasePointerCapture: { value: vi.fn() },
      setPointerCapture: { value: vi.fn() },
    })
    fireEvent.pointerDown(separator, { clientX: 300, pointerId: 7 })
    fireEvent.pointerUp(separator, { clientX: 380, pointerId: 7 })
    expect(separator).toHaveAttribute('aria-valuenow', '396')
    expect(container.querySelector('.dashboard-shell')).toHaveStyle('--participants-width: 396px')
    await waitFor(() => expect(vscode.api.getState<PersistedDashboardState>()).toMatchObject({ participantsWidth: 396 }))
  })

  it('uses the VS Code display language for the dashboard', async () => {
    document.documentElement.lang = 'en'
    const dashboard = { ...createDemoState(), locale: 'en' as const }
    render(<App />)
    act(() => window.dispatchEvent(new MessageEvent('message', {
      data: { version: 1, type: 'analysisResult', requestId: 'request-1', payload: dashboard },
    })))

    expect(await screen.findByRole('button', { name: 'Last 30 days' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Unit' })).toHaveValue('day')
    expect(screen.getByRole('region', { name: 'Statistics summary' })).toBeInTheDocument()
    expect(screen.getByText('Git activity is not a productivity score.')).toBeInTheDocument()
  })
})
