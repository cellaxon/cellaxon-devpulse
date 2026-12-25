import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

const root = resolve(import.meta.dirname, '..')
const readJson = async (name, required = true) => {
  try {
    return JSON.parse(await readFile(resolve(root, 'dist', name), 'utf8'))
  } catch (error) {
    if (!required && error?.code === 'ENOENT') return undefined
    throw error
  }
}

const release = await readJson('release-verify.json')
const vsixSmoke = await readJson('smoke-evidence.json')
const extensionHostSmoke = await readJson('extension-host-smoke.json')
const releaseGate = await readJson('release-gate.json')
const git = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', shell: false })
assert(git.status === 0 && /^[a-f0-9]{40}$/u.test(git.stdout.trim()), 'Current Git commit could not be resolved.')
const gitCommit = git.stdout.trim()
const expectedExtensionId = release.extensionId.toLocaleLowerCase('en-US')
assert(vsixSmoke.extensionId.toLocaleLowerCase('en-US') === expectedExtensionId, 'VSIX smoke extension ID differs from release verify.')
assert(vsixSmoke.version === release.version, 'VSIX smoke version differs from release verify.')
assert(extensionHostSmoke.extensionId.toLocaleLowerCase('en-US') === expectedExtensionId, 'Extension Host smoke extension ID differs from release verify.')
assert(releaseGate.version === release.version, 'Release gate version differs from release verify.')
assert(releaseGate.gitCommit === gitCommit, 'Release gate commit differs from the current Git commit.')
assert(Date.parse(vsixSmoke.verifiedAt) >= Date.parse(release.verifiedAt), 'VSIX smoke is older than release verification.')
assert(Date.parse(extensionHostSmoke.verifiedAt) >= Date.parse(release.verifiedAt), 'Extension Host smoke is older than release verification.')

const evidence = {
  schemaVersion: 1,
  createdAt: new Date().toISOString(),
  status:
    release.status === 'passed' &&
    vsixSmoke.status === 'passed' &&
    extensionHostSmoke.status === 'passed' &&
    releaseGate.status === 'passed'
      ? 'passed'
      : 'incomplete',
  publication: 'not-published',
  publicationReason: 'Marketplace publication requires explicit approval and authenticated publisher verification.',
  gitCommit,
  platform: `${process.platform}-${process.arch}`,
  node: process.version,
  release,
  vsixSmoke,
  extensionHostSmoke,
  releaseGate,
}
await writeFile(resolve(root, 'dist', 'release-evidence.json'), `${JSON.stringify(evidence, null, 2)}\n`)
if (evidence.status !== 'passed') throw new Error('Release evidence is incomplete.')
console.log(`Release evidence passed for ${release.extensionId}@${release.version}.`)

function assert(condition, message) {
  if (!condition) throw new Error(message)
}
