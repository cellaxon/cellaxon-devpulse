import { createAuthorDisplayLabels } from '@cellaxon/devpulse-dashboard-contract'
import type {
  DashboardAuthor,
  ParticipantTreeConfig,
  ParticipantTreeGroup,
} from '@cellaxon/devpulse-dashboard-contract'
import { useDeferredValue, useMemo, useState } from 'react'
import {
  createParticipantGroup,
  deleteParticipantGroup,
  groupForAuthor,
  indexParticipantGroupAuthors,
  moveParticipantAuthor,
  moveParticipantGroup,
  participantGroupOptions,
  renameParticipantGroup,
} from '../model/participant-tree'
import { authorColor } from '../model/visual'
import { useI18n } from '../localization'

interface ParticipantsSidebarProps {
  readonly authors: readonly DashboardAuthor[]
  readonly currentAuthorId?: string
  readonly tree: ParticipantTreeConfig
  readonly selectedNodeIds: readonly string[]
  readonly includeCurrentIdentity: boolean
  readonly search: string
  readonly onSearchChange: (value: string) => void
  readonly onShowOverall: () => void
  readonly onToggleNode: (nodeId: string, checked: boolean) => void
  readonly onTreeChange: (tree: ParticipantTreeConfig) => void
  readonly onIncludeCurrentIdentityChange: (included: boolean) => void
}

interface DragPayload {
  readonly kind: 'group' | 'author'
  readonly id: string
}

