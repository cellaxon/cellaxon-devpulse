import { randomBytes } from 'node:crypto'

export function createNonce(): string {
  return randomBytes(24).toString('base64')
}

export function createContentSecurityPolicy(cspSource: string, nonce: string): string {
  return [
    "default-src 'none'",
    `img-src ${cspSource} data:`,
    `font-src ${cspSource}`,
    `style-src ${cspSource}`,
    `script-src ${cspSource} 'nonce-${nonce}'`,
    "connect-src 'none'",
  ].join('; ')
}
