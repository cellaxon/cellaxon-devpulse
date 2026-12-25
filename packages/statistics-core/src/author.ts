import { createHash } from 'node:crypto'

export function authorIdFromEmail(email: string): string {
  const normalized = email.trim().toLocaleLowerCase('en-US')
  return `author-${createHash('sha256').update(normalized).digest('hex').slice(0, 16)}`
}
