const authorPalette = ['#4da6ff', '#2fc4b2', '#9b87f5', '#ff9d3d', '#f06292', '#8bc34a', '#ffd54f', '#64b5f6']
const printAuthorPalette = ['#2563eb', '#00796b', '#6d28d9', '#c2410c', '#be185d', '#4d7c0f', '#a16207', '#0369a1']

export function authorColor(authorId: string | null, _index = 0): string {
  if (!authorId) return 'var(--vscode-charts-blue, #4da6ff)'
  return colorFromPalette(authorId, authorPalette)
}

export function printAuthorColor(authorId: string | null): string {
  if (!authorId) return '#2563eb'
  return colorFromPalette(authorId, printAuthorPalette)
}

function colorFromPalette(authorId: string, palette: readonly string[]): string {
  let hash = 0
  for (const character of authorId) hash = (hash * 31 + character.charCodeAt(0)) | 0
  return palette[Math.abs(hash) % palette.length] ?? palette[0]!
}

export function formatCount(value: number, languageTag = 'ko-KR'): string {
  return new Intl.NumberFormat(languageTag, { notation: value >= 100_000 ? 'compact' : 'standard' }).format(value)
}
