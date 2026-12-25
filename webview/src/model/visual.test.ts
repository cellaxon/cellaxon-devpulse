import { describe, expect, it } from 'vitest'
import { printAuthorColor } from './visual'

describe('print author palette', () => {
  it('uses deterministic opaque colors with print-safe contrast on white', () => {
    const colors = Array.from({ length: 32 }, (_, index) => printAuthorColor(`author-${index}`))
    expect(printAuthorColor(null)).toBe('#2563eb')
    expect(printAuthorColor('author-7')).toBe(printAuthorColor('author-7'))
    for (const color of colors) {
      expect(color).toMatch(/^#[0-9a-f]{6}$/)
      expect(contrastOnWhite(color)).toBeGreaterThanOrEqual(3)
    }
  })
})

function contrastOnWhite(color: string): number {
  const values = [1, 3, 5].map((offset) => Number.parseInt(color.slice(offset, offset + 2), 16) / 255)
  const linear = values.map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
  const luminance = linear[0]! * 0.2126 + linear[1]! * 0.7152 + linear[2]! * 0.0722
  return 1.05 / (luminance + 0.05)
}
