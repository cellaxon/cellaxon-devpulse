import {
  createAuthorDisplayLabels,
  emptyParticipantTree,
} from '@cellaxon/devpulse-dashboard-contract'
import type {
  DashboardAuthor,
  ParticipantTreeConfig,
  ParticipantTreeGroup,
} from '@cellaxon/devpulse-dashboard-contract'
import type { StatisticsSeriesSelection } from '@cellaxon/devpulse-statistics-core/types'

export function createParticipantGroup(
  tree: ParticipantTreeConfig,
  label: string,
  parentId?: string,
  id = `group-${crypto.randomUUID()}`,
): ParticipantTreeConfig {
  const trimmedLabel = label.trim()
  if (!trimmedLabel || trimmedLabel.length > 100 || hasInvalidGroupLabelCharacter(trimmedLabel) || tree.groups.length >= 1_000) return tree
  if (parentId && !tree.groups.some((group) => group.id === parentId)) return tree
  if (tree.groups.some((group) => group.id === id)) return tree
  return {
    ...tree,
    groups: [...tree.groups, { id, label: trimmedLabel, ...(parentId ? { parentId } : {}) }],
  }
}

export function renameParticipantGroup(
  tree: ParticipantTreeConfig,
  groupId: string,
  label: string,
): ParticipantTreeConfig {
  const trimmedLabel = label.trim()
  if (!trimmedLabel || trimmedLabel.length > 100 || hasInvalidGroupLabelCharacter(trimmedLabel)) return tree
  return {
    ...tree,
    groups: tree.groups.map((group) => group.id === groupId ? { ...group, label: trimmedLabel } : group),
  }
}

function hasInvalidGroupLabelCharacter(label: string): boolean {
  return label.includes('\0') || label.includes('\r') || label.includes('\n')
}

export function deleteParticipantGroup(
  tree: ParticipantTreeConfig,
  groupId: string,
): ParticipantTreeConfig {
  const removed = tree.groups.find((group) => group.id === groupId)
  if (!removed) return tree
  return {
    ...tree,
    groups: tree.groups
      .filter((group) => group.id !== groupId)
      .map((group) => group.parentId === groupId
        ? { ...group, ...(removed.parentId ? { parentId: removed.parentId } : { parentId: undefined }) }
        : group),
    assignments: tree.assignments.flatMap((assignment) => {
      if (assignment.groupId !== groupId) return [assignment]
      return removed.parentId ? [{ ...assignment, groupId: removed.parentId }] : []
    }),
  }
}

export function moveParticipantGroup(
  tree: ParticipantTreeConfig,
  groupId: string,
  parentId?: string,
): ParticipantTreeConfig {
  if (groupId === parentId) return tree
  const group = tree.groups.find((candidate) => candidate.id === groupId)
  if (!group || (parentId && !tree.groups.some((candidate) => candidate.id === parentId))) return tree
  if (parentId && descendantGroupIds(tree, groupId).has(parentId)) return tree
  return {
    ...tree,
    groups: tree.groups.map((candidate) => candidate.id === groupId
      ? { ...candidate, ...(parentId ? { parentId } : { parentId: undefined }) }
      : candidate),
  }
}

export function moveParticipantAuthor(
  tree: ParticipantTreeConfig,
  authorId: string,
  groupId?: string,
): ParticipantTreeConfig {
  if (groupId && !tree.groups.some((group) => group.id === groupId)) return tree
  return {
    ...tree,
    assignments: [
      ...tree.assignments.filter((assignment) => assignment.authorId !== authorId),
      ...(groupId ? [{ authorId, groupId }] : []),
    ],
  }
}

export function groupAuthorIds(
  tree: ParticipantTreeConfig,
  groupId: string,
  knownAuthorIds?: ReadonlySet<string>,
): readonly string[] {
  return indexParticipantGroupAuthors(tree, knownAuthorIds).get(groupId) ?? []
}

