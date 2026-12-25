// Wakes DevPulse in the guide-capture profile. DevPulse has no startup activation,
// so this runs a harmless DevPulse command; DevPulse then reads DEVPULSE_CAPTURE_SCENE.
const vscode = require('vscode')

exports.activate = async function activate() {
  if (!process.env.DEVPULSE_CAPTURE_SCENE) return
  await vscode.commands.executeCommand('cellaxonDevPulse.refreshCache')
}
