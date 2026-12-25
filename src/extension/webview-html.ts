import * as vscode from 'vscode'
import type { AppLocale } from '@cellaxon/devpulse-dashboard-contract'
import { createContentSecurityPolicy, createNonce } from './webview-security'

export function createWebviewHtml(
  webview: vscode.Webview,
  extensionUri: vscode.Uri,
  locale: AppLocale = 'en',
  captureScene?: string,
): string {
  const nonce = createNonce()
  const contentSecurityPolicy = createContentSecurityPolicy(webview.cspSource, nonce)
  const webviewRoot = vscode.Uri.joinPath(extensionUri, 'dist', 'webview')
  const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(webviewRoot, 'index.js'))
  const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(webviewRoot, 'index.css'))

  return `<!doctype html>
<html lang="${locale}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta http-equiv="Content-Security-Policy" content="${contentSecurityPolicy}" />
    <link rel="stylesheet" href="${styleUri}" />
    <title>DevPulse</title>
  </head>
  <body data-devpulse-surface="repository-statistics"${captureScene && /^[a-z-]{1,32}$/u.test(captureScene) ? ` data-capture-scene="${captureScene}"` : ''}>
    <div id="root"></div>
    <script type="module" nonce="${nonce}" src="${scriptUri}"></script>
  </body>
</html>`
}
