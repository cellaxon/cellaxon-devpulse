import { describe, expect, it } from 'vitest'
import {
  emptyParticipantTree,
  parseParticipantTreeConfig,
} from '@cellaxon/devpulse-dashboard-contract'
import { ParticipantTreeStore } from '../src/extension/participant-tree-store'

describe('participant tree persistence', () => {
  it('stores one validated configuration per repository', async () => {
    const values = new Map<string, unknown>()
    const storage = {
      get<T>(key: string) { return values.get(key) as T | undefined },
      async update(key: string, value: unknown) { values.set(key, value) },
    }
    const store = new ParticipantTreeStore(storage)
    const first = {
      schemaVersion: 1 as const,
      repositoryId: 'repository-a',
      groups: [{ id: 'group-team-a', label: 'Team A' }],
      assignments: [{ authorId: 'author-a', groupId: 'group-team-a' }],
    }
    const second = emptyParticipantTree('repository-b')

    await Promise.all([store.save(first), store.save(second)])

    expect(store.load('repository-a')).toEqual(first)
    expect(store.load('repository-b')).toEqual(second)
    expect(values.size).toBe(2)
  })

  it('falls back safely when stored data is invalid', () => {
    const storage = {
      get<T>() { return { schemaVersion: 1, repositoryId: 'other' } as T },
      async update() { return undefined },
    }
    const store = new ParticipantTreeStore(storage)
    expect(store.load('repository-a')).toEqual(emptyParticipantTree('repository-a'))
  })

  it('rejects cycles but preserves assignments for identities outside the current range', () => {
    expect(parseParticipantTreeConfig({
      schemaVersion: 1,
      repositoryId: 'repository-a',
      groups: [
        { id: 'group-a', label: 'A', parentId: 'group-b' },
        { id: 'group-b', label: 'B', parentId: 'group-a' },
      ],
      assignments: [],
    }, 'repository-a')).toBeUndefined()

    expect(parseParticipantTreeConfig({
      schemaVersion: 1,
      repositoryId: 'repository-a',
      groups: [{ id: 'group-a', label: 'A' }],
      assignments: [{ authorId: 'author-not-in-current-range', groupId: 'group-a' }],
    }, 'repository-a')).toBeDefined()
  })
})
