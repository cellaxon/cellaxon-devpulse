import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

interface ExtensionManifest {
  readonly displayName?: string
  readonly homepage?: string
  readonly l10n?: string
  readonly engines?: { readonly vscode?: string }
  readonly repository?: unknown
  readonly bugs?: unknown
  readonly contributes?: {
    readonly commands?: readonly { readonly command?: string; readonly title?: string }[]
    readonly views?: Record<string, readonly { readonly id?: string; readonly name?: string }[]>
    readonly viewsContainers?: Record<string, readonly { readonly id?: string; readonly title?: string; readonly icon?: string }[]>
    readonly configuration?: { readonly title?: string; readonly properties?: Record<string, { readonly default?: unknown }> }
    readonly menus?: Record<
      string,
      readonly { readonly command?: string; readonly when?: string; readonly group?: string }[]
    >
  }
}

const placeholders = (value: string) => [...value.matchAll(/\{([a-zA-Z]+)\}/g)].map((match) => match[1]!).sort()

describe('extension manifest', () => {
  it('publishes the public website, repository, and issue tracker as Marketplace metadata', async () => {
    const manifest = JSON.parse(await readFile(path.resolve(process.cwd(), 'package.json'), 'utf8')) as ExtensionManifest

    expect(manifest.homepage).toBe('https://cellaxon.com/products/devpulse/')
    expect(manifest.repository).toEqual({ type: 'git', url: 'https://github.com/cellaxon/cellaxon-devpulse.git' })
    expect(manifest.bugs).toEqual({ url: 'https://github.com/cellaxon/cellaxon-devpulse/issues' })
  })

  it('guards the repository-specific Git SCM entry contract', async () => {
    const manifestPath = path.resolve(process.cwd(), 'package.json')
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as ExtensionManifest
    const repositoryMenu = manifest.contributes?.menus?.['scm/repository']

    expect(manifest.displayName).toBe('CELLAXON DevPulse')
    expect(manifest.contributes?.configuration?.title).toBe('CELLAXON DevPulse')
    expect(manifest.engines?.vscode).toBe('^1.106.0')
    expect(repositoryMenu).toContainEqual({
      command: 'cellaxonDevPulse.openRepositoryStatistics',
      when: 'scmProvider == git',
      group: 'inline@10',
    })
  })

  it('does not repeat the command category in Command Palette titles', async () => {
    const manifest = JSON.parse(await readFile(path.resolve(process.cwd(), 'package.json'), 'utf8')) as {
      contributes?: { commands?: readonly { command: string; title: string; category?: string }[] }
    }
    const locales = ['', '.ko', '.ja', '.zh-cn', '.zh-tw', '.es']
    const resources = await Promise.all(locales.map(async (suffix) =>
      JSON.parse(await readFile(path.resolve(process.cwd(), `package.nls${suffix}.json`), 'utf8')) as Record<string, string>))
    for (const command of manifest.contributes?.commands ?? []) {
      if (!command.category) continue
      const key = command.title.replace(/^%|%$/gu, '')
      for (const resource of resources) {
        expect(resource[key], `${command.command} title repeats its category`).not.toMatch(new RegExp(`^${command.category}:`, 'u'))
      }
    }
  })

  it('contributes a bounded SQLite cache management view and settings', async () => {
    const manifest = JSON.parse(await readFile(path.resolve(process.cwd(), 'package.json'), 'utf8')) as ExtensionManifest
    expect(manifest.contributes?.views?.scm).toContainEqual(expect.objectContaining({
      id: 'cellaxonDevPulse.cache',
      name: '%view.cache.name%',
    }))
    expect(manifest.contributes?.configuration?.properties?.['cellaxonDevPulse.cache.autoPrune']?.default).toBe(true)
    expect(manifest.contributes?.configuration?.properties?.['cellaxonDevPulse.cache.maxAgeDays']?.default).toBe(30)
    expect(manifest.contributes?.configuration?.properties?.['cellaxonDevPulse.cache.maxSizeMb']?.default).toBe(512)
  })

  it('no longer contributes the removed agent activity surface', async () => {
    const manifest = JSON.parse(await readFile(path.resolve(process.cwd(), 'package.json'), 'utf8')) as ExtensionManifest
    expect(manifest.contributes?.viewsContainers).toBeUndefined()
    expect(manifest.contributes?.views?.cellaxonDevPulse).toBeUndefined()
    expect(manifest.contributes?.commands?.filter((entry) => /Agent/u.test(entry.command ?? '')) ?? []).toEqual([])
    expect(manifest.contributes?.menus?.['view/title']?.filter((entry) => entry.when?.includes('agentActivity')) ?? []).toEqual([])
  })

  it('ships complete VS Code localization resources for every supported language', async () => {
    const manifestText = await readFile(path.resolve(process.cwd(), 'package.json'), 'utf8')
    const manifest = JSON.parse(manifestText) as ExtensionManifest
    const english = JSON.parse(await readFile(path.resolve(process.cwd(), 'package.nls.json'), 'utf8')) as Record<string, string>
    const localeResources = await Promise.all(['ko', 'ja', 'zh-cn', 'zh-tw', 'es'].map(async (locale) => ({
      locale,
      package: JSON.parse(await readFile(path.resolve(process.cwd(), `package.nls.${locale}.json`), 'utf8')) as Record<string, string>,
      runtime: JSON.parse(await readFile(path.resolve(process.cwd(), `l10n/bundle.l10n.${locale}.json`), 'utf8')) as Record<string, string>,
    })))

    expect(manifest.l10n).toBe('./l10n')
    expect(english['extension.description']).toContain('Git activity')
    expect(english['view.cache.name']).toBe('DevPulse Cache')
    for (const resource of localeResources) {
      expect(resource.package['extension.description'], `${resource.locale} extension description`).toContain('Git')
    }
    expect(localeResources.find(({ locale }) => locale === 'ko')?.package['view.cache.name']).toBe('DevPulse 캐시')
    expect(localeResources.find(({ locale }) => locale === 'ja')?.package['view.cache.name']).toBe('DevPulse キャッシュ')
    const tokens = [...manifestText.matchAll(/%([^%]+)%/g)].map((match) => match[1]!)
    expect(tokens.length).toBeGreaterThan(0)
    for (const token of tokens) {
      expect(english, `missing English package.nls key: ${token}`).toHaveProperty(token)
      for (const resource of localeResources) {
        expect(resource.package, `missing ${resource.locale} package.nls key: ${token}`).toHaveProperty(token)
      }
    }
    const englishPackageKeys = Object.keys(english).sort()
    for (const resource of localeResources) {
      expect(Object.keys(resource.package).sort(), `${resource.locale} package.nls keys`).toEqual(englishPackageKeys)
      for (const key of englishPackageKeys) {
        expect(placeholders(resource.package[key]!), `${resource.locale} package placeholders for ${key}`).toEqual(placeholders(english[key]!))
      }
    }
    const extensionSourceRoot = path.resolve(process.cwd(), 'src/extension')
    const sourceFiles = (await readdir(extensionSourceRoot)).filter((file) => file.endsWith('.ts'))
    const source = (await Promise.all(sourceFiles.map((file) => readFile(path.join(extensionSourceRoot, file), 'utf8')))).join('\n')
    const runtimeMessages = [...source.matchAll(/(?:localize|new LocalizedError)\(\s*'([^']+)'/g)].map((match) => match[1]!)
    for (const message of runtimeMessages) {
      for (const resource of localeResources) {
        expect(resource.runtime, `missing ${resource.locale} runtime localization: ${message}`).toHaveProperty(message)
      }
    }
    const runtimeKeys = Object.keys(localeResources[0]!.runtime).sort()
    for (const resource of localeResources) {
      expect(Object.keys(resource.runtime).sort(), `${resource.locale} runtime localization keys`).toEqual(runtimeKeys)
      for (const key of runtimeKeys) {
        expect(placeholders(resource.runtime[key]!), `${resource.locale} runtime placeholders for ${key}`).toEqual(placeholders(key))
      }
    }
  })
})
