import { describe, expect, it } from 'vitest'
import { isWebviewMessage } from '../src/extension/dashboard-message'

describe('dashboard Webview message boundary', () => {
  it('accepts payload-free cancellation requests only', () => {
    expect(isWebviewMessage({ version: 1, type: 'cancel', requestId: 'cancel-1' })).toBe(true)
    expect(isWebviewMessage({ version: 1, type: 'cancel', requestId: 'cancel-1', payload: {} })).toBe(false)
  })

  it('requires query mode and unique author cardinality to agree', () => {
    expect(isWebviewMessage({
      version: 1,
      type: 'query',
      requestId: 'request-1',
      payload: { mode: 'individual', authorIds: [], grain: 'day' },
    })).toBe(false)
    expect(isWebviewMessage({
      version: 1,
      type: 'query',
      requestId: 'request-2',
      payload: { mode: 'compare', authorIds: ['author-a', 'author-a'], grain: 'day' },
    })).toBe(false)
    expect(isWebviewMessage({
      version: 1,
      type: 'query',
      requestId: 'request-3',
      payload: { mode: 'compare', authorIds: ['author-a', 'author-b'], grain: 'week' },
    })).toBe(true)
  })

  it('rejects oversized request IDs and invalid chart dimensions at the host boundary', () => {
    expect(isWebviewMessage({ version: 1, type: 'ready', requestId: 'x'.repeat(129) })).toBe(false)
    expect(isWebviewMessage({
      version: 1,
      type: 'export',
      requestId: 'export-1',
      payload: {
        format: 'pdf',
        charts: [{ id: 'chart', title: 'Chart', mimeType: 'image/png', dataBase64: '', width: -1, height: 100 }],
      },
    })).toBe(false)
  })

  it('accepts valid group queries and rejects overlapping group members', () => {
    expect(isWebviewMessage({
      version: 1,
      type: 'query',
      requestId: 'group-query',
      payload: {
        mode: 'compare',
        authorIds: ['group-a', 'group-b'],
        series: [
          { id: 'group-a', name: 'A', authorIds: ['author-a'] },
          { id: 'group-b', name: 'B', authorIds: ['author-b'] },
        ],
        grain: 'month',
      },
    })).toBe(true)
    expect(isWebviewMessage({
      version: 1,
      type: 'query',
      requestId: 'overlap-query',
      payload: {
        mode: 'compare',
        authorIds: ['group-a', 'group-b'],
        series: [
          { id: 'group-a', name: 'A', authorIds: ['author-a'] },
          { id: 'group-b', name: 'B', authorIds: ['author-a'] },
        ],
        grain: 'month',
      },
    })).toBe(false)
  })

  it('validates participant tree save messages', () => {
    expect(isWebviewMessage({
      version: 1,
      type: 'saveParticipantTree',
      requestId: 'save-tree',
      payload: {
        schemaVersion: 1,
        repositoryId: 'repository-a',
        groups: [{ id: 'group-team', label: 'Team' }],
        assignments: [{ authorId: 'author-a', groupId: 'group-team' }],
      },
    })).toBe(true)
  })

  it('accepts valid custom dates and rejects malformed or conflicting ranges', () => {
    const message = {
      version: 1,
      type: 'analyze',
      requestId: 'custom-range',
      payload: {
        preset: 'custom',
        fromDate: '2026-06-01',
        toDate: '2026-06-30',
        revision: 'HEAD',
        includeMerges: false,
        selection: { mode: 'overall', authorIds: [], grain: 'day' },
      },
    }
    expect(isWebviewMessage(message)).toBe(true)
    expect(isWebviewMessage({
      ...message,
      payload: { ...message.payload, fromDate: '2026-02-30' },
    })).toBe(false)
    expect(isWebviewMessage({
      ...message,
      payload: { ...message.payload, fromDate: '2026-07-01', toDate: '2026-06-30' },
    })).toBe(false)
    expect(isWebviewMessage({
      ...message,
      payload: { ...message.payload, preset: '30d' },
    })).toBe(false)
  })

  it('accepts calendar presets and rejects unknown preset coercion', () => {
    const message = {
      version: 1,
      type: 'analyze',
      requestId: 'calendar-range',
      payload: {
        preset: 'last-year',
        revision: 'HEAD',
        includeMerges: false,
        selection: { mode: 'overall', authorIds: [], grain: 'day' },
      },
    }
    expect(isWebviewMessage(message)).toBe(true)
    expect(isWebviewMessage({
      ...message,
      payload: { ...message.payload, preset: 'previous-year' },
    })).toBe(false)
  })

  it('accepts four unique PDF chart snapshots but rejects a fifth', () => {
    const chart = (id: string) => ({
      id, title: id, mimeType: 'image/png', dataBase64: '', width: 800, height: 310,
    })
    const message = {
      version: 1,
      type: 'export',
      requestId: 'export-four-charts',
      payload: {
        format: 'pdf',
        charts: ['commits', 'churn', 'hour', 'weekday'].map(chart),
      },
    }
    expect(isWebviewMessage(message)).toBe(true)
    expect(isWebviewMessage({
      ...message,
      payload: { ...message.payload, charts: [...message.payload.charts, chart('extra')] },
    })).toBe(false)
  })
})
