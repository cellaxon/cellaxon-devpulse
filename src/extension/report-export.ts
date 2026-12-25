import fontkit from '@pdf-lib/fontkit'
import { createResultDisplayLabels } from '@cellaxon/devpulse-dashboard-contract'
import type { DashboardState, ExportChartSnapshot } from '@cellaxon/devpulse-dashboard-contract'
import { buildWeekdayHourMatrix, summarizeBreakdown } from '@cellaxon/devpulse-statistics-core'
import type { BreakdownItem, StatisticsMetrics, WeekdayHourMatrix } from '@cellaxon/devpulse-statistics-core'
import { PDFDocument, rgb } from 'pdf-lib'
import type { PDFFont, PDFPage } from 'pdf-lib'
import { reportI18n } from './report-i18n'
import type { ReportI18n } from './report-i18n'
import { LocalizedError } from './localized-error'

const maxChartCount = 4
const maxChartBytes = 8 * 1024 * 1024
const maxTotalChartBytes = 32 * 1024 * 1024
const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const pageSize: [number, number] = [841.89, 595.28]
const margin = 34

export function createMarkdownReport(state: DashboardState): string {
  const i18n = reportI18n(state)
  const lines = [
    `# DevPulse · ${escapeMarkdown(state.repository.displayName)}`,
    '',
    `- ${i18n.t('Generated')}: ${state.result.generatedAt}`,
    `- ${i18n.t('Analysis range')}: ${state.settings.from} ~ ${state.settings.to}`,
    `- ${i18n.t('Time zone')}: ${state.settings.timeZone}`,
    `- ${i18n.t('Branch')}: ${state.repository.branch}`,
    `- HEAD: \`${state.repository.head}\``,
    `- ${i18n.t('Mode/unit')}: ${i18n.mode(state.result.query.mode)} / ${i18n.grain(state.result.query.grain)}`,
    `- ${i18n.t('Merge')}: ${i18n.t(state.settings.includeMerges ? 'Included' : 'Excluded')}`,
    `- ${i18n.t('Data source')}: ${i18n.t(state.analysis.source === 'cache' ? 'Local cache' : 'Git reanalysis')}`,
    ...(excludePatterns(state).length > 0
      ? [`- ${i18n.t('Line and file statistics exclude')}: ${excludePatterns(state).map((pattern) => `\`${pattern.replaceAll('`', '')}\``).join(', ')}`]
      : []),
    '',
    `> ${i18n.t('Git activity is not a measure of working time, quality, or productivity.')}`,
    '',
    `## ${i18n.t('Summary')}`,
    '',
    `| ${i18n.t('Contributor')} | ${i18n.t('Commits')} | ${i18n.t('Activity days')} | ${i18n.t('File changes')} | ${i18n.t('Unique files')} | ${i18n.t('Additions')} | ${i18n.t('Deletions')} |`,
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: |',
  ]
  for (const summary of summaries(state, i18n)) {
    lines.push(`| ${escapeMarkdown(summary.name)} | ${summary.metrics.commits} | ${summary.activityDays} | ${summary.metrics.fileChanges} | ${summary.metrics.uniqueFiles} | ${summary.metrics.additions} | ${summary.metrics.deletions} |`)
  }
  const directoryLabel = (key: string) => key ? markdownCode(key) : i18n.t('(repository root)')
  lines.push(
    '',
    `## ${i18n.t('Changes by language and directory')}`,
    '',
    `> ${i18n.t('Commits counts every commit that touched the item. One commit can touch several items, so these counts do not add up to the total.')}`,
    ...breakdownTable(state.result.breakdown.language, i18n, i18n.t('Language'), (key) => escapeMarkdown(key || i18n.t('Other languages'))),
    ...breakdownTable(state.result.breakdown.directory1, i18n, i18n.t('Directory (top level)'), directoryLabel),
    ...breakdownTable(state.result.breakdown.directory2, i18n, i18n.t('Directory (two levels)'), directoryLabel),
  )
  lines.push(
    '',
    `## ${i18n.t('Detailed statistics')}`,
    '',
    `| ${i18n.t('Period')} | ${i18n.t('Contributor')} | ${i18n.t('Commits')} | ${i18n.t('File changes')} | ${i18n.t('Unique files')} | ${i18n.t('Additions')} | ${i18n.t('Deletions')} |`,
    '| --- | --- | ---: | ---: | ---: | ---: | ---: |',
  )
  const authorById = createResultDisplayLabels(state.authors, state.result)
  for (const row of state.result.rows) {
    lines.push(`| ${escapeMarkdown(row.bucketLabel)} | ${escapeMarkdown(row.authorId ? authorById.get(row.authorId) ?? i18n.t('Unknown') : i18n.t('Overall'))} | ${row.metrics.commits} | ${row.metrics.fileChanges} | ${row.metrics.uniqueFiles} | ${row.metrics.additions} | ${row.metrics.deletions} |`)
  }
  return `${lines.join('\n')}\n`
}

export function createCsvReport(state: DashboardState): string {
  const i18n = reportI18n(state)
  const authorById = createResultDisplayLabels(state.authors, state.result)
  const authorLabel = (authorId: string | null) => authorId ? authorById.get(authorId) ?? i18n.t('Unknown') : i18n.t('Overall')
  // Each item has one row for the selection and, when contributors are selected, one row per contributor or group.
  const selectionLabel = i18n.t(state.result.query.mode === 'compare' ? 'Total' : 'Overall')
  const breakdownRows = (items: readonly BreakdownItem[], label: (key: string) => readonly (string | number)[]) =>
    items.flatMap((item) => [
      ...(state.result.query.mode === 'individual' ? [] : [[...label(item.key), selectionLabel, ...breakdownValues(item.metrics)]]),
      ...item.series.map((own) => [...label(item.key), authorLabel(own.authorId), ...breakdownValues(own.metrics)]),
    ])
  const rows = [
    ['repository', state.repository.displayName],
    ['branch', state.repository.branch],
    ['head', state.repository.head],
    ['from', state.settings.from],
    ['to', state.settings.to],
    ['timezone', state.settings.timeZone],
    ['mode', state.result.query.mode],
    ['grain', state.result.query.grain],
    ['exclude_patterns', excludePatterns(state).join(';')],
    [],
    ['detail_rows'],
    ['bucket', 'author_or_group', 'commits', 'file_changes', 'unique_files', 'additions', 'deletions'],
    ...state.result.rows.map((row) => [
      row.bucketLabel,
      authorLabel(row.authorId),
      row.metrics.commits,
      row.metrics.fileChanges,
      row.metrics.uniqueFiles,
      row.metrics.additions,
      row.metrics.deletions,
    ]),
    [],
    ['commit_distribution_by_hour'],
    ['hour', 'author_or_group', 'commits'],
    ...state.result.commitDistribution.byHour.map((row) => [
      row.bucketKey,
      authorLabel(row.authorId),
      row.commits,
    ]),
    [],
    ['commit_distribution_by_weekday'],
    ['weekday_iso', 'weekday', 'author_or_group', 'commits'],
    ...state.result.commitDistribution.byWeekday.map((row) => [
      row.bucketKey,
      i18n.weekday(row.bucketKey),
      authorLabel(row.authorId),
      row.commits,
    ]),
    [],
    ['commit_distribution_by_weekday_hour'],
    ['weekday_iso', 'weekday', 'hour', 'author_or_group', 'commits'],
    ...state.result.commitDistribution.byWeekdayHour.map((row) => [
      row.weekday,
      i18n.weekday(row.weekday),
      String(row.hour).padStart(2, '0'),
      authorLabel(row.authorId),
      row.commits,
    ]),
    [],
    ['breakdown_by_language'],
    ['language', 'author_or_group', ...breakdownColumns],
    ...breakdownRows(state.result.breakdown.language, (key) => [key || i18n.t('Other languages')]),
    [],
    ['breakdown_by_directory'],
    ['depth', 'directory', 'author_or_group', ...breakdownColumns],
    ...breakdownRows(state.result.breakdown.directory1, (key) => [1, key || i18n.t('(repository root)')]),
    ...breakdownRows(state.result.breakdown.directory2, (key) => [2, key || i18n.t('(repository root)')]),
  ]
  return `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`
}

// Commits touching several items appear in each of them, so the column name says it is not a share of the total.
const breakdownColumns = ['commits_touching_item', 'file_changes', 'unique_files', 'additions', 'deletions'] as const

function breakdownValues(metrics: StatisticsMetrics): readonly number[] {
  return [metrics.commits, metrics.fileChanges, metrics.uniqueFiles, metrics.additions, metrics.deletions]
}

function breakdownTable(
  items: readonly BreakdownItem[],
  i18n: ReportI18n,
  heading: string,
  label: (key: string) => string,
): readonly string[] {
  if (items.length === 0) return ['', `### ${heading}`, '', i18n.t('No file changes in this period.')]
  const { top, rest } = summarizeBreakdown(items)
  return [
    '',
    `### ${heading}`,
    '',
    `| ${i18n.t('Item')} | ${i18n.t('Commits')} | ${i18n.t('File changes')} | ${i18n.t('Unique files')} | ${i18n.t('Additions')} | ${i18n.t('Deletions')} |`,
    '| --- | ---: | ---: | ---: | ---: | ---: |',
    ...top.map((item) => `| ${label(item.key)} | ${breakdownValues(item.metrics).join(' | ')} |`),
    ...(rest
      ? [`| ${i18n.t('{count} more', { count: rest.count })} | – | ${rest.metrics.fileChanges} | ${rest.metrics.uniqueFiles} | ${rest.metrics.additions} | ${rest.metrics.deletions} |`]
      : []),
  ]
}

export async function createPdfReport(
  state: DashboardState,
  charts: readonly ExportChartSnapshot[],
  fontBytes: Uint8Array,
): Promise<Uint8Array> {
  const safeCharts = validateChartSnapshots(charts)
  const pdf = await PDFDocument.create()
  pdf.registerFontkit(fontkit)
  // pdf-lib/fontkit subsets render with missing glyphs in PDFium and MuPDF for
  // the bundled Pretendard GOV and Noto Sans CJK fonts. Full embedding keeps
  // the font program valid across viewers; PDF streams still compress it.
  const font = await pdf.embedFont(fontBytes, { subset: false })
  const i18n = reportI18n(state)
  pdf.setTitle(`DevPulse · ${state.repository.displayName}`)
  pdf.setAuthor('CELLAXON DevPulse')
  pdf.setSubject(i18n.t('Git activity statistics summary'))
  pdf.setCreator('CELLAXON DevPulse')

  await drawSummaryPage(pdf, pdf.addPage(pageSize), state, safeCharts, font)
  drawWeekdayHourPage(pdf.addPage(pageSize), state, font)
  return pdf.save()
}

export function validateChartSnapshots(value: readonly ExportChartSnapshot[]): readonly ExportChartSnapshot[] {
  if (value.length > maxChartCount) throw new LocalizedError('PDF chart count exceeds {count}.', { count: maxChartCount })
  let totalBytes = 0
  const chartIds = new Set<string>()
  for (const chart of value) {
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(chart.id)) throw new LocalizedError('PDF chart id is invalid.')
    if (chartIds.has(chart.id)) throw new LocalizedError('PDF chart ids must be unique.')
    chartIds.add(chart.id)
    if (chart.title.length === 0 || chart.title.length > 200) throw new LocalizedError('PDF chart title is invalid.')
    if (chart.mimeType !== 'image/png') throw new LocalizedError('Only PNG chart snapshots are accepted.')
    if (!Number.isInteger(chart.width) || chart.width < 100 || chart.width > 4096) throw new LocalizedError('PDF chart width is invalid.')
    if (!Number.isInteger(chart.height) || chart.height < 80 || chart.height > 4096) throw new LocalizedError('PDF chart height is invalid.')
    if (chart.dataBase64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(chart.dataBase64)) {
      throw new LocalizedError('PDF chart data is not valid base64.')
    }
    const bytes = Buffer.from(chart.dataBase64, 'base64')
    if (bytes.length > maxChartBytes) throw new LocalizedError('A PDF chart snapshot exceeds 8 MiB.')
    if (bytes.length < pngSignature.length || !bytes.subarray(0, pngSignature.length).equals(pngSignature)) {
      throw new LocalizedError('PDF chart data does not have a PNG signature.')
    }
    totalBytes += bytes.length
  }
  if (totalBytes > maxTotalChartBytes) throw new LocalizedError('PDF chart snapshots exceed the {size} MiB total limit.', { size: maxTotalChartBytes / 1024 / 1024 })
  return value
}

