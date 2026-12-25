export interface ParticipantTreeGroup {
  readonly id: string
  readonly label: string
  readonly parentId?: string
}

export interface ParticipantTreeAssignment {
  readonly authorId: string
  readonly groupId: string
}

export interface ParticipantTreeConfig {
  readonly schemaVersion: 1
  readonly repositoryId: string
  readonly groups: readonly ParticipantTreeGroup[]
  readonly assignments: readonly ParticipantTreeAssignment[]
}

const maxGroups = 1_000
const maxAssignments = 10_000
const groupIdPattern = /^group-[a-z0-9][a-z0-9-]{0,95}$/u

export function emptyParticipantTree(repositoryId: string): ParticipantTreeConfig {
  return { schemaVersion: 1, repositoryId, groups: [], assignments: [] }
}

export function parseParticipantTreeConfig(
  value: unknown,
  repositoryId: string,
): ParticipantTreeConfig | undefined {
  if (!value || typeof value !== 'object') return undefined
  const tree = value as Partial<ParticipantTreeConfig>
  if (
    tree.schemaVersion !== 1 ||
    tree.repositoryId !== repositoryId ||
    repositoryId.length === 0 ||
    repositoryId.length > 4_096 ||
    !Array.isArray(tree.groups) ||
    !Array.isArray(tree.assignments) ||
    tree.groups.length > maxGroups ||
    tree.assignments.length > maxAssignments
  ) {
    return undefined
  }

  const groups: ParticipantTreeGroup[] = []
  const groupIds = new Set<string>()
  for (const valueGroup of tree.groups) {
    if (!valueGroup || typeof valueGroup !== 'object') return undefined
    const group = valueGroup as Partial<ParticipantTreeGroup>
    const label = typeof group.label === 'string' ? group.label.trim() : ''
    if (
      typeof group.id !== 'string' ||
      !groupIdPattern.test(group.id) ||
      groupIds.has(group.id) ||
      label.length === 0 ||
      label.length > 100 ||
      hasInvalidGroupLabelCharacter(label) ||
      (group.parentId !== undefined && typeof group.parentId !== 'string')
    ) {
      return undefined
    }
    groupIds.add(group.id)
    groups.push({ id: group.id, label, ...(group.parentId ? { parentId: group.parentId } : {}) })
  }

  const parentById = new Map(groups.map((group) => [group.id, group.parentId]))
  for (const group of groups) {
    if (group.parentId && (!groupIds.has(group.parentId) || group.parentId === group.id)) return undefined
    const ancestors = new Set<string>([group.id])
    let parentId = group.parentId
    while (parentId) {
      if (ancestors.has(parentId)) return undefined
      ancestors.add(parentId)
      parentId = parentById.get(parentId)
    }
  }

  const assignments: ParticipantTreeAssignment[] = []
  const assignedAuthors = new Set<string>()
  for (const valueAssignment of tree.assignments) {
    if (!valueAssignment || typeof valueAssignment !== 'object') return undefined
    const assignment = valueAssignment as Partial<ParticipantTreeAssignment>
    if (
      typeof assignment.authorId !== 'string' ||
      assignment.authorId.length === 0 ||
      assignment.authorId.length > 128 ||
      assignedAuthors.has(assignment.authorId) ||
      typeof assignment.groupId !== 'string' ||
      !groupIds.has(assignment.groupId)
    ) {
      return undefined
    }
    assignedAuthors.add(assignment.authorId)
    assignments.push({ authorId: assignment.authorId, groupId: assignment.groupId })
  }

  return { schemaVersion: 1, repositoryId, groups, assignments }
}

function hasInvalidGroupLabelCharacter(label: string): boolean {
  return label.includes('\0') || label.includes('\r') || label.includes('\n')
}
