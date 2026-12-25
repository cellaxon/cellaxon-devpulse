import * as vscode from 'vscode'
import { LocalizedError } from './localized-error'

export type LocalizationVariables = Readonly<Record<string, string | number>>

export function localize(message: string, variables?: LocalizationVariables): string {
  const native = Reflect.has(vscode, 'l10n')
    ? (vscode as unknown as { readonly l10n?: typeof vscode.l10n }).l10n
    : undefined
  if (native?.t) return variables ? native.t(message, variables) : native.t(message)
  if (!variables) return message
  return message.replace(/\{([a-zA-Z]+)\}/g, (match, key: string) => variables[key] === undefined ? match : String(variables[key]))
}

export function localizedErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof LocalizedError) {
    const variables = error.variables && Object.fromEntries(Object.entries(error.variables).map(([key, value]) => [
      key,
      typeof value === 'string' ? localize(value) : value,
    ]))
    return localize(error.messageKey, variables)
  }
  return error instanceof Error ? localize(error.message) : localize(fallback)
}