export function ParticipantsSidebar({
  authors,
  currentAuthorId,
  tree,
  selectedNodeIds,
  includeCurrentIdentity,
  search,
  onSearchChange,
  onShowOverall,
  onToggleNode,
  onTreeChange,
  onIncludeCurrentIdentityChange,
}: ParticipantsSidebarProps) {
  const i18n = useI18n()
  const [newGroupLabel, setNewGroupLabel] = useState('')
  const [newGroupParentId, setNewGroupParentId] = useState('')
  const [editingGroupId, setEditingGroupId] = useState<string>()
  const [editingLabel, setEditingLabel] = useState('')
  const [collapsedGroupIds, setCollapsedGroupIds] = useState<ReadonlySet<string>>(() => new Set())
  const deferredSearch = useDeferredValue(search.trim().toLocaleLowerCase(i18n.languageTag))
  const authorLabels = useMemo(() => createAuthorDisplayLabels(authors), [authors])
  const authorById = useMemo(() => new Map(authors.map((author) => [author.id, author])), [authors])
  const knownAuthorIds = useMemo(() => new Set(authorById.keys()), [authorById])
  const assignedGroupByAuthor = useMemo(
    () => new Map(tree.assignments.map((assignment) => [assignment.authorId, assignment.groupId])),
    [tree.assignments],
  )
  const groupAuthorsById = useMemo(
    () => indexParticipantGroupAuthors(tree, knownAuthorIds),
    [knownAuthorIds, tree],
  )
  const groupsByParent = useMemo(() => indexGroups(tree.groups), [tree.groups])
  const authorsByGroup = useMemo(() => indexAuthors(authors, tree), [authors, tree])
  const visibleGroupIds = useMemo(() => visibleGroups(
    tree,
    authors,
    authorLabels,
    deferredSearch,
    i18n.languageTag,
  ), [authorLabels, authors, deferredSearch, i18n.languageTag, tree])
  const unassignedAuthors = authorsByGroup.get('') ?? []

  const addGroup = () => {
    const validParentId = tree.groups.some((group) => group.id === newGroupParentId)
      ? newGroupParentId
      : undefined
    const next = createParticipantGroup(tree, newGroupLabel, validParentId)
    if (next !== tree) {
      onTreeChange(next)
      setNewGroupLabel('')
    }
  }

  const dropInto = (event: React.DragEvent, groupId?: string) => {
    event.preventDefault()
    const payload = readDragPayload(event)
    if (!payload) return
    const next = payload.kind === 'author'
      ? moveParticipantAuthor(tree, payload.id, groupId)
      : moveParticipantGroup(tree, payload.id, groupId)
    if (next !== tree) onTreeChange(next)
  }

  const dropOnAuthor = (event: React.DragEvent, targetAuthorId: string) => {
    event.preventDefault()
    const payload = readDragPayload(event)
    if (!payload || payload.kind !== 'author' || payload.id === targetAuthorId) return
    const existingGroupId = groupForAuthor(tree, targetAuthorId)
    if (existingGroupId) {
      onTreeChange(moveParticipantAuthor(tree, payload.id, existingGroupId))
      return
    }
    const groupId = `group-${crypto.randomUUID()}`
    const label = authorLabels.get(targetAuthorId) ?? i18n.t('New group')
    const withGroup = createParticipantGroup(tree, label, undefined, groupId)
    const withTarget = moveParticipantAuthor(withGroup, targetAuthorId, groupId)
    onTreeChange(moveParticipantAuthor(withTarget, payload.id, groupId))
  }

  const renderAuthor = (author: DashboardAuthor, index: number, depth: number) => {
    const label = authorLabels.get(author.id) ?? author.name
    if (deferredSearch && !authorMatches(author, label, deferredSearch, i18n.languageTag)) return null
    return (
      <div
        className={`participant-row tree-row ${author.id === currentAuthorId ? 'is-current' : ''}`}
        key={author.id}
        style={{ paddingLeft: `${10 + depth * 14}px` }}
        role="treeitem"
        aria-level={depth + 1}
        draggable
        onDragStart={(event) => writeDragPayload(event, { kind: 'author', id: author.id })}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => dropOnAuthor(event, author.id)}
      >
        <input
          type="checkbox"
          aria-label={i18n.t('Select {name}', { name: label })}
          checked={selectedNodeIds.includes(author.id)}
          onChange={(event) => onToggleNode(author.id, event.target.checked)}
        />
        <span className="author-dot" style={{ background: authorColor(author.id, index) }} aria-hidden="true" />
        <span className="author-name" title={author.aliases.length ? i18n.t('Aliases: {aliases}', { aliases: author.aliases.join(', ') }) : undefined}>
          {label}
        </span>
        {author.id === currentAuthorId ? <span className="my-badge" title={i18n.t('Your Git identity')}>{i18n.t('You')}</span> : null}
        <MoveSelect
          label={i18n.t('Move {name}', { name: label })}
          value={assignedGroupByAuthor.get(author.id) ?? ''}
          groups={tree.groups}
          onChange={(groupId) => onTreeChange(moveParticipantAuthor(tree, author.id, groupId || undefined))}
        />
      </div>
    )
  }

  const renderGroup = (group: ParticipantTreeGroup, depth: number): React.ReactNode => {
    if (!visibleGroupIds.has(group.id)) return null
    const childGroups = groupsByParent.get(group.id) ?? []
    const directAuthors = authorsByGroup.get(group.id) ?? []
    const memberAuthorIds = groupAuthorsById.get(group.id) ?? []
    const memberCount = memberAuthorIds.length
    const collapsed = collapsedGroupIds.has(group.id)
    const currentIncluded = !!currentAuthorId && memberAuthorIds.includes(currentAuthorId)
    return (
      <div className="participant-group" key={group.id}>
        <div
          className="participant-row group-row tree-row"
          style={{ paddingLeft: `${6 + depth * 14}px` }}
          role="treeitem"
          aria-level={depth + 1}
          draggable
          onDragStart={(event) => writeDragPayload(event, { kind: 'group', id: group.id })}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => dropInto(event, group.id)}
        >
          <button
            type="button"
            className="tree-chevron"
            aria-label={i18n.t(collapsed ? 'Expand {name}' : 'Collapse {name}', { name: group.label })}
            aria-expanded={!collapsed}
            onClick={() => setCollapsedGroupIds((current) => {
              const next = new Set(current)
              if (next.has(group.id)) next.delete(group.id)
              else next.add(group.id)
              return next
            })}
          >
            {collapsed ? '›' : '⌄'}
          </button>
          <input
            type="checkbox"
            aria-label={i18n.t('Select {name} group', { name: group.label })}
            checked={selectedNodeIds.includes(group.id)}
            disabled={memberCount === 0}
            onChange={(event) => onToggleNode(group.id, event.target.checked)}
          />
          {editingGroupId === group.id ? (
            <input
              className="group-name-input"
              value={editingLabel}
              aria-label={i18n.t('Group name')}
              title={i18n.t('Press Enter to save or Escape to cancel')}
              autoFocus
              onChange={(event) => setEditingLabel(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  onTreeChange(renameParticipantGroup(tree, group.id, editingLabel))
                  setEditingGroupId(undefined)
                }
                if (event.key === 'Escape') setEditingGroupId(undefined)
              }}
              onBlur={() => setEditingGroupId(undefined)}
            />
          ) : (
            <span className="group-name" title={memberCount === 1 ? i18n.t('1 contributor') : i18n.t('{count} contributors', { count: memberCount })}>{group.label}</span>
          )}
          <span className="group-count">{memberCount}</span>
          {currentIncluded ? <span className="my-badge" title={i18n.t('Includes you')}>{i18n.t('You')}</span> : null}
          <button
            type="button"
            className="tree-action"
            aria-label={i18n.t('Rename {name}', { name: group.label })}
            title={i18n.t('Rename')}
            onClick={() => {
              setEditingGroupId(group.id)
              setEditingLabel(group.label)
            }}
          >✎</button>
          <button
            type="button"
            className="tree-action"
            aria-label={i18n.t('Ungroup {name}', { name: group.label })}
            title={i18n.t('Remove only the group and keep its contributors')}
            onClick={() => onTreeChange(deleteParticipantGroup(tree, group.id))}
          >×</button>
          <MoveSelect
            label={i18n.t('Move {name} group', { name: group.label })}
            value={group.parentId ?? ''}
            groups={participantGroupOptions(tree, group.id)}
            onChange={(parentId) => onTreeChange(moveParticipantGroup(tree, group.id, parentId || undefined))}
          />
        </div>
        {!collapsed ? (
          <div role="group" aria-label={i18n.t('Contributors in {name}', { name: group.label })}>
            {childGroups.map((child) => renderGroup(child, depth + 1))}
            {directAuthors.map((author, index) => renderAuthor(author, index, depth + 1))}
          </div>
        ) : null}
      </div>
    )
  }

  const rootGroups = groupsByParent.get('') ?? []
  const visibleUnassigned = unassignedAuthors.filter((author) =>
    !deferredSearch || authorMatches(author, authorLabels.get(author.id) ?? author.name, deferredSearch, i18n.languageTag),
  )

  return (
    <aside className="participants" aria-labelledby="participants-title" id="participants-sidebar-panel">
      <div className="participants-heading">
        <h2 id="participants-title">{i18n.t('Contributors')}</h2>
        <span className="participant-count">{authors.length}</span>
      </div>
      <button
        type="button"
        className="overall-button"
        aria-pressed={selectedNodeIds.length === 0}
        onClick={onShowOverall}
      >
        <span className="checkbox-visual" aria-hidden="true">{selectedNodeIds.length === 0 ? '✓' : ''}</span>
        {i18n.t('Show overall')}
      </button>
      <div className="group-creator">
        <input
          value={newGroupLabel}
          placeholder={i18n.t('New group name')}
          aria-label={i18n.t('New group name')}
          onChange={(event) => setNewGroupLabel(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter') addGroup() }}
        />
        <select
          value={newGroupParentId}
          aria-label={i18n.t('Parent group')}
          onChange={(event) => setNewGroupParentId(event.target.value)}
        >
          <option value="">{i18n.t('Top level')}</option>
          {tree.groups.map((group) => <option value={group.id} key={group.id}>{group.label}</option>)}
        </select>
        <button type="button" disabled={!newGroupLabel.trim()} onClick={addGroup}>{i18n.t('Add')}</button>
      </div>
      <label className="participant-search">
        <span className="sr-only">{i18n.t('Search contributors or groups')}</span>
        <span aria-hidden="true">⌕</span>
        <input
          type="search"
          value={search}
          placeholder={i18n.t('Search contributors or groups...')}
          onChange={(event) => onSearchChange(event.target.value)}
        />
      </label>
      <div
        className="participant-list"
        role="tree"
        aria-label={i18n.t('Contributors and groups to compare')}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => dropInto(event)}
      >
        {rootGroups.map((group) => renderGroup(group, 0))}
        {visibleUnassigned.length > 0 ? <p className="tree-section-label">{i18n.t('Ungrouped')}</p> : null}
        {visibleUnassigned.map((author, index) => renderAuthor(author, index, 0))}
        {visibleGroupIds.size === 0 && visibleUnassigned.length === 0
          ? <p className="empty-participants">{i18n.t('No search results.')}</p>
          : null}
        <div className="tree-root-drop" aria-hidden="true">{i18n.t('Drop here to move to top level or ungrouped')}</div>
      </div>
      <div className="participant-footer">
        <p>{i18n.t('Selecting a group combines the activity of its contributors.')}</p>
        {currentAuthorId ? (
          <label className="include-current">
            <input
              type="checkbox"
              checked={includeCurrentIdentity}
              onChange={(event) => onIncludeCurrentIdentityChange(event.target.checked)}
            />
            {i18n.t('Include me when comparing multiple items')}
          </label>
        ) : (
          <p className="identity-warning">{i18n.t('No contributor matches your Git identity.')}</p>
        )}
      </div>
    </aside>
  )
}

