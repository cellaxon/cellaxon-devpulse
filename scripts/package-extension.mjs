import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

const root = resolve(import.meta.dirname, '..')
const manifest = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'))
const vsce = resolve(root, 'node_modules', '@vscode', 'vsce', 'vsce')
const output = resolve(root, 'dist', `${manifest.name}-${manifest.version}.vsix`)
const result = spawnSync(process.execPath, [vsce, 'package', '--out', output], {
  cwd: root,
  encoding: 'utf8',
  shell: false,
  stdio: 'inherit',
})
if (result.error) throw result.error
if (result.status !== 0) throw new Error(`vsce package exited with status ${result.status}.`)
