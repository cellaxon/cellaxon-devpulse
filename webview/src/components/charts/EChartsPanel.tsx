import { init } from 'echarts/core'
import type { ECharts, EChartsCoreOption } from 'echarts/core'
import { useEffect, useRef } from 'react'
import { registerChartExportOption } from '../../model/chart-export-registry'

interface EChartsPanelProps {
  readonly option: EChartsCoreOption
  readonly ariaLabel: string
  readonly compact?: boolean
  readonly exportId: string
  readonly exportTitle: string
  readonly exportOption?: () => EChartsCoreOption
  readonly renderer?: 'svg' | 'canvas'
  readonly onItemSelect?: (selection: { readonly name: string; readonly seriesName?: string; readonly dataIndex: number }) => void
}

export function EChartsPanel({ option, ariaLabel, compact = false, exportId, exportTitle, exportOption, renderer = 'svg', onItemSelect }: EChartsPanelProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<ECharts | undefined>(undefined)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const chart = init(container, undefined, { renderer })
    chartRef.current = chart
    const observer = new ResizeObserver(() => { if (!chart.isDisposed()) chart.resize() })
    observer.observe(container)
    return () => {
      observer.disconnect()
      if (!chart.isDisposed()) chart.dispose()
      chartRef.current = undefined
    }
  }, [renderer])

  useEffect(() => {
    const chart = chartRef.current
    if (chart && !chart.isDisposed()) chart.setOption(option, { notMerge: true, lazyUpdate: false })
  }, [option])

  useEffect(() => {
    const chart = chartRef.current
    if (!chart || !onItemSelect) return
    const select = (event: { readonly name?: unknown; readonly seriesName?: unknown; readonly dataIndex?: unknown }) => {
      if (typeof event.name !== 'string' || typeof event.dataIndex !== 'number') return
      onItemSelect({ name: event.name, ...(typeof event.seriesName === 'string' ? { seriesName: event.seriesName } : {}), dataIndex: event.dataIndex })
    }
    chart.on('click', select)
    return () => { if (!chart.isDisposed()) chart.off('click', select) }
  }, [onItemSelect])

  useEffect(() => {
    const container = containerRef.current
    if (!container || !exportOption) return
    return registerChartExportOption(container, exportOption)
  }, [exportOption])

  return (
    <div
      ref={containerRef}
      className={`echarts-panel ${compact ? 'is-compact' : ''}`}
      role="img"
      aria-label={ariaLabel}
      data-export-chart-id={exportId}
      data-export-chart-title={exportTitle}
    />
  )
}