function MoveSelect({
  label,
  value,
  groups,
  onChange,
}: {
  readonly label: string
  readonly value: string
  readonly groups: readonly ParticipantTreeGroup[]
  readonly onChange: (groupId: string) => void
}) {
  const i18n = useI18n()
  return (
    <select className="tree-move" aria-label={label} title={i18n.t('Move')} value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="">↱</option>
      {groups.map((group) => <option value={group.id} key={group.id}>{group.label}</option>)}
    </select>
  )
}

function indexGroups(groups: readonly ParticipantTreeGroup[]): ReadonlyMap<string, readonly ParticipantTreeGroup[]> {
  const index = new Map<string, ParticipantTreeGroup[]>()
  for (const group of groups) {
    const key = group.parentId ?? ''
    const values = index.get(key) ?? []
    values.push(group)
    index.set(key, values)
  }
  return index
}

function indexAuthors(
  authors: readonly DashboardAuthor[],
  tree: ParticipantTreeConfig,
): ReadonlyMap<string, readonly DashboardAuthor[]> {
  const knownGroups = new Set(tree.groups.map((group) => group.id))
  const assignedGroupByAuthor = new Map(tree.assignments.map((assignment) => [assignment.authorId, assignment.groupId]))
  const index = new Map<string, DashboardAuthor[]>()
  for (const author of authors) {
    const assigned = assignedGroupByAuthor.get(author.id)
    const key = assigned && knownGroups.has(assigned) ? assigned : ''
    const values = index.get(key) ?? []
    values.push(author)
    index.set(key, values)
  }
  for (const values of index.values()) {
    values.sort((left, right) => Number(right.isCurrent) - Number(left.isCurrent) || left.name.localeCompare(right.name))
  }
  return index
}