export function suggestReportFileName(state: DashboardState, extension: 'md' | 'csv' | 'pdf'): string {
  const repository = state.repository.displayName.replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^-+|-+$/g, '') || 'repository'
  const date = state.settings.to.slice(0, 10).replaceAll('-', '')
  return `devpulse-${repository}-${date}.${extension}`
}

async function drawSummaryPage(
  pdf: PDFDocument,
  page: PDFPage,
  state: DashboardState,
  charts: readonly ExportChartSnapshot[],
  font: PDFFont,
): Promise<void> {
  const i18n = reportI18n(state)
  const { width, height } = page.getSize()
  page.drawText('DevPulse', { x: margin, y: height - 41, size: 22, font, color: rgb(0.18, 0.49, 0.91) })
  page.drawText(fitText(font, state.repository.displayName, 14, 350), { x: 145, y: height - 38, size: 14, font })
  const reportTitle = i18n.t('Git activity statistics summary')
  page.drawText(reportTitle, { x: width - margin - font.widthOfTextAtSize(reportTitle, 10), y: height - 37, size: 10, font, color: rgb(0.3, 0.3, 0.33) })

  const metadata = [
    `${i18n.t('Period')}  ${localDate(state.settings.from, state.settings.timeZone)} ~ ${localDate(state.settings.to, state.settings.timeZone)}  ·  ${state.settings.timeZone}`,
    `${i18n.t('Conditions')}  ${i18n.mode(state.result.query.mode)} · ${i18n.grain(state.result.query.grain)} · ${state.settings.revision} · ${i18n.t('Merge')} ${i18n.t(state.settings.includeMerges ? 'Included' : 'Excluded')}  ·  ${state.repository.branch} @ ${state.repository.head.slice(0, 12)}`,
    ...(excludePatterns(state).length > 0
      ? [`${i18n.t('Line and file statistics exclude')}  ${excludePatterns(state).join(', ')}`]
      : []),
  ]
  metadata.forEach((line, index) => page.drawText(fitText(font, line, 8.5, width - margin * 2), {
    x: margin, y: height - 61 - index * 14, size: 8.5, font, color: rgb(0.35, 0.35, 0.38),
  }))

  const summary = state.result.summary
  const metrics: readonly [string, number, ReturnType<typeof rgb>][] = [
    [i18n.t('Commits'), summary.commits, rgb(0.18, 0.49, 0.91)],
    [i18n.t('Activity days'), summary.activityDays, rgb(0.34, 0.45, 0.62)],
    [i18n.t('File changes'), summary.fileChanges, rgb(0.34, 0.45, 0.62)],
    [i18n.t('Unique files'), summary.uniqueFiles, rgb(0.34, 0.45, 0.62)],
    [i18n.t('Added lines'), summary.additions, rgb(0.08, 0.48, 0.25)],
    [i18n.t('Deleted lines'), summary.deletions, rgb(0.75, 0.18, 0.16)],
  ]
  const cardGap = 7
  const cardWidth = (width - margin * 2 - cardGap * (metrics.length - 1)) / metrics.length
  metrics.forEach(([label, value, color], index) => {
    const x = margin + index * (cardWidth + cardGap)
    page.drawRectangle({ x, y: 443, width: cardWidth, height: 43, color: rgb(0.955, 0.965, 0.98), borderColor: rgb(0.84, 0.86, 0.9), borderWidth: 0.6 })
    page.drawText(label, { x: x + 9, y: 468, size: 7.7, font, color: rgb(0.35, 0.35, 0.38) })
    page.drawText(i18n.number(value), { x: x + 9, y: 450, size: 13, font, color })
  })

  const selected = summaries(state, i18n).map((entry) => entry.name)
  const selectedText = selected.length === 0 ? i18n.t('Overall') : selected.join(', ')
  page.drawText(fitText(font, `${i18n.t('Target')}  ${selectedText}`, 8.2, 530), { x: margin, y: 427, size: 8.2, font, color: rgb(0.24, 0.24, 0.27) })
  const csvNote = i18n.t('See CSV export for detailed data')
  page.drawText(csvNote, { x: width - margin - font.widthOfTextAtSize(csvNote, 8), y: 427, size: 8, font, color: rgb(0.35, 0.35, 0.38) })

  const trend = charts.find((chart) => chart.id === 'commits') ?? charts.find((chart) => chart.id.startsWith('commits-'))
  const halfWidth = (width - margin * 2 - 12) / 2
  await drawChartPanel(pdf, page, trend, font, margin, 231, halfWidth, 177, i18n.t('{grain} commit trend', { grain: i18n.grain(state.result.query.grain) }), i18n)
  if (state.result.query.mode === 'compare') {
    drawParticipantSummaryPanel(page, state, font, margin + halfWidth + 12, 231, halfWidth, 177, i18n)
  } else {
    await drawChartPanel(
      pdf, page, charts.find((chart) => chart.id === 'churn'), font,
      margin + halfWidth + 12, 231, halfWidth, 177,
      i18n.t('{grain} additions/deletions', { grain: i18n.grain(state.result.query.grain) }),
      i18n,
    )
  }

  const hourPeak = aggregateDistributionPeak(state.result.commitDistribution.byHour)
  const weekdayPeak = aggregateDistributionPeak(state.result.commitDistribution.byWeekday)
  await drawChartPanel(
    pdf, page, charts.find((chart) => chart.id === 'commit-hour-distribution'), font,
    margin, 40, halfWidth, 170,
    `${i18n.t('Hourly commit distribution')}${hourPeak ? ` · ${i18n.t('Peak {bucket} · {commits} commits', { bucket: i18n.t('{hour}:00', { hour: hourPeak.bucketKey }), commits: i18n.number(hourPeak.commits) })}` : ''}`,
    i18n,
  )
  await drawChartPanel(
    pdf, page, charts.find((chart) => chart.id === 'commit-weekday-distribution'), font,
    margin + halfWidth + 12, 40, halfWidth, 170,
    `${i18n.t('Weekday commit distribution')}${weekdayPeak ? ` · ${i18n.t('Peak {bucket} · {commits} commits', { bucket: i18n.weekday(weekdayPeak.bucketKey), commits: i18n.number(weekdayPeak.commits) })}` : ''}`,
    i18n,
  )

  page.drawLine({ start: { x: margin, y: 31 }, end: { x: width - margin, y: 31 }, thickness: 0.5, color: rgb(0.88, 0.89, 0.92) })
  page.drawText(`${i18n.t('Note')}  ${i18n.t('Git activity is not a measure of working time, quality, or productivity.')}`, { x: margin, y: 18, size: 7.5, font, color: rgb(0.34, 0.34, 0.37) })
  const source = `${i18n.t(state.analysis.source === 'cache' ? 'SQLite cache' : 'Git reanalysis')} · ${state.analysis.durationMs}ms · 1 / 2`
  page.drawText(source, { x: width - margin - font.widthOfTextAtSize(source, 7.5), y: 18, size: 7.5, font, color: rgb(0.45, 0.45, 0.48) })
}

