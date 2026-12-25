import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

const root = resolve(import.meta.dirname, '..')
const dist = resolve(root, 'dist')
const manifest = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'))
const final = process.argv.includes('--final')
const git = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', shell: false })
const gitCommit = git.status === 0 ? git.stdout.trim() : 'unknown'
const targetVersion = '0.8.0'

assert(/^\d+\.\d+\.\d+$/u.test(manifest.version), 'Extension version must use three-part SemVer.')
assert(gitCommit === 'unknown' || /^[a-f0-9]{40}$/u.test(gitCommit), 'Git revision is not a full object ID.')

const contract = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  extensionId: `${manifest.publisher}.${manifest.name}`,
  currentVersion: manifest.version,
  targetVersion,
  gitCommit,
  environment: {
    platform: process.platform,
    architecture: process.arch,
    node: process.version,
    verifiedLocality: process.platform === 'win32' ? 'windows-desktop-local' : 'unverified',
  },
  requiredEvidence: [
    { id: 'trust', artifact: 'trust-evidence.json' },
    { id: 'performance', artifact: 'performance-evidence.json' },
    { id: 'release-verify', artifact: 'release-verify.json' },
    { id: 'fresh-vsix', artifact: 'smoke-evidence.json' },
    { id: 'extension-host', artifact: 'extension-host-smoke.json' },
  ],
  userGates: [
    {
      id: 'marketplace-publication',
      status: 'not-published',
      reason: 'Marketplace publication requires explicit approval and authenticated publisher verification.',
    },
  ],
  status: final && manifest.version !== targetVersion ? 'incomplete' : 'passed',
}

await mkdir(dist, { recursive: true })
await writeFile(resolve(dist, 'release-contract.json'), `${JSON.stringify(contract, null, 2)}\n`)
if (contract.status !== 'passed') throw new Error(`The final release requires version ${targetVersion}; current version is ${manifest.version}.`)
console.log(`Release contract passed for ${contract.extensionId}@${contract.currentVersion} (${final ? 'final' : 'development'} mode).`)

function assert(condition, message) {
  if (!condition) throw new Error(message)
}
