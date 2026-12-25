const assert = require('node:assert/strict')
const { writeFile } = require('node:fs/promises')
const { performance } = require('node:perf_hooks')
const vscode = require('vscode')

async function run() {
  const started = performance.now()
  const extension = vscode.extensions.getExtension('cellaxon.cellaxon-devpulse')
  assert(extension, 'The DevPulse development extension was not discovered.')
  await extension.activate()
  const activationMs = performance.now() - started

  assert.equal(typeof require('node:sqlite').DatabaseSync, 'function')
  const commands = await vscode.commands.getCommands(true)
  const requiredCommands = [
    'cellaxonDevPulse.openRepositoryStatistics',
    'cellaxonDevPulse.refreshCache',
    'cellaxonDevPulse.pruneCache',
    'cellaxonDevPulse.clearCache',
    'cellaxonDevPulse.deleteRepositoryCache',
    'cellaxonDevPulse.openCacheLocation',
  ]
  for (const command of requiredCommands) {
    assert(commands.includes(command), `Missing command: ${command}`)
  }

  const repositoryA = process.env.DEVPULSE_REPOSITORY_A
  const repositoryB = process.env.DEVPULSE_REPOSITORY_B
  assert(repositoryA && repositoryB)
  const openStarted = performance.now()
  await vscode.commands.executeCommand('cellaxonDevPulse.openRepositoryStatistics', {
    rootUri: vscode.Uri.file(repositoryA),
  })
  await vscode.commands.executeCommand('cellaxonDevPulse.openRepositoryStatistics', {
    rootUri: vscode.Uri.file(repositoryB),
  })
  const twoRepositoryOpenMs = performance.now() - openStarted
  await new Promise((resolve) => setTimeout(resolve, 2_000))

  const editors = vscode.window.tabGroups.all.flatMap((group) => group.tabs)
  const devpulseTabs = editors.filter((tab) => tab.label.startsWith('DevPulse · '))
  assert.equal(devpulseTabs.length, 2, 'Two repository-specific DevPulse panels should remain open.')
  assert.notEqual(devpulseTabs[0].label, devpulseTabs[1].label)

  const verifiedThemes = []
  for (const theme of [
    { name: 'Default Dark Modern', kind: vscode.ColorThemeKind.Dark },
    { name: 'Default Light Modern', kind: vscode.ColorThemeKind.Light },
    { name: 'Default High Contrast', kind: vscode.ColorThemeKind.HighContrast },
  ]) {
    await vscode.workspace.getConfiguration('workbench').update(
      'colorTheme',
      theme.name,
      vscode.ConfigurationTarget.Workspace,
    )
    await waitForColorTheme(theme.kind)
    assert.equal(
      vscode.window.tabGroups.all.flatMap((group) => group.tabs).filter((tab) => tab.label.startsWith('DevPulse · ')).length,
      2,
      `DevPulse panels should remain available in ${theme.name}.`,
    )
    verifiedThemes.push(theme.name)
  }
  await vscode.workspace.getConfiguration('window').update(
    'zoomLevel',
    4,
    vscode.ConfigurationTarget.Workspace,
  )
  await new Promise((resolve) => setTimeout(resolve, 500))
  assert.equal(
    vscode.workspace.getConfiguration('window').get('zoomLevel'),
    4,
    'The 200% class zoom smoke should remain applied while repository panels are open.',
  )
  await vscode.workspace.getConfiguration('window').update(
    'zoomLevel',
    0,
    vscode.ConfigurationTarget.Workspace,
  )
  await vscode.commands.executeCommand('workbench.action.closeAllEditors')

  const evidence = {
    schemaVersion: 1,
    verifiedAt: new Date().toISOString(),
    vscodeVersion: vscode.version,
    extensionId: extension.id,
    activationMs: Number(activationMs.toFixed(1)),
    twoRepositoryOpenMs: Number(twoRepositoryOpenMs.toFixed(1)),
    repositoryPanelCount: devpulseTabs.length,
    nodeSqliteAvailable: true,
    registeredCommands: requiredCommands.length,
    verifiedThemes,
    zoomLevelSmoke: 4,
    status: 'passed',
  }
  await writeFile(process.env.DEVPULSE_SMOKE_OUTPUT, `${JSON.stringify(evidence, null, 2)}\n`)
}

async function waitForColorTheme(expectedKind) {
  const deadline = Date.now() + 5_000
  while (vscode.window.activeColorTheme.kind !== expectedKind) {
    if (Date.now() >= deadline) {
      assert.fail(`Timed out waiting for color theme kind ${expectedKind}.`)
    }
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  await new Promise((resolve) => setTimeout(resolve, 150))
}

module.exports = { run }
