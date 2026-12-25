import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const dist = resolve(root, 'dist')
const contract = await readJson('release-contract.json')

assert(contract.schemaVersion === 1, 'Release contract is invalid.')
assert(contract.status === 'passed', 'Release contract did not pass.')
assert(contract.currentVersion === contract.targetVersion, `The release gate requires ${contract.targetVersion}; current version is ${contract.currentVersion}.`)
assert(Array.isArray(contract.requiredEvidence) && contract.requiredEvidence.length > 0, 'Required evidence is empty.')

const evidence = []
for (const item of contract.requiredEvidence) {
  assert(isSafeEvidenceDescriptor(item), 'Evidence descriptor is invalid.')
  const value = await readJson(item.artifact)
  assert(value.schemaVersion === 1, `${item.id} evidence schema is unsupported.`)
  assert(value.status === 'passed', `${item.id} evidence did not pass.`)
  if (value.version !== undefined) assert(value.version === contract.currentVersion, `${item.id} evidence version differs from the release contract.`)
  if (value.gitCommit !== undefined) assert(value.gitCommit === contract.gitCommit, `${item.id} evidence commit differs from the release contract.`)
  evidence.push({ id: item.id, artifact: item.artifact, status: value.status })
}

const publicationGate = contract.userGates?.find((gate) => gate.id === 'marketplace-publication')
assert(publicationGate?.status === 'not-published', 'Marketplace publication must remain separate from release readiness.')

const result = {
  schemaVersion: 1,
  createdAt: new Date().toISOString(),
  status: 'passed',
  version: contract.currentVersion,
  gitCommit: contract.gitCommit,
  evidence,
  userGates: contract.userGates,
}
await writeFile(resolve(dist, 'release-gate.json'), `${JSON.stringify(result, null, 2)}\n`)
console.log(`Release gate passed for ${contract.extensionId}@${contract.currentVersion}.`)

async function readJson(name) {
  try {
    return JSON.parse(await readFile(resolve(dist, name), 'utf8'))
  } catch (error) {
    if (error?.code === 'ENOENT') throw new Error(`Required release evidence is missing: dist/${name}`)
    throw error
  }
}

function isSafeEvidenceDescriptor(value) {
  return value && typeof value === 'object'
    && typeof value.id === 'string'
    && /^[a-z0-9-]+$/u.test(value.id)
    && typeof value.artifact === 'string'
    && /^[a-z0-9-]+\.json$/u.test(value.artifact)
}

function assert(condition, message) {
  if (!condition) throw new Error(message)
}
