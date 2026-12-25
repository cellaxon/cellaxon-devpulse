import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('vscode', () => ({}))
vi.mock('../src/extension/repository-context', () => ({ resolveRepositoryContext: vi.fn() }))

import { captureLocaleFromEnvironment, captureSceneFromEnvironment } from '../src/extension/capture-scene'

afterEach(() => {
  delete process.env.DEVPULSE_CAPTURE_SCENE
  delete process.env.DEVPULSE_CAPTURE_LOCALE
})

describe('guide capture scenes', () => {
  it('stays inactive without the capture environment', () => {
    process.env.DEVPULSE_CAPTURE_LOCALE = 'ko'
    expect(captureSceneFromEnvironment()).toBeUndefined()
    expect(captureLocaleFromEnvironment()).toBeUndefined()
  })

  it('accepts only known scenes', () => {
    process.env.DEVPULSE_CAPTURE_SCENE = 'unknown'
    expect(captureSceneFromEnvironment()).toBeUndefined()
    process.env.DEVPULSE_CAPTURE_SCENE = 'heatmap'
    process.env.DEVPULSE_CAPTURE_LOCALE = 'ko'
    expect(captureSceneFromEnvironment()).toBe('heatmap')
    process.env.DEVPULSE_CAPTURE_SCENE = 'breakdown'
    expect(captureSceneFromEnvironment()).toBe('breakdown')
    process.env.DEVPULSE_CAPTURE_SCENE = 'heatmap'
    expect(captureLocaleFromEnvironment()).toBe('ko')
  })
})
