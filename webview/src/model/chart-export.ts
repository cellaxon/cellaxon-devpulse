import type { ExportChartSnapshot } from '@cellaxon/devpulse-dashboard-contract'
import { init } from 'echarts/core'
import { chartExportOption } from './chart-export-registry'
import { documentI18n } from '../localization'

const maxCharts = 4
const exportWidth = 800
const exportHeight = 310
const exportScale = 3
const exportBackground = '#ffffff'

export async function captureDashboardCharts(): Promise<readonly ExportChartSnapshot[]> {
  const available = [...document.querySelectorAll<HTMLElement>('[data-export-chart-id]')]
  const commitTrend = available.find((container) => container.dataset.exportChartId === 'commits')
    ?? available.find((container) => container.dataset.exportChartId?.startsWith('commits-'))
  const compareMode = document.querySelector('.churn-multiple-panel') !== null
  const containers = [
    commitTrend,
    compareMode ? undefined : available.find((container) => container.dataset.exportChartId === 'churn'),
    available.find((container) => container.dataset.exportChartId === 'commit-hour-distribution'),
    available.find((container) => container.dataset.exportChartId === 'commit-weekday-distribution'),
  ].filter((container): container is HTMLElement => !!container).slice(0, maxCharts)
  if (containers.length === 0) throw new Error(documentI18n.t('Load the charts before exporting a PDF.'))
  const snapshots: ExportChartSnapshot[] = []
  for (const container of containers) snapshots.push(await captureChart(container))
  return snapshots
}

async function captureChart(container: HTMLElement): Promise<ExportChartSnapshot> {
  const id = container.dataset.exportChartId
  const title = container.dataset.exportChartTitle
  const option = chartExportOption(container)
  if (!id || !title || !option) throw new Error(documentI18n.t('A PDF chart is not ready for export yet.'))

  const host = document.createElement('div')
  host.setAttribute('aria-hidden', 'true')
  Object.assign(host.style, {
    position: 'fixed',
    left: '-10000px',
    top: '0',
    width: `${exportWidth}px`,
    height: `${exportHeight}px`,
    opacity: '0',
    pointerEvents: 'none',
    background: exportBackground,
  })
  document.body.append(host)
  const chart = init(host, undefined, { renderer: 'canvas', width: exportWidth, height: exportHeight })
  try {
    chart.setOption(option, { notMerge: true, lazyUpdate: false })
    const dataUrl = chart.getDataURL({ type: 'png', pixelRatio: exportScale, backgroundColor: exportBackground })
    const dataBase64 = dataUrl.slice(dataUrl.indexOf(',') + 1)
    return {
      id,
      title,
      mimeType: 'image/png',
      dataBase64,
      width: exportWidth * exportScale,
      height: exportHeight * exportScale,
    }
  } finally {
    chart.dispose()
    host.remove()
  }
}
