import type { StatisticsMode } from '@cellaxon/devpulse-statistics-core/types'

export function modeForSelection(selectedAuthorIds: readonly string[]): StatisticsMode {
  if (selectedAuthorIds.length === 0) return 'overall'
  if (selectedAuthorIds.length === 1) return 'individual'
  return 'compare'
}

export function toggleAuthor(
  selectedAuthorIds: readonly string[],
  authorId: string,
  checked: boolean,
  currentAuthorId: string | undefined,
  includeCurrentIdentity: boolean,
): readonly string[] {
  const selected = new Set(selectedAuthorIds)
  if (checked) selected.add(authorId)
  else selected.delete(authorId)
  if (checked && includeCurrentIdentity && currentAuthorId && authorId !== currentAuthorId) {
    selected.add(currentAuthorId)
  }
  return orderCurrentFirst([...selected], currentAuthorId)
}

export function setCurrentIdentityIncluded(
  selectedAuthorIds: readonly string[],
  currentAuthorId: string | undefined,
  included: boolean,
): readonly string[] {
  if (!currentAuthorId) return selectedAuthorIds
  const selected = new Set(selectedAuthorIds)
  if (included) selected.add(currentAuthorId)
  else selected.delete(currentAuthorId)
  return orderCurrentFirst([...selected], currentAuthorId)
}

function orderCurrentFirst(authorIds: readonly string[], currentAuthorId?: string): readonly string[] {
  if (!currentAuthorId || !authorIds.includes(currentAuthorId)) return authorIds
  return [currentAuthorId, ...authorIds.filter((authorId) => authorId !== currentAuthorId)]
}
