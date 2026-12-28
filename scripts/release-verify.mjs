import { createHash } from 'node:crypto'
import { readFile, stat, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

const root = resolve(import.meta.dirname, '..')
const manifest = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'))
const changelog = await readFile(resolve(root, 'CHANGELOG.md'), 'utf8')
const readme = await readFile(resolve(root, 'README.md'), 'utf8')
const vsixName = `${manifest.name}-${manifest.version}.vsix`
const vsixPath = resolve(root, 'dist', vsixName)
const heading = new RegExp(`^##\\s+${escapeRegExp(manifest.version)}(?:\\s|$)`, 'm')

assert(heading.test(changelog), `CHANGELOG.md is missing a heading for ${manifest.version}.`)
assert(manifest.publisher && manifest.publisher !== 'undefined', 'A publisher must be declared.')
assert(manifest.icon === 'resources/icon.png', 'The Marketplace icon must be resources/icon.png.')
assert(manifest.homepage === 'https://cellaxon.com/products/devpulse/', 'The Marketplace homepage must be https://cellaxon.com/products/devpulse/.')
assert(manifest.repository?.type === 'git' && manifest.repository.url === 'https://github.com/cellaxon/cellaxon-devpulse.git', 'The Marketplace repository must be https://github.com/cellaxon/cellaxon-devpulse.git.')
assert(manifest.bugs?.url === 'https://github.com/cellaxon/cellaxon-devpulse/issues', 'The Marketplace issue tracker must be https://github.com/cellaxon/cellaxon-devpulse/issues.')
assert(!/!\[[^\]]*\]\([^)]*\)|<img\b/iu.test(readme), 'README.md must not contain image links.')
for (const heading of ['Install', 'Quick start', 'Privacy and local data', 'Troubleshooting', 'Website and license']) {
  assert(new RegExp(`^##\\s+${escapeRegExp(heading)}\\s*$`, 'mu').test(readme), `README.md is missing the user-facing ${heading} section.`)
}
assert(!/^##\s+Build(?:\s+and\s+verify)?\s*$/imu.test(readme), 'README.md must not expose maintainer build instructions.')
assert(manifest.contributes?.viewsContainers === undefined, 'Agent activity was removed; no Activity Bar container should be contributed.')

const artifact = await stat(vsixPath)
assert(artifact.size > 0, `${vsixName} is empty.`)
assert(artifact.size <= 20 * 1024 * 1024, `${vsixName} exceeds the 20 MiB package budget.`)
const digest = createHash('sha256').update(await readFile(vsixPath)).digest('hex')

const vsce = resolve(root, 'node_modules', '@vscode', 'vsce', 'vsce')
const listed = spawnSync(process.execPath, [vsce, 'ls'], { cwd: root, encoding: 'utf8', shell: false })
assert(listed.status === 0, listed.error?.message || listed.stderr || 'vsce ls failed.')
const files = listed.stdout
  .split(/\r?\n/u)
  .map((line) => line.trim().replaceAll('\\', '/'))
  .filter(Boolean)

const required = [
  'README.md',
  'CHANGELOG.md',
  'LICENSE',
  'THIRD-PARTY-NOTICES.txt',
  'package.json',
  'resources/icon.png',
  'dist/extension/extension.cjs',
  'dist/webview/favicon.svg',
  'dist/webview/index.js',
  'dist/webview/index.css',
  'dist/assets/fonts/PretendardGOV-Regular.ttf',
  'dist/assets/fonts/PretendardGOV-OFL.txt',
  'dist/assets/fonts/DevPulseCJK-Regular.otf',
  'dist/assets/fonts/NotoSansCJK-OFL.txt',
  'package.nls.json',
  'package.nls.ko.json',
  'package.nls.ja.json',
  'package.nls.zh-cn.json',
  'package.nls.zh-tw.json',
  'package.nls.es.json',
  'l10n/bundle.l10n.ko.json',
  'l10n/bundle.l10n.ja.json',
  'l10n/bundle.l10n.zh-cn.json',
  'l10n/bundle.l10n.zh-tw.json',
  'l10n/bundle.l10n.es.json',
]
for (const expected of required) {
  assert(files.some((file) => file === expected), `VSIX content is missing ${expected}.`)
}

const forbidden = [
  /^DESIGN-QA\.md$/iu,
  /^devpulse-icon\.png$/iu,
  /^src\//u,
  /^test\//u,
  /^scripts\//u,
  /^docs\//u,
  /^node_modules\//u,
  /^output\//u,
  /^tmp\//u,
  /^resources\/favicon\//u,
  /\.map$/u,
  /\.tsx?$/u,
]
for (const file of files) {
  assert(!forbidden.some((pattern) => pattern.test(file)), `VSIX contains a development file: ${file}`)
}

const evidence = {
  schemaVersion: 1,
  verifiedAt: new Date().toISOString(),
  extensionId: `${manifest.publisher}.${manifest.name}`,
  version: manifest.version,
  artifact: `dist/${vsixName}`,
  artifactBytes: artifact.size,
  sha256: digest,
  marketplace: {
    homepage: manifest.homepage,
    repository: manifest.repository.url,
    bugs: manifest.bugs.url,
    readmeAudience: 'general-user',
  },
  packageFileCount: files.length,
  packageFiles: files,
  status: 'passed',
}
await writeFile(resolve(root, 'dist', 'release-verify.json'), `${JSON.stringify(evidence, null, 2)}\n`)
console.log(
  `Verified ${vsixName}: ${artifact.size} bytes, ${files.length} files, sha256 ${digest}`,
)

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
}
