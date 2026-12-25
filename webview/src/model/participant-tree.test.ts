import { describe, expect, it } from 'vitest'
import type { ParticipantTreeConfig } from '@cellaxon/devpulse-dashboard-contract'
import { createDemoState } from '../demo-state'
import {
  deleteParticipantGroup,
  groupAuthorIds,
  moveParticipantGroup,
  normalizeParticipantSelection,
  participantTreeSeries,
  toggleParticipantNode,
} from './participant-tree'

const tree: ParticipantTreeConfig = {
  schemaVersion: 1,
  repositoryId: 'demo-repository',
  groups: [
    { id: 'group-company', label: '개발 조직' },
    { id: 'group-platform', label: '플랫폼 팀', parentId: 'group-company' },
    { id: 'group-product', label: '제품 팀', parentId: 'group-company' },
  ],
  assignments: [
    { authorId: 'author-me', groupId: 'group-platform' },
    { authorId: 'author-kim', groupId: 'group-platform' },
    { authorId: 'author-park', groupId: 'group-product' },
  ],
}

describe('participant tree model', () => {
  it('aggregates every descendant identity into one logical series', () => {
    const demo = createDemoState()
    expect(groupAuthorIds(tree, 'group-company')).toEqual(['author-me', 'author-kim', 'author-park'])
    expect(participantTreeSeries(tree, demo.authors, ['group-platform'])).toEqual([{
      id: 'group-platform',
      name: '플랫폼 팀',
      authorIds: ['author-me', 'author-kim'],
    }])
  })

  it('preserves assigned identities outside the current range only for a fresh analysis request', () => {
    const demo = createDemoState()
    const hiddenTree: ParticipantTreeConfig = {
      ...tree,
      assignments: [
        ...tree.assignments,
        { authorId: 'author-hidden-history', groupId: 'group-platform' },
      ],
    }

    expect(participantTreeSeries(hiddenTree, demo.authors, ['group-platform'])[0]?.authorIds)
      .toEqual(['author-me', 'author-kim'])
    expect(participantTreeSeries(hiddenTree, demo.authors, ['group-platform'], undefined, false, true)[0]?.authorIds)
      .toEqual(['author-me', 'author-kim', 'author-hidden-history'])
  })

  it('prevents overlapping parent, child, and author comparisons', () => {
    const known = new Set(createDemoState().authors.map((author) => author.id))
    expect(normalizeParticipantSelection(tree, known, ['group-company', 'group-platform', 'author-me']))
      .toEqual(['group-company'])
    expect(toggleParticipantNode(tree, known, ['group-company'], 'author-me', true))
      .toEqual(['author-me'])
  })

  it('adds the current identity only for multi-item comparison when requested', () => {
    const demo = createDemoState()
    const series = participantTreeSeries(
      tree,
      demo.authors,
      ['group-product', demo.authors[4]!.id],
      demo.currentAuthorId,
      true,
    )
    expect(series.map((selection) => selection.id)).toEqual([
      demo.currentAuthorId,
      'group-product',
      demo.authors[4]!.id,
    ])
  })

  it('keeps members and children when a group is removed and rejects cyclic moves', () => {
    const withoutPlatform = deleteParticipantGroup(tree, 'group-platform')
    expect(withoutPlatform.assignments.filter((assignment) => assignment.authorId === 'author-me'))
      .toEqual([{ authorId: 'author-me', groupId: 'group-company' }])
    expect(moveParticipantGroup(tree, 'group-company', 'group-platform')).toBe(tree)
  })
})
