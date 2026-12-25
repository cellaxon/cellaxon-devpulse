import { readFile, writeFile } from 'node:fs/promises'
import { dirname, extname, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

const root = resolve(import.meta.dirname, '..')
const dist = resolve(root, 'dist')
const manifest = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'))
const lock = JSON.parse(await readFile(resolve(root, 'package-lock.json'), 'utf8'))
const release = JSON.parse(await readFile(resolve(dist, 'release-verify.json'), 'utf8'))
const git = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', shell: false })
const gitCommit = git.status === 0 ? git.stdout.trim() : 'unknown'

assert(release.status === 'passed' && release.version === manifest.version, 'Release verification must pass for the current version before trust verification.')

const vitest = resolve(root, 'node_modules', 'vitest', 'vitest.mjs')
const securityTests = [
  'test/webview-security.test.ts',
  'test/dashboard-message.test.ts',
  'test/legacy-agent-activity-cleanup.test.ts',
]
const testRun = spawnSync(process.execPath, [vitest, 'run', ...securityTests], {
  cwd: root,
  encoding: 'utf8',
  maxBuffer: 8 * 1024 * 1024,
  shell: false,
})
assert(testRun.status === 0, testRun.stderr || testRun.stdout || 'Trust regression tests failed.')

const npmCli = process.env.npm_execpath ?? resolve(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js')
const auditRun = spawnSync(process.execPath, [npmCli, 'audit', '--omit=dev', '--json'], {
  cwd: root,
  encoding: 'utf8',
  maxBuffer: 8 * 1024 * 1024,
  shell: false,
})
const audit = JSON.parse(auditRun.stdout || '{}')
assert(!auditRun.error, `Production dependency audit could not run: ${auditRun.error?.message ?? 'unknown error'}`)
assert(auditRun.status === 0, 'Production dependency audit reported a vulnerability.')
assert(audit.metadata?.vulnerabilities?.high === 0 && audit.metadata?.vulnerabilities?.critical === 0, 'Production dependency audit has high or critical findings.')

const allowedLicenses = new Set(['0BSD', 'Apache-2.0', 'BSD-3-Clause', 'CC-BY-4.0', 'ISC', 'MIT', '(MIT AND Zlib)'])
const productionPackages = Object.entries(lock.packages ?? {})
  .filter(([packagePath, metadata]) => packagePath.startsWith('node_modules/') && !metadata.dev && !metadata.link)
  .map(([packagePath, metadata]) => ({
    name: packagePath.slice('node_modules/'.length),
    version: metadata.version,
    license: metadata.license,
  }))
assert(productionPackages.length > 0, 'Production dependency inventory is empty.')
for (const dependency of productionPackages) {
  assert(typeof dependency.version === 'string' && typeof dependency.license === 'string', `Dependency metadata is incomplete for ${dependency.name}.`)
  assert(allowedLicenses.has(dependency.license), `Dependency ${dependency.name} uses an unreviewed license: ${dependency.license}`)
}

const textExtensions = new Set(['.cjs', '.css', '.html', '.js', '.json', '.md', '.svg', '.txt'])
const privateRoots = [root, process.env.USERPROFILE]
  .filter((value) => typeof value === 'string' && value.length > 0)
  .flatMap((value) => [value, value.replaceAll('\\', '/')])
  .map((value) => value.toLocaleLowerCase('en-US'))
const scannedPackageFiles = []
for (const packageFile of release.packageFiles) {
  assert(typeof packageFile === 'string' && !packageFile.includes('..') && !packageFile.startsWith('/'), 'Release package file path is unsafe.')
  if (!textExtensions.has(extname(packageFile).toLocaleLowerCase('en-US'))) continue
  const content = await readFile(resolve(root, packageFile), 'utf8')
  const folded = content.toLocaleLowerCase('en-US')
  assert(!privateRoots.some((privateRoot) => folded.includes(privateRoot)), `Packaged text leaks a private absolute root: ${packageFile}`)
  scannedPackageFiles.push(packageFile)
}

const evidence = {
  schemaVersion: 1,
  createdAt: new Date().toISOString(),
  status: 'passed',
  version: manifest.version,
  gitCommit,
  checks: {
    regressionTests: { status: 'passed', files: securityTests.length },
    productionAudit: { status: 'passed', vulnerabilities: audit.metadata.vulnerabilities },
    licenseInventory: {
      status: 'passed',
      packages: productionPackages.length,
      licenses: [...new Set(productionPackages.map((dependency) => dependency.license))].sort(),
    },
    packagedPrivateRootScan: { status: 'passed', files: scannedPackageFiles.length },
    packageAllowlist: { status: release.status, files: release.packageFileCount },
  },
  boundaries: {
    persistence: 'git-statistics-cache-only',
    webviewMessages: 'versioned-exact-key',
    repositoryActions: 'host-revalidated',
    marketplacePublication: 'not-published',
  },
}
await writeFile(resolve(dist, 'license-inventory.json'), `${JSON.stringify({ schemaVersion: 1, packages: productionPackages }, null, 2)}\n`)
await writeFile(resolve(dist, 'trust-evidence.json'), `${JSON.stringify(evidence, null, 2)}\n`)
console.log(`Trust verification passed: ${securityTests.length} test files, ${productionPackages.length} production packages, ${scannedPackageFiles.length} packaged text files.`)

function assert(condition, message) {
  if (!condition) throw new Error(message)
}
