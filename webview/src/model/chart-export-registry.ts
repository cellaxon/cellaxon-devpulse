import type { EChartsCoreOption } from 'echarts/core'

export type ChartExportOptionFactory = () => EChartsCoreOption

const exportOptions = new WeakMap<HTMLElement, ChartExportOptionFactory>()

export function registerChartExportOption(
  container: HTMLElement,
  createOption: ChartExportOptionFactory,
): () => void {
  exportOptions.set(container, createOption)
  return () => {
    if (exportOptions.get(container) === createOption) exportOptions.delete(container)
  }
}

export function chartExportOption(container: HTMLElement): EChartsCoreOption | undefined {
  return exportOptions.get(container)?.()
}