function drawWeekdayHourPage(page: PDFPage, state: DashboardState, font: PDFFont): void {
  const i18n = reportI18n(state)
  const { width, height } = page.getSize()
  const selectedIds = state.result.query.mode === 'overall'
    ? new Set<string | null>([null])
    : new Set<string | null>(state.result.query.authorIds)
  const matrix = buildWeekdayHourMatrix(state.result.commitDistribution.byWeekdayHour, selectedIds, 1)
  const selected = summaries(state, i18n).map((entry) => entry.name)
  const selectedText = selected.length === 0 ? i18n.t('Overall') : selected.join(', ')

  page.drawText('DevPulse', { x: margin, y: height - 41, size: 22, font, color: rgb(0.18, 0.49, 0.91) })
  page.drawText(fitText(font, state.repository.displayName, 14, 350), { x: 145, y: height - 38, size: 14, font })
  const reportTitle = i18n.t('Weekday × hour commit pattern')
  page.drawText(reportTitle, { x: width - margin - font.widthOfTextAtSize(reportTitle, 10), y: height - 37, size: 10, font, color: rgb(0.3, 0.3, 0.33) })

  const metadata = [
    `${i18n.t('Period')}  ${localDate(state.settings.from, state.settings.timeZone)} ~ ${localDate(state.settings.to, state.settings.timeZone)}  ·  ${state.settings.timeZone}  ·  ${i18n.t('1-hour buckets')}`,
    `${i18n.t('Target')}  ${selectedText}  ·  ${i18n.t('Commits')} ${i18n.number(matrix.total)}`,
  ]
  metadata.forEach((line, index) => page.drawText(fitText(font, line, 8.5, width - margin * 2), {
    x: margin, y: height - 61 - index * 14, size: 8.5, font, color: rgb(0.35, 0.35, 0.38),
  }))

  drawWeekdayHourHeatmap(page, matrix, font, i18n)

  page.drawLine({ start: { x: margin, y: 31 }, end: { x: width - margin, y: 31 }, thickness: 0.5, color: rgb(0.88, 0.89, 0.92) })
  page.drawText(`${i18n.t('Note')}  ${i18n.t('Git activity is not a measure of working time, quality, or productivity.')}`, { x: margin, y: 18, size: 7.5, font, color: rgb(0.34, 0.34, 0.37) })
  const source = `${i18n.t(state.analysis.source === 'cache' ? 'SQLite cache' : 'Git reanalysis')} · ${state.analysis.durationMs}ms · 2 / 2`
  page.drawText(source, { x: width - margin - font.widthOfTextAtSize(source, 7.5), y: 18, size: 7.5, font, color: rgb(0.45, 0.45, 0.48) })
}

