import { createHash } from 'node:crypto'
import {
  emptyParticipantTree,
  parseParticipantTreeConfig,
} from '@cellaxon/devpulse-dashboard-contract'
import type { ParticipantTreeConfig } from '@cellaxon/devpulse-dashboard-contract'
import { LocalizedError } from './localized-error'

interface MementoLike {
  get<T>(key: string): T | undefined
  update(key: string, value: unknown): Thenable<void>
}

const storagePrefix = 'cellaxonDevPulse.participantTree.v1'

export class ParticipantTreeStore {
  #pendingWrite: Promise<void> = Promise.resolve()

  constructor(private readonly storage: MementoLike) {}

  load(repositoryId: string): ParticipantTreeConfig {
    const stored = this.storage.get<unknown>(storageKey(repositoryId))
    return parseParticipantTreeConfig(stored, repositoryId) ?? emptyParticipantTree(repositoryId)
  }

  save(tree: ParticipantTreeConfig): Promise<void> {
    const validated = parseParticipantTreeConfig(tree, tree.repositoryId)
    if (!validated) throw new LocalizedError('The contributor group configuration is invalid.')
    this.#pendingWrite = this.#pendingWrite
      .catch(() => undefined)
      .then(() => this.storage.update(storageKey(validated.repositoryId), validated))
    return this.#pendingWrite
  }
}

function storageKey(repositoryId: string): string {
  const digest = createHash('sha256').update(repositoryId).digest('hex').slice(0, 24)
  return `${storagePrefix}.${digest}`
}
