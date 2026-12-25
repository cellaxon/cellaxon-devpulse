import { readFile } from 'node:fs/promises'
import type { DashboardState, ExportChartSnapshot } from '@cellaxon/devpulse-dashboard-contract'
import * as vscode from 'vscode'
import {
  createCsvReport,
  createMarkdownReport,
  createPdfReport,
  suggestReportFileName,
  validateChartSnapshots,
} from './report-export'
import { localize } from './localization'
import { selectReportFont } from './report-font'

export type ExportFormat = 'markdown' | 'csv' | 'pdf'

export interface ExportOutcome {
  readonly cancelled: boolean
  readonly fileName?: string
}

export class ExportService {
  readonly #cjkFontUri: vscode.Uri
  readonly #primaryFontUri: vscode.Uri

  constructor(extensionUri: vscode.Uri) {
    this.#cjkFontUri = vscode.Uri.joinPath(extensionUri, 'dist', 'assets', 'fonts', 'DevPulseCJK-Regular.otf')
    this.#primaryFontUri = vscode.Uri.joinPath(extensionUri, 'dist', 'assets', 'fonts', 'PretendardGOV-Regular.ttf')
  }

  async save(
    format: ExportFormat,
    state: DashboardState,
    charts: readonly ExportChartSnapshot[],
  ): Promise<ExportOutcome> {
    const extension = format === 'markdown' ? 'md' : format
    const target = await vscode.window.showSaveDialog({
      saveLabel: localize('Save DevPulse Report'),
      defaultUri: vscode.Uri.joinPath(vscode.Uri.file(state.repository.rootPath), suggestReportFileName(state, extension)),
      filters: format === 'markdown'
        ? { Markdown: ['md'] }
        : format === 'csv'
          ? { CSV: ['csv'] }
          : { PDF: ['pdf'] },
    })
    if (!target) return { cancelled: true }

    let bytes: Uint8Array
    if (format === 'markdown') {
      bytes = new TextEncoder().encode(createMarkdownReport(state))
    } else if (format === 'csv') {
      bytes = new TextEncoder().encode(createCsvReport(state))
    } else {
      const safeCharts = validateChartSnapshots(charts)
      const fontUri = selectReportFont(state) === 'cjk'
        ? this.#cjkFontUri
        : this.#primaryFontUri
      const fontBytes = await readFile(fontUri.fsPath)
      bytes = await createPdfReport(state, safeCharts, fontBytes)
    }
    await vscode.workspace.fs.writeFile(target, bytes)
    return { cancelled: false, fileName: target.fsPath }
  }
}