function drawWeekdayHourHeatmap(
  page: PDFPage,
  matrix: WeekdayHourMatrix,
  font: PDFFont,
  i18n: ReportI18n,
): void {
  const { width, height } = page.getSize()
  const labelWidth = 50
  const totalWidth = 48
  const gridX = margin + labelWidth
  const gridWidth = width - margin * 2 - labelWidth - totalWidth
  const cellWidth = gridWidth / matrix.hours.length
  const cellHeight = 38
  const totalRowHeight = 27
  const visualTopOffset = 44
  const visualBottomOffset = matrix.cells.length * cellHeight + totalRowHeight + 20
  const gridTop = height / 2 + (visualBottomOffset - visualTopOffset) / 2

  page.drawText(i18n.t('Weekday × hour commit pattern'), { x: margin, y: gridTop + 34, size: 10, font, color: rgb(0.18, 0.18, 0.21) })
  page.drawText(i18n.t('Hour'), { x: margin, y: gridTop + 10, size: 6.5, font, color: rgb(0.35, 0.35, 0.38) })
  matrix.hours.forEach((hour, column) => drawCenteredText(page, font, String(hour).padStart(2, '0'), 6, gridX + column * cellWidth, gridTop + 10, cellWidth, rgb(0.35, 0.35, 0.38)))
  drawCenteredText(page, font, i18n.t('Total'), 6, gridX + gridWidth + 4, gridTop + 10, totalWidth - 4, rgb(0.35, 0.35, 0.38))

  matrix.cells.forEach((row, rowIndex) => {
    const y = gridTop - (rowIndex + 1) * cellHeight
    page.drawText(i18n.weekday(rowIndex + 1), { x: margin, y: y + 14, size: 8, font, color: rgb(0.25, 0.25, 0.28) })
    row.forEach((value, column) => {
      const ratio = matrix.max === 0 ? 0 : Math.sqrt(value / matrix.max)
      const color = heatmapColor(ratio, value === 0)
      page.drawRectangle({
        x: gridX + column * cellWidth,
        y,
        width: cellWidth,
        height: cellHeight,
        color,
        borderColor: rgb(1, 1, 1),
        borderWidth: 0.7,
      })
      drawCenteredFittedText(
        page,
        font,
        i18n.number(value),
        6.5,
        4.2,
        gridX + column * cellWidth,
        y + 14,
        cellWidth,
        ratio > 0.58 && value > 0 ? rgb(1, 1, 1) : rgb(0.15, 0.18, 0.24),
      )
    })
    page.drawRectangle({ x: gridX + gridWidth + 4, y, width: totalWidth - 4, height: cellHeight, color: rgb(0.94, 0.95, 0.97), borderColor: rgb(1, 1, 1), borderWidth: 0.7 })
    drawCenteredFittedText(page, font, i18n.number(matrix.rowTotals[rowIndex] ?? 0), 7, 4.5, gridX + gridWidth + 4, y + 14, totalWidth - 4, rgb(0.18, 0.2, 0.25))
  })

  const totalY = gridTop - matrix.cells.length * cellHeight - totalRowHeight
  page.drawRectangle({ x: margin, y: totalY, width: labelWidth, height: totalRowHeight, color: rgb(0.9, 0.92, 0.95), borderColor: rgb(1, 1, 1), borderWidth: 0.7 })
  page.drawText(i18n.t('Total'), { x: margin, y: totalY + 9, size: 7.5, font, color: rgb(0.17, 0.19, 0.23) })
  matrix.columnTotals.forEach((value, column) => {
    page.drawRectangle({ x: gridX + column * cellWidth, y: totalY, width: cellWidth, height: totalRowHeight, color: rgb(0.9, 0.92, 0.95), borderColor: rgb(1, 1, 1), borderWidth: 0.7 })
    drawCenteredFittedText(page, font, i18n.number(value), 6.5, 4.2, gridX + column * cellWidth, totalY + 9, cellWidth, rgb(0.17, 0.19, 0.23))
  })
  page.drawRectangle({ x: gridX + gridWidth + 4, y: totalY, width: totalWidth - 4, height: totalRowHeight, color: rgb(0.84, 0.88, 0.94), borderColor: rgb(1, 1, 1), borderWidth: 0.7 })
  drawCenteredFittedText(page, font, i18n.number(matrix.total), 7, 4.5, gridX + gridWidth + 4, totalY + 9, totalWidth - 4, rgb(0.12, 0.16, 0.24))

  const legendY = totalY - 18
  page.drawText(`0`, { x: gridX, y: legendY, size: 6, font, color: rgb(0.35, 0.35, 0.38) })
  const swatchX = gridX + 13
  const swatchWidth = 13
  for (let index = 0; index < 8; index += 1) {
    page.drawRectangle({ x: swatchX + index * swatchWidth, y: legendY - 1, width: swatchWidth, height: 8, color: heatmapColor(index / 7, false) })
  }
  page.drawText(i18n.number(matrix.max), { x: swatchX + 8 * swatchWidth + 4, y: legendY, size: 6, font, color: rgb(0.35, 0.35, 0.38) })
  const total = `${i18n.t('Total')} ${i18n.number(matrix.total)}`
  page.drawText(total, { x: width - margin - font.widthOfTextAtSize(total, 7), y: legendY, size: 7, font, color: rgb(0.25, 0.25, 0.28) })
}

