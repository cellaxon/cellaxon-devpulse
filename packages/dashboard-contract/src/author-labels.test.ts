import { describe, expect, it } from 'vitest'
import { createAuthorDisplayLabels } from './index'

describe('author display labels', () => {
  it('keeps ordinary names concise and disambiguates duplicate Git names', () => {
    const labels = createAuthorDisplayLabels([
      { id: 'author-11111111aaaaaaaa', name: '동명이인' },
      { id: 'author-22222222bbbbbbbb', name: '동명이인' },
      { id: 'author-33333333cccccccc', name: '고유이름' },
    ])
    expect(labels.get('author-11111111aaaaaaaa')).toBe('동명이인 · 11111111')
    expect(labels.get('author-22222222bbbbbbbb')).toBe('동명이인 · 22222222')
    expect(labels.get('author-33333333cccccccc')).toBe('고유이름')
  })
})
