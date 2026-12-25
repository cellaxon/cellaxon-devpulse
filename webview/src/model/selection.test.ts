import { describe, expect, it } from 'vitest'
import { chartLayoutForAuthorCount, rendererForPointCount } from './chart-layout'
import { modeForSelection, setCurrentIdentityIncluded, toggleAuthor } from './selection'
import { authorColor } from './visual'

describe('dashboard participant selection', () => {
  it('derives mode from the explicit selected author count', () => {
    expect(modeForSelection([])).toBe('overall')
    expect(modeForSelection(['me'])).toBe('individual')
    expect(modeForSelection(['me', 'peer'])).toBe('compare')
  })

  it('adds the current identity visibly when a peer is selected for comparison', () => {
    expect(toggleAuthor([], 'peer', true, 'me', true)).toEqual(['me', 'peer'])
    expect(setCurrentIdentityIncluded(['me', 'peer'], 'me', false)).toEqual(['peer'])
  })

  it('switches to small multiples at six selected authors', () => {
    expect(chartLayoutForAuthorCount(5)).toBe('overlay')
    expect(chartLayoutForAuthorCount(6)).toBe('small-multiples')
  })

  it('keeps an author color stable across charts and table row positions', () => {
    expect(authorColor('author-kim', 0)).toBe(authorColor('author-kim', 99))
    expect(authorColor('author-kim')).not.toBe(authorColor('author-lee'))
  })

  it('uses Canvas only after the SVG data-point budget is exceeded', () => {
    expect(rendererForPointCount(1_500)).toBe('svg')
    expect(rendererForPointCount(1_501)).toBe('canvas')
  })
})
