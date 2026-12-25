export function chartLayoutForAuthorCount(authorCount: number): 'overlay' | 'small-multiples' {
  return authorCount >= 6 ? 'small-multiples' : 'overlay'
}

export function rendererForPointCount(pointCount: number): 'svg' | 'canvas' {
  return pointCount > 1_500 ? 'canvas' : 'svg'
}
