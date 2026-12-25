import { spawnSync } from 'node:child_process'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { runTests } from '@vscode/test-electron'

const root = resolve(import.meta.dirname, '..')
const fixture = await mkdtemp(join(tmpdir(), 'devpulse-extension-host-'))
const repositoryA = join(fixture, 'repository-a')
const repositoryB = join(fixture, 'repository-b')
const workspace = join(fixture, 'devpulse-smoke.code-workspace')
const evidencePath = resolve(root, 'dist', 'extension-host-smoke.json')

try {
  await rm(evidencePath, { force: true })
  await createRepository(repositoryA, 'Alpha')
  await createRepository(repositoryB, 'Beta')
  await writeFile(
    workspace,
    `${JSON.stringify({ folders: [{ path: repositoryA }, { path: repositoryB }] }, null, 2)}\n`,
  )
  const executable = findCodeExecutable()
  await runTests({
    vscodeExecutablePath: executable,
    extensionDevelopmentPath: root,
    extensionTestsPath: resolve(root, 'test', 'integration', 'extension-host', 'index.cjs'),
    extensionTestsEnv: {
      DEVPULSE_REPOSITORY_A: repositoryA,
      DEVPULSE_REPOSITORY_B: repositoryB,
      DEVPULSE_SMOKE_OUTPUT: evidencePath,
    },
    launchArgs: [workspace],
  })
} finally {
  await rm(fixture, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
}

async function createRepository(directory, label) {
  await mkdir(directory, { recursive: true })
  run('git', ['init', '--initial-branch=main'], directory)
  run('git', ['config', 'user.name', `${label} Author`], directory)
  run('git', ['config', 'user.email', `${label.toLocaleLowerCase('en-US')}@example.test`], directory)
  await writeFile(join(directory, 'README.md'), `# ${label}\n`)
  run('git', ['add', 'README.md'], directory)
  run('git', ['commit', '-m', `${label} initial commit`], directory)
}

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8', shell: false })
  if (result.status !== 0) throw new Error(result.stderr || result.stdout || `${command} failed.`)
}

function findCodeExecutable() {
  if (process.env.VSCODE_EXECUTABLE_PATH) return resolve(process.env.VSCODE_EXECUTABLE_PATH)
  if (process.platform === 'win32') {
    const local = process.env.LOCALAPPDATA
    if (local) return join(local, 'Programs', 'Microsoft VS Code', 'Code.exe')
  }
  const result = spawnSync(process.platform === 'win32' ? 'where.exe' : 'which', ['code'], {
    encoding: 'utf8',
    shell: false,
  })
  const first = result.stdout?.split(/\r?\n/u).find(Boolean)
  if (result.status === 0 && first) return first.trim()
  throw new Error('VS Code executable was not found. Set VSCODE_EXECUTABLE_PATH.')
}
