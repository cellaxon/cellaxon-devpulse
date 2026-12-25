export type LocalizedErrorVariables = Readonly<Record<string, string | number>>

export class LocalizedError extends Error {
  constructor(
    readonly messageKey: string,
    readonly variables?: LocalizedErrorVariables,
  ) {
    super(interpolate(messageKey, variables))
    this.name = 'LocalizedError'
  }
}

function interpolate(message: string, variables?: LocalizedErrorVariables): string {
  if (!variables) return message
  return message.replace(/\{([a-zA-Z]+)\}/g, (match, key: string) => variables[key] === undefined ? match : String(variables[key]))
}