function heatmapColor(ratio: number, zero: boolean): ReturnType<typeof rgb> {
  if (zero) return rgb(0.95, 0.96, 0.97)
  const bounded = Math.max(0, Math.min(1, ratio))
  const start = [0.86, 0.92, 0.99] as const
  const end = [0.08, 0.32, 0.68] as const
  return rgb(
    start[0] + (end[0] - start[0]) * bounded,
    start[1] + (end[1] - start[1]) * bounded,
    start[2] + (end[2] - start[2]) * bounded,
  )
}

function drawCenteredText(
  page: PDFPage,
  font: PDFFont,
  text: string,
  size: number,
  x: number,
  y: number,
  width: number,
  color: ReturnType<typeof rgb>,
): void {
  page.drawText(text, { x: x + Math.max(1, (width - font.widthOfTextAtSize(text, size)) / 2), y, size, font, color })
}

function drawCenteredFittedText(
  page: PDFPage,
  font: PDFFont,
  text: string,
  preferredSize: number,
  minimumSize: number,
  x: number,
  y: number,
  width: number,
  color: ReturnType<typeof rgb>,
): void {
  let size = preferredSize
  while (size > minimumSize && font.widthOfTextAtSize(text, size) > width - 2) size -= 0.25
  drawCenteredText(page, font, text, size, x, y, width, color)
}

