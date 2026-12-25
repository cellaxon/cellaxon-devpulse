import { readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { cpus, platform, release, totalmem } from 'node:os'
import { dirname, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

const root = resolve(import.meta.dirname, '..')
const dist = resolve(root, 'dist')
const manifest = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'))
const gitCommit = run('git', ['rev-parse', 'HEAD']).stdout.trim()
const npmCli = process.env.npm_execpath ?? resolve(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js')
const tsx = resolve(root, 'node_modules', 'tsx', 'dist', 'cli.mjs')

run(process.execPath, [npmCli, 'run', 'package'])
run(process.execPath, [npmCli, 'run', 'release:verify'])

const statisticsRuns = Array.from({ length: 3 }, () => runJson('scripts/benchmark-statistics.ts'))
const releaseEvidence = JSON.parse(await readFile(resolve(dist, 'release-verify.json'), 'utf8'))

const statistics100k = statisticsRuns.map((runResult) => runResult.results.find((item) => item.commitCount === 100_000))
assert(statistics100k.every(Boolean), 'Statistics benchmark omitted the 100,000-commit fixture.')
const statisticsP95 = aggregateP95(statistics100k, ['cubeMs', 'queryMs', 'cacheWriteMs', 'cacheReadMs', 'hydrateMs', 'rssDeltaMb'])
const webviewJavaScript = await javascriptSizes(resolve(dist, 'webview'))
const bundle = {
  extensionBytes: (await stat(resolve(dist, 'extension', 'extension.cjs'))).size,
  maxWebviewJavaScriptBytes: Math.max(...webviewJavaScript.map((item) => item.bytes)),
  vsixBytes: releaseEvidence.artifactBytes,
}
const budgets = {
  statistics100k: { cubeP95Ms: 15_000, queryP95Ms: 750, cacheWriteP95Ms: 1_500, cacheReadP95Ms: 750, hydrateP95Ms: 500, rssDeltaP95MiB: 512 },
  bundles: { extensionBytes: 3_145_728, maxWebviewJavaScriptBytes: 409_600, vsixBytes: 20_971_520 },
}

const checks = [
  check('statistics-cube-p95', statisticsP95.cubeMs <= budgets.statistics100k.cubeP95Ms),
  check('statistics-query-p95', statisticsP95.queryMs <= budgets.statistics100k.queryP95Ms),
  check('statistics-cache-write-p95', statisticsP95.cacheWriteMs <= budgets.statistics100k.cacheWriteP95Ms),
  check('statistics-cache-read-p95', statisticsP95.cacheReadMs <= budgets.statistics100k.cacheReadP95Ms),
  check('statistics-hydrate-p95', statisticsP95.hydrateMs <= budgets.statistics100k.hydrateP95Ms),
  check('statistics-rss-p95', statisticsP95.rssDeltaMb <= budgets.statistics100k.rssDeltaP95MiB),
  ...Object.entries(bundle).map(([name, value]) => check(`bundle-${name}`, value <= budgets.bundles[name])),
]

const report = {
  schemaVersion: 1,
  createdAt: new Date().toISOString(),
  status: checks.every((item) => item.status === 'passed') ? 'passed' : 'failed',
  version: manifest.version,
  gitCommit,
  machine: {
    platform: platform(),
    release: release(),
    architecture: process.arch,
    node: process.version,
    cpu: cpus()[0]?.model ?? 'unknown',
    logicalCpuCount: cpus().length,
    totalMemoryBytes: totalmem(),
  },
  conditions: {
    statisticsSamples: statisticsRuns.length,
    packageInput: 'fresh npm run package + release:verify',
  },
  budgets,
  checks,
  results: {
    statistics100kP95: statisticsP95,
    bundle,
  },
}
await writeFile(resolve(dist, 'performance-evidence.json'), `${JSON.stringify(report, null, 2)}\n`)
if (report.status !== 'passed') {
  throw new Error(`Release performance verification failed: ${checks.filter((item) => item.status === 'failed').map((item) => item.id).join(', ')}`)
}
console.log(`Release performance verification passed for ${manifest.version}: 100,000-commit statistics and bundle budgets.`)

function runJson(script) {
  return JSON.parse(run(process.execPath, [tsx, resolve(root, script)]).stdout)
}

function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, shell: false })
  if (result.status !== 0 || result.error) throw new Error(result.stderr || result.stdout || result.error?.message || `Command failed: ${command}`)
  return result
}

function aggregateP95(samples, keys) {
  return Object.fromEntries(keys.map((key) => [key, percentile(samples.map((sample) => sample[key]), 0.95)]))
}

function percentile(values, quantile) {
  const sorted = [...values].sort((left, right) => left - right)
  return sorted[Math.max(0, Math.ceil(sorted.length * quantile) - 1)] ?? 0
}

async function javascriptSizes(directory) {
  const result = []
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = resolve(directory, entry.name)
    if (entry.isDirectory()) result.push(...await javascriptSizes(path))
    else if (entry.name.endsWith('.js')) result.push({ path, bytes: (await stat(path)).size })
  }
  assert(result.length > 0, 'Webview JavaScript bundle inventory is empty.')
  return result
}

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

function check(id, passed) {
  return { id, status: passed ? 'passed' : 'failed' }
}
