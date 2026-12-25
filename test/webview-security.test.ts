import { describe, expect, it } from 'vitest'
import { createContentSecurityPolicy, createNonce } from '../src/extension/webview-security'

describe('webview security', () => {
  it('creates independent cryptographically random nonces', () => {
    const first = createNonce()
    const second = createNonce()

    expect(first).toHaveLength(32)
    expect(second).toHaveLength(32)
    expect(first).not.toBe(second)
  })

  it('allows only packaged resources and the current script nonce', () => {
    const policy = createContentSecurityPolicy('vscode-webview:', 'test-nonce')

    expect(policy).toContain("default-src 'none'")
    expect(policy).toContain("script-src vscode-webview: 'nonce-test-nonce'")
    expect(policy).toContain("connect-src 'none'")
    expect(policy).not.toContain('*')
  })
})