function excludePatterns(state: DashboardState): readonly string[] {
  return state.settings.excludePatterns ?? []
}

function localDate(instant: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(instant))
  const values = new Map(parts.map((part) => [part.type, part.value]))
  return `${values.get('year')}-${values.get('month')}-${values.get('day')}`
}

function drawParticipantSummaryPanel(
  page: PDFPage,
  state: DashboardState,
  font: PDFFont,
  x: number,
  y: number,
  width: number,
  height: number,
  i18n: ReportI18n,
): void {
  page.drawText(i18n.t('Selected item comparison'), { x, y: y + height - 11, size: 9.2, font, color: rgb(0.18, 0.18, 0.21) })
  const panelHeight = height - 19
  page.drawRectangle({ x, y, width, height: panelHeight, color: rgb(0.985, 0.987, 0.992), borderColor: rgb(0.86, 0.87, 0.9), borderWidth: 0.6 })
  const columns = [x + 8, x + width * 0.46, x + width * 0.61, x + width * 0.74, x + width * 0.87]
  ;['Target', 'Commits', 'Activity days', 'Additions', 'Deletions'].map((label) => i18n.t(label)).forEach((label, index) => page.drawText(label, {
    x: columns[index]!, y: y + panelHeight - 18, size: 7.2, font, color: rgb(0.35, 0.35, 0.38),
  }))
  page.drawLine({ start: { x: x + 7, y: y + panelHeight - 24 }, end: { x: x + width - 7, y: y + panelHeight - 24 }, thickness: 0.5, color: rgb(0.86, 0.87, 0.9) })
  const rows = summaries(state, i18n)
  const visible = rows.slice(0, 6)
  visible.forEach((summary, index) => {
    const rowY = y + panelHeight - 39 - index * 18
    const values = [
      summary.name,
      i18n.number(summary.metrics.commits),
      i18n.number(summary.activityDays),
      i18n.number(summary.metrics.additions),
      i18n.number(summary.metrics.deletions),
    ]
    values.forEach((value, columnIndex) => page.drawText(fitText(font, value, 7.5, columnIndex === 0 ? width * 0.42 : width * 0.12), {
      x: columns[columnIndex]!,
      y: rowY,
      size: 7.5,
      font,
      color: columnIndex === 3 ? rgb(0.08, 0.48, 0.25) : columnIndex === 4 ? rgb(0.75, 0.18, 0.16) : rgb(0.18, 0.18, 0.21),
    }))
  })
  if (rows.length > visible.length) {
    page.drawText(i18n.t('{count} more items · See CSV for all', { count: rows.length - visible.length }), {
      x: x + 8,
      y: y + 8,
      size: 7,
      font,
      color: rgb(0.4, 0.4, 0.43),
    })
  }
}

