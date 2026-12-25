import { existsSync, readFileSync } from 'node:fs'
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { runTests } from '@vscode/test-electron'

const root = resolve(import.meta.dirname, '..')
const manifest = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'))
const extensionId = `${manifest.publisher}.${manifest.name}`
const vsixPath = resolve(root, 'dist', `${manifest.name}-${manifest.version}.vsix`)
const evidencePath = resolve(root, 'dist', 'smoke-evidence.json')
await stat(vsixPath)
await rm(evidencePath, { force: true })

const code = findCodeCli()
const profileRoot = await mkdtemp(join(tmpdir(), 'devpulse-vsix-smoke-'))
const userDataDir = join(profileRoot, 'user-data')
const extensionsDir = join(profileRoot, 'extensions')
const harnessDir = join(profileRoot, 'fresh-vsix-harness')
const hostEvidencePath = join(profileRoot, 'fresh-vsix-host.json')

try {
  runCode([
    '--user-data-dir',
    userDataDir,
    '--extensions-dir',
    extensionsDir,
    '--install-extension',
    vsixPath,
    '--force',
  ])
  const listed = runCode([
    '--user-data-dir',
    userDataDir,
    '--extensions-dir',
    extensionsDir,
    '--list-extensions',
    '--show-versions',
  ])
  const expected = `${extensionId}@${manifest.version}`.toLocaleLowerCase('en-US')
  if (!listed.toLocaleLowerCase('en-US').split(/\r?\n/u).includes(expected)) {
    throw new Error(`Fresh profile does not list ${expected}. Output: ${listed}`)
  }

  const installation = join(extensionsDir, `${extensionId}-${manifest.version}`)
  for (const path of [
    'package.json',
    'THIRD-PARTY-NOTICES.txt',
    'resources/icon.png',
    'dist/extension/extension.cjs',
    'dist/webview/index.js',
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
  ]) {
    await stat(join(installation, path))
  }

  await createFreshVsixHarness(harnessDir)
  await runTests({
    vscodeExecutablePath: code.executable,
    extensionDevelopmentPath: harnessDir,
    extensionTestsPath: join(harnessDir, 'index.cjs'),
    extensionTestsEnv: {
      DEVPULSE_FRESH_EXTENSION_ID: extensionId,
      DEVPULSE_FRESH_EXTENSION_VERSION: manifest.version,
      DEVPULSE_FRESH_HOST_EVIDENCE: hostEvidencePath,
    },
    launchArgs: [
      '--user-data-dir', userDataDir,
      '--extensions-dir', extensionsDir,
      '--disable-workspace-trust',
    ],
  })
  const hostEvidence = JSON.parse(await readFile(hostEvidencePath, 'utf8'))

  const evidence = {
    schemaVersion: 1,
    verifiedAt: new Date().toISOString(),
    codeExecutable: code.executable,
    extensionId,
    version: manifest.version,
    installedExtensionFolder: basename(installation),
    profileWasIsolated: true,
    profileWasRemoved: true,
    requiredAssets: 'present',
    agentActivityRemoved: hostEvidence.agentActivityRemoved === true,
    workbenchZoomLevel: hostEvidence.workbenchZoomLevel,
    status: 'passed',
  }
  await writeFile(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`)
  console.log(`Fresh VSIX install passed for ${expected}.`)
} finally {
  await rm(profileRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
}

async function createFreshVsixHarness(directory) {
  await mkdir(directory, { recursive: true })
  await writeFile(join(directory, 'package.json'), `${JSON.stringify({
    name: 'devpulse-fresh-vsix-harness',
    displayName: 'DevPulse Fresh VSIX Harness',
    version: '0.0.0',
    private: true,
    engines: { vscode: '^1.106.0' },
    main: './extension.cjs',
    activationEvents: ['*'],
  }, null, 2)}\n`)
  await writeFile(join(directory, 'extension.cjs'), 'exports.activate = function activate() {}\n')
  await writeFile(join(directory, 'index.cjs'), `
const assert = require('node:assert/strict')
const { writeFile } = require('node:fs/promises')
const vscode = require('vscode')

exports.run = async function run() {
  const extensionId = process.env.DEVPULSE_FRESH_EXTENSION_ID
  const expectedVersion = process.env.DEVPULSE_FRESH_EXTENSION_VERSION
  const evidencePath = process.env.DEVPULSE_FRESH_HOST_EVIDENCE
  const extension = vscode.extensions.getExtension(extensionId)
  assert.ok(extension, 'Freshly installed DevPulse extension was not discovered by the Extension Host.')
  assert.equal(extension.packageJSON.version, expectedVersion)
  assert.equal(extension.packageJSON.contributes?.viewsContainers, undefined, 'Removed Activity Bar container is still contributed.')
  assert.ok(
    (extension.packageJSON.contributes?.commands ?? []).every((entry) => !/Agent/u.test(entry.command)),
    'Removed agent activity commands are still contributed.',
  )
  await extension.activate()
  const commands = await vscode.commands.getCommands(true)
  assert.ok(commands.includes('cellaxonDevPulse.openRepositoryStatistics'), 'Missing command: cellaxonDevPulse.openRepositoryStatistics')
  await vscode.workspace.getConfiguration('window').update('zoomLevel', 4, vscode.ConfigurationTarget.Global)
  assert.equal(vscode.workspace.getConfiguration('window').get('zoomLevel'), 4)
  await writeFile(evidencePath, JSON.stringify({ agentActivityRemoved: true, workbenchZoomLevel: 4 }, null, 2))
}

`)
}

function runCode(args) {
  const result = spawnSync(code.executable, [...code.prefixArgs, ...args], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, ...code.env },
    shell: false,
    timeout: 120_000,
  })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(result.stderr || result.stdout || `VS Code exited ${result.status}.`)
  return result.stdout.trim()
}

function findCodeCli() {
  if (process.env.VSCODE_CLI) return normalizeCodeCli(resolve(process.env.VSCODE_CLI))
  const locator = process.platform === 'win32' ? ['where.exe', ['code.cmd', 'code']] : ['which', ['code']]
  for (const candidate of locator[1]) {
    const result = spawnSync(locator[0], [candidate], { encoding: 'utf8', shell: false })
    const first = result.stdout?.split(/\r?\n/u).find(Boolean)
    if (result.status === 0 && first) return normalizeCodeCli(first.trim())
  }
  throw new Error('VS Code CLI was not found. Set VSCODE_CLI to the code/code.cmd path.')
}

function normalizeCodeCli(candidate) {
  if (process.platform !== 'win32' || !candidate.toLocaleLowerCase('en-US').endsWith('.cmd')) {
    return { executable: candidate, prefixArgs: [], env: {} }
  }
  const launcher = readFileSync(candidate, 'utf8')
  const match = launcher.match(/"%~dp0\.\.\\Code\.exe"\s+"%~dp0\.\.\\([^"\r\n]*?cli\.js)"/iu)
  if (!match?.[1]) throw new Error(`Could not resolve Code.exe CLI entry from ${candidate}.`)
  const installRoot = resolve(dirname(candidate), '..')
  const executable = join(installRoot, 'Code.exe')
  const cliEntry = resolve(installRoot, match[1])
  if (!existsSync(executable) || !existsSync(cliEntry)) {
    throw new Error(`VS Code CLI assets referenced by ${candidate} do not exist.`)
  }
  return {
    executable,
    prefixArgs: [cliEntry],
    env: { ELECTRON_RUN_AS_NODE: '1', VSCODE_DEV: '' },
  }
}
