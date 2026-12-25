export const defaultParticipantsWidth = 300
export const minParticipantsWidth = 240
export const maxParticipantsWidth = 480

export function clampParticipantsWidth(value: number): number {
  return Math.min(maxParticipantsWidth, Math.max(minParticipantsWidth, Math.round(value)))
}

export function parseParticipantsWidth(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value)
    ? clampParticipantsWidth(value)
    : undefined
}