async function drawChartPanel(
  pdf: PDFDocument,
  page: PDFPage,
  chart: ExportChartSnapshot | undefined,
  font: PDFFont,
  x: number,
  y: number,
  width: number,
  height: number,
  title: string,
  i18n: ReportI18n,
): Promise<void> {
  page.drawText(fitText(font, title, 9.2, width), { x, y: y + height - 11, size: 9.2, font, color: rgb(0.18, 0.18, 0.21) })
  const imageArea = { x, y, width, height: height - 19 }
  page.drawRectangle({ ...imageArea, color: rgb(0.985, 0.987, 0.992), borderColor: rgb(0.86, 0.87, 0.9), borderWidth: 0.6 })
  if (!chart) {
    const placeholder = i18n.t('Chart image is unavailable.')
    page.drawText(placeholder, {
      x: x + (width - font.widthOfTextAtSize(placeholder, 8)) / 2,
      y: y + (imageArea.height - 8) / 2,
      size: 8,
      font,
      color: rgb(0.45, 0.45, 0.48),
    })
    return
  }
  const image = await pdf.embedPng(Buffer.from(chart.dataBase64, 'base64'))
  const scale = Math.min((imageArea.width - 4) / image.width, (imageArea.height - 4) / image.height)
  const imageWidth = image.width * scale
  const imageHeight = image.height * scale
  page.drawImage(image, {
    x: imageArea.x + (imageArea.width - imageWidth) / 2,
    y: imageArea.y + (imageArea.height - imageHeight) / 2,
    width: imageWidth,
    height: imageHeight,
  })
}