export function indexParticipantGroupAuthors(
  tree: ParticipantTreeConfig,
  knownAuthorIds?: ReadonlySet<string>,
): ReadonlyMap<string, readonly string[]> {
  const authorsByGroup = new Map(tree.groups.map((group) => [group.id, [] as string[]]))
  const parentById = new Map(tree.groups.map((group) => [group.id, group.parentId]))
  for (const assignment of tree.assignments) {
    if (knownAuthorIds && !knownAuthorIds.has(assignment.authorId)) continue
    const visited = new Set<string>()
    let groupId: string | undefined = assignment.groupId
    while (groupId && !visited.has(groupId)) {
      visited.add(groupId)
      const authors = authorsByGroup.get(groupId)
      if (!authors) break
      authors.push(assignment.authorId)
      groupId = parentById.get(groupId)
    }
  }
  return authorsByGroup
}

export function participantTreeSeries(
  tree: ParticipantTreeConfig | undefined,
  authors: readonly DashboardAuthor[],
  selectedNodeIds: readonly string[],
  currentAuthorId?: string,
  includeCurrentIdentity = false,
  includeHiddenAssignedAuthors = false,
): readonly StatisticsSeriesSelection[] {
  const activeTree = tree ?? emptyParticipantTree('')
  const authorLabels = createAuthorDisplayLabels(authors)
  const authorById = new Map(authors.map((author) => [author.id, author]))
  const groupById = new Map(activeTree.groups.map((group) => [group.id, group]))
  const knownAuthorIds = new Set(authorById.keys())
  const groupAuthors = indexParticipantGroupAuthors(
    activeTree,
    includeHiddenAssignedAuthors ? undefined : knownAuthorIds,
  )
  const normalized = normalizeSelectionWithIndex(activeTree, knownAuthorIds, groupAuthors, selectedNodeIds)
  const selections = normalized.flatMap<StatisticsSeriesSelection>((nodeId) => {
    const group = groupById.get(nodeId)
    if (group) {
      const authorIds = groupAuthors.get(group.id) ?? []
      return authorIds.length > 0 ? [{ id: group.id, name: group.label, authorIds }] : []
    }
    const author = authorById.get(nodeId)
    return author ? [{ id: author.id, name: authorLabels.get(author.id) ?? author.name, authorIds: [author.id] }] : []
  })

  const selectedAuthors = new Set(selections.flatMap((selection) => selection.authorIds))
  if (
    includeCurrentIdentity &&
    selections.length >= 2 &&
    currentAuthorId &&
    !selectedAuthors.has(currentAuthorId)
  ) {
    const current = authorById.get(currentAuthorId)
    if (current) {
      selections.unshift({
        id: current.id,
        name: authorLabels.get(current.id) ?? current.name,
        authorIds: [current.id],
      })
    }
  }
  return selections
}

export function normalizeParticipantSelection(
  tree: ParticipantTreeConfig,
  knownAuthorIds: ReadonlySet<string>,
  selectedNodeIds: readonly string[],
): readonly string[] {
  return normalizeSelectionWithIndex(
    tree,
    knownAuthorIds,
    indexParticipantGroupAuthors(tree, knownAuthorIds),
    selectedNodeIds,
  )
}