function visibleGroups(
  tree: ParticipantTreeConfig,
  authors: readonly DashboardAuthor[],
  labels: ReadonlyMap<string, string>,
  search: string,
  languageTag = 'ko-KR',
): ReadonlySet<string> {
  if (!search) return new Set(tree.groups.map((group) => group.id))
  const visible = new Set<string>()
  const parentById = new Map(tree.groups.map((group) => [group.id, group.parentId]))
  const assignedGroupByAuthor = new Map(tree.assignments.map((assignment) => [assignment.authorId, assignment.groupId]))
  const markAncestors = (groupId: string) => {
    let cursor: string | undefined = groupId
    while (cursor) {
      visible.add(cursor)
      cursor = parentById.get(cursor)
    }
  }
  for (const group of tree.groups) {
    if (group.label.toLocaleLowerCase(languageTag).includes(search)) markAncestors(group.id)
  }
  for (const author of authors) {
    if (!authorMatches(author, labels.get(author.id) ?? author.name, search, languageTag)) continue
    const groupId = assignedGroupByAuthor.get(author.id)
    if (groupId) markAncestors(groupId)
  }
  return visible
}

function authorMatches(author: DashboardAuthor, label: string, search: string, languageTag = 'ko-KR'): boolean {
  return `${label} ${author.aliases.join(' ')}`.toLocaleLowerCase(languageTag).includes(search)
}

function writeDragPayload(event: React.DragEvent, payload: DragPayload): void {
  event.stopPropagation()
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData('application/x-devpulse-tree', JSON.stringify(payload))
}

function readDragPayload(event: React.DragEvent): DragPayload | undefined {
  event.stopPropagation()
  try {
    const parsed = JSON.parse(event.dataTransfer.getData('application/x-devpulse-tree')) as Partial<DragPayload>
    if ((parsed.kind === 'group' || parsed.kind === 'author') && typeof parsed.id === 'string') {
      return parsed as DragPayload
    }
  } catch {
    return undefined
  }
  return undefined
}
