// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDemoState } from '../demo-state'
import { ParticipantsSidebar } from './ParticipantsSidebar'
import { StatisticsTable } from './StatisticsTable'

describe('dashboard components', () => {
  afterEach(() => cleanup())
  it('supports checkbox multi-selection and an explicit overall action', async () => {
    const user = userEvent.setup()
    const demo = createDemoState()
    const toggleAuthor = vi.fn()
    const showOverall = vi.fn()
    const tree = { schemaVersion: 1 as const, repositoryId: demo.repository.repositoryId, groups: [], assignments: [] }
    render(
      <ParticipantsSidebar
        authors={demo.authors}
        currentAuthorId={demo.currentAuthorId}
        tree={tree}
        selectedNodeIds={demo.result.query.authorIds}
        includeCurrentIdentity
        search=""
        onSearchChange={() => undefined}
        onShowOverall={showOverall}
        onToggleNode={toggleAuthor}
        onTreeChange={() => undefined}
        onIncludeCurrentIdentityChange={() => undefined}
      />,
    )

    await user.click(screen.getByRole('checkbox', { name: '박데모 선택' }))
    await user.click(screen.getByRole('button', { name: '전체 보기' }))

    expect(toggleAuthor).toHaveBeenCalledWith('author-park', true)
    expect(showOverall).toHaveBeenCalledOnce()
    expect(screen.getByText('그룹을 선택하면 하위 참여자의 활동을 합산합니다.')).toBeInTheDocument()
  })

  it('paginates long-form rows instead of mounting the entire result', async () => {
    const user = userEvent.setup()
    const demo = createDemoState()
    render(<StatisticsTable authors={demo.authors} result={demo.result} />)

    expect(screen.getByText(/180개 행 · 1\/2/)).toBeInTheDocument()
    expect(screen.getAllByRole('row')).toHaveLength(101)
    await user.click(screen.getByRole('button', { name: '다음 페이지' }))
    expect(screen.getByText(/180개 행 · 2\/2/)).toBeInTheDocument()
    expect(screen.getAllByRole('row')).toHaveLength(81)
  })

  it('renders Git-controlled author labels as text instead of HTML', () => {
    const demo = createDemoState()
    const maliciousName = '<img src=x onerror=alert(1)>'
    const tree = { schemaVersion: 1 as const, repositoryId: demo.repository.repositoryId, groups: [], assignments: [] }
    const { container } = render(
      <ParticipantsSidebar
        authors={[{ ...demo.authors[0]!, name: maliciousName }]}
        currentAuthorId={demo.currentAuthorId}
        tree={tree}
        selectedNodeIds={[demo.authors[0]!.id]}
        includeCurrentIdentity
        search=""
        onSearchChange={() => undefined}
        onShowOverall={() => undefined}
        onToggleNode={() => undefined}
        onTreeChange={() => undefined}
        onIncludeCurrentIdentityChange={() => undefined}
      />,
    )
    expect(screen.getByText(maliciousName)).toBeInTheDocument()
    expect(container.querySelector('img')).toBeNull()
  })

  it('disambiguates participants who share the same Git display name', () => {
    const demo = createDemoState()
    const tree = { schemaVersion: 1 as const, repositoryId: demo.repository.repositoryId, groups: [], assignments: [] }
    render(
      <ParticipantsSidebar
        authors={[
          { ...demo.authors[0]!, id: 'author-11111111aaaaaaaa', name: '동명이인', isCurrent: true },
          { ...demo.authors[1]!, id: 'author-22222222bbbbbbbb', name: '동명이인', isCurrent: false },
        ]}
        currentAuthorId="author-11111111aaaaaaaa"
        tree={tree}
        selectedNodeIds={[]}
        includeCurrentIdentity
        search=""
        onSearchChange={() => undefined}
        onShowOverall={() => undefined}
        onToggleNode={() => undefined}
        onTreeChange={() => undefined}
        onIncludeCurrentIdentityChange={() => undefined}
      />,
    )
    expect(screen.getByText('동명이인 · 11111111')).toBeInTheDocument()
    expect(screen.getByText('동명이인 · 22222222')).toBeInTheDocument()
  })

  it('selects a saved group and exposes keyboard-accessible move controls', async () => {
    const user = userEvent.setup()
    const demo = createDemoState()
    const toggleNode = vi.fn()
    const tree = {
      schemaVersion: 1 as const,
      repositoryId: demo.repository.repositoryId,
      groups: [{ id: 'group-platform', label: '플랫폼 팀' }],
      assignments: [
        { authorId: demo.authors[0]!.id, groupId: 'group-platform' },
        { authorId: demo.authors[1]!.id, groupId: 'group-platform' },
      ],
    }
    const { container } = render(
      <ParticipantsSidebar
        authors={demo.authors}
        currentAuthorId={demo.currentAuthorId}
        tree={tree}
        selectedNodeIds={[]}
        includeCurrentIdentity
        search=""
        onSearchChange={() => undefined}
        onShowOverall={() => undefined}
        onToggleNode={toggleNode}
        onTreeChange={() => undefined}
        onIncludeCurrentIdentityChange={() => undefined}
      />,
    )

    await user.click(screen.getByRole('checkbox', { name: '플랫폼 팀 그룹 선택' }))
    expect(toggleNode).toHaveBeenCalledWith('group-platform', true)
    expect(screen.getByTitle('2명')).toHaveTextContent('플랫폼 팀')
    expect(within(container).getByRole('combobox', { name: '김개발 이동' })).toBeInTheDocument()
  })
})