function aggregateDistributionPeak(
  rows: DashboardState['result']['commitDistribution']['byHour'],
): { readonly bucketKey: string; readonly commits: number } | undefined {
  const totals = new Map<string, number>()
  for (const row of rows) totals.set(row.bucketKey, (totals.get(row.bucketKey) ?? 0) + row.commits)
  return [...totals].reduce<{ readonly bucketKey: string; readonly commits: number } | undefined>(
    (best, [bucketKey, commits]) => !best || commits > best.commits ? { bucketKey, commits } : best,
    undefined,
  )
}

function summaries(state: DashboardState, i18n: ReportI18n): readonly {
  readonly name: string
  readonly metrics: StatisticsMetrics
  readonly activityDays: number
}[] {
  if (state.result.query.mode === 'overall') return [{ name: i18n.t('Overall'), metrics: state.result.summary, activityDays: state.result.summary.activityDays }]
  const authorLabels = createResultDisplayLabels(state.authors, state.result)
  return state.result.authorSummaries.map((summary) => ({
    name: authorLabels.get(summary.authorId) ?? summary.authorName,
    metrics: summary.metrics,
    activityDays: summary.activityDays,
  }))
}

function fitText(font: PDFFont, text: string, size: number, maxWidth: number): string {
  if (font.widthOfTextAtSize(text, size) <= maxWidth) return text
  let result = text
  while (result.length > 1 && font.widthOfTextAtSize(`${result}…`, size) > maxWidth) result = result.slice(0, -1)
  return `${result}…`
}

function escapeMarkdown(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('|', '\\|').replace(/[\r\n]+/g, ' ')
}

/** Code spans keep names such as `__tests__` literal. Only the table separator needs escaping inside them. */
function markdownCode(value: string): string {
  return `\`${value.replaceAll('`', '').replaceAll('|', '\\|').replace(/[\r\n]+/g, ' ')}\``
}

function csvCell(value: string | number): string {
  let text = String(value).replace(/[\r\n]+/g, ' ')
  if (/^\s*[=+\-@]/u.test(text)) text = `'${text}`
  return `"${text.replaceAll('"', '""')}"`
}

export function selectedAuthorNames(state: DashboardState): readonly string[] {
  const i18n = reportI18n(state)
  const authorLabels = createResultDisplayLabels(state.authors, state.result)
  return state.result.query.authorIds.map((authorId) => authorLabels.get(authorId) ?? i18n.t('Unknown'))
}