function normalizeSelectionWithIndex(
  tree: ParticipantTreeConfig,
  knownAuthorIds: ReadonlySet<string>,
  groupAuthors: ReadonlyMap<string, readonly string[]>,
  selectedNodeIds: readonly string[],
): readonly string[] {
  const parentById = new Map(tree.groups.map((group) => [group.id, group.parentId]))
  const depthById = new Map<string, number>()
  const selectedGroups = selectedNodeIds
    .map((nodeId, index) => ({ nodeId, index, group: tree.groups.find((group) => group.id === nodeId) }))
    .filter((item): item is typeof item & { readonly group: ParticipantTreeGroup } => !!item.group)
    .sort((left, right) =>
      groupDepth(parentById, depthById, left.group.id) - groupDepth(parentById, depthById, right.group.id) ||
      left.index - right.index,
    )
  const usedAuthors = new Set<string>()
  const accepted = new Set<string>()
  for (const { nodeId } of selectedGroups) {
    const authorIds = groupAuthors.get(nodeId) ?? []
    if (authorIds.length === 0 || authorIds.some((authorId) => usedAuthors.has(authorId))) continue
    authorIds.forEach((authorId) => usedAuthors.add(authorId))
    accepted.add(nodeId)
  }
  for (const nodeId of selectedNodeIds) {
    if (!knownAuthorIds.has(nodeId) || usedAuthors.has(nodeId)) continue
    usedAuthors.add(nodeId)
    accepted.add(nodeId)
  }
  return selectedNodeIds.filter((nodeId) => accepted.has(nodeId))
}

export function toggleParticipantNode(
  tree: ParticipantTreeConfig,
  knownAuthorIds: ReadonlySet<string>,
  selectedNodeIds: readonly string[],
  nodeId: string,
  checked: boolean,
): readonly string[] {
  if (!checked) return selectedNodeIds.filter((selectedId) => selectedId !== nodeId)
  const groupAuthors = indexParticipantGroupAuthors(tree, knownAuthorIds)
  const nodeAuthors = new Set(nodeAuthorIds(groupAuthors, knownAuthorIds, nodeId))
  if (nodeAuthors.size === 0) return selectedNodeIds
  const withoutOverlaps = selectedNodeIds.filter((selectedId) =>
    !nodeAuthorIds(groupAuthors, knownAuthorIds, selectedId).some((authorId) => nodeAuthors.has(authorId)),
  )
  return [...withoutOverlaps, nodeId]
}

export function participantGroupOptions(
  tree: ParticipantTreeConfig,
  movingGroupId?: string,
): readonly ParticipantTreeGroup[] {
  const excluded = movingGroupId
    ? new Set([movingGroupId, ...descendantGroupIds(tree, movingGroupId)])
    : new Set<string>()
  return tree.groups.filter((group) => !excluded.has(group.id))
}

export function groupForAuthor(tree: ParticipantTreeConfig, authorId: string): string | undefined {
  return tree.assignments.find((assignment) => assignment.authorId === authorId)?.groupId
}

function nodeAuthorIds(
  groupAuthors: ReadonlyMap<string, readonly string[]>,
  knownAuthorIds: ReadonlySet<string>,
  nodeId: string,
): readonly string[] {
  if (knownAuthorIds.has(nodeId)) return [nodeId]
  return groupAuthors.get(nodeId) ?? []
}

function descendantGroupIds(tree: ParticipantTreeConfig, groupId: string): Set<string> {
  const childrenByParent = new Map<string, string[]>()
  for (const group of tree.groups) {
    if (!group.parentId) continue
    const children = childrenByParent.get(group.parentId) ?? []
    children.push(group.id)
    childrenByParent.set(group.parentId, children)
  }
  const descendants = new Set<string>()
  const pending = [...(childrenByParent.get(groupId) ?? [])]
  while (pending.length > 0) {
    const childId = pending.shift()!
    if (descendants.has(childId)) continue
    descendants.add(childId)
    for (const nestedId of childrenByParent.get(childId) ?? []) {
      pending.push(nestedId)
    }
  }
  return descendants
}

function groupDepth(
  parentById: ReadonlyMap<string, string | undefined>,
  depthById: Map<string, number>,
  groupId: string,
): number {
  const cached = depthById.get(groupId)
  if (cached !== undefined) return cached
  const visited = new Set<string>([groupId])
  let depth = 0
  let parentId = parentById.get(groupId)
  while (parentId && !visited.has(parentId)) {
    visited.add(parentId)
    depth += 1
    parentId = parentById.get(parentId)
  }
  depthById.set(groupId, depth)
  return depth
}
