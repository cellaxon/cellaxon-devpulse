import { createResultDisplayLabels } from '@cellaxon/devpulse-dashboard-contract'
import type { DashboardAuthor } from '@cellaxon/devpulse-dashboard-contract'
import type { StatisticsResult } from '@cellaxon/devpulse-statistics-core/types'
import type { StatisticsRow } from '@cellaxon/devpulse-statistics-core/types'
import { BarChart, HeatmapChart, LineChart } from 'echarts/charts'
import {
  AriaComponent,
  DataZoomComponent,
  DatasetComponent,
  GridComponent,
  LegendComponent,
  TooltipComponent,
  VisualMapComponent,
} from 'echarts/components'
import { use as registerEChartsModules } from 'echarts/core'
import type { EChartsCoreOption } from 'echarts/core'
import { CanvasRenderer, SVGRenderer } from 'echarts/renderers'
import { useMemo, useState, useSyncExternalStore } from 'react'
import { EChartsPanel } from '../../components/charts/EChartsPanel'
import { authorColor, formatCount, printAuthorColor } from '../../model/visual'
import { chartLayoutForAuthorCount, rendererForPointCount } from '../../model/chart-layout'
import { buildWeekdayHourMatrix } from '../../model/weekday-hour-matrix'
import type { WeekdayHourMatrix } from '../../model/weekday-hour-matrix'
import type { DashboardViewPreferences } from '../../model/persisted-state'
import { documentI18n, useI18n } from '../../localization'

registerEChartsModules([
  LineChart,
  BarChart,
  HeatmapChart,
  AriaComponent,
  DataZoomComponent,
  DatasetComponent,
  GridComponent,
  LegendComponent,
  TooltipComponent,
  VisualMapComponent,
  CanvasRenderer,
  SVGRenderer,
])

interface DashboardChartsProps {
  readonly authors: readonly DashboardAuthor[]
  readonly onViewPreferenceChange: (patch: Partial<DashboardViewPreferences>) => void
  readonly result: StatisticsResult
  readonly viewPreferences: DashboardViewPreferences
}

export function DashboardCharts({ authors, onViewPreferenceChange, result, viewPreferences }: DashboardChartsProps) {
  const i18n = useI18n()
  const [tableExpanded, setTableExpanded] = useState(false)
  useSyncExternalStore(subscribeToTheme, getThemeSnapshot, getThemeSnapshot)
  const selectedAuthors = useMemo(() => {
    if (result.query.mode === 'overall') return [{ id: null, name: i18n.t('Overall'), dimension: 'overall' }]
    const labels = createResultDisplayLabels(authors, result)
    return result.query.authorIds
      .map((authorId, index) => ({
        id: authorId,
        name: labels.get(authorId) ?? i18n.t('Unknown'),
        dimension: `author-${index}`,
      }))
  }, [authors, i18n, result])
  const layout = chartLayoutForAuthorCount(selectedAuthors.length)
  const colors = readThemeColors()
  const rowIndex = useMemo(() => indexRows(result.rows), [result.rows])
  const bucketCount = useMemo(() => uniqueBuckets(result).length, [result])
  const primaryCharts = layout === 'small-multiples'
    ? (
      <>
        <section className="chart-panel chart-panel-wide" aria-labelledby="small-multiples-title">
          <div className="panel-heading">
            <h2 id="small-multiples-title">{i18n.t('Commit trends by contributor')}</h2>
            <span>{i18n.t('6 or more items · individual axes')}</span>
          </div>
          <div className="aggregate-trend">
            <h3>{i18n.t('Selected items total')}</h3>
            <EChartsPanel
              compact
              ariaLabel={i18n.t('Commit total trend for {count} selected items', { count: selectedAuthors.length })}
              exportId="commits"
              exportTitle={i18n.t('{grain} selected-item commit total trend', { grain: i18n.grain(result.query.grain) })}
              exportOption={() => createAggregateCommitOption(result, rowIndex, selectedAuthors, printThemeColors)}
              renderer={rendererForPointCount(bucketCount * selectedAuthors.length)}
              option={createAggregateCommitOption(result, rowIndex, selectedAuthors, colors)}
            />
          </div>
          <div className="small-multiples">
            {selectedAuthors.map((author, index) => (
              <article className="small-chart" key={author.id ?? 'overall'}>
                <h3><span className="author-dot" style={{ background: authorColor(author.id, index) }} />{author.name}</h3>
                <EChartsPanel
                  compact
                  ariaLabel={i18n.t('{name} {grain} commit trend', { name: author.name, grain: i18n.grain(result.query.grain) })}
                  exportId={`commits-${author.id ?? 'overall'}`}
                  exportTitle={i18n.t('{name} · {grain} commit trend', { name: author.name, grain: i18n.grain(result.query.grain) })}
                  exportOption={() => createSingleAuthorOption(result, rowIndex, author.id, seriesColor(author.id, index, printThemeColors), printThemeColors)}
                  renderer={rendererForPointCount(bucketCount)}
                  option={createSingleAuthorOption(result, rowIndex, author.id, seriesColor(author.id, index, colors), colors)}
                />
              </article>
            ))}
          </div>
        </section>
        <ChurnPanel
          authors={selectedAuthors}
          bucketCount={bucketCount}
          colors={colors}
          result={result}
          rowIndex={rowIndex}
          wide
        />
      </>
    )
    : (
      <section className="charts-grid" aria-label={i18n.t('Statistics charts')}>
        <article className="chart-panel">
          <div className="panel-heading"><h2>{i18n.t('{grain} commit trend', { grain: i18n.grain(result.query.grain) })}</h2></div>
          <EChartsPanel
            ariaLabel={`${i18n.t('{grain} commit trend', { grain: i18n.grain(result.query.grain) })}. ${selectedAuthors.map((author) => author.name).join(', ')}`}
            exportId="commits"
            exportTitle={i18n.t('{grain} commit trend', { grain: i18n.grain(result.query.grain) })}
            exportOption={() => createCommitOption(result, rowIndex, selectedAuthors, printThemeColors)}
            renderer={rendererForPointCount(bucketCount * selectedAuthors.length)}
            option={createCommitOption(result, rowIndex, selectedAuthors, colors)}
          />
        </article>
        <ChurnPanel
          authors={selectedAuthors}
          bucketCount={bucketCount}
          colors={colors}
          result={result}
          rowIndex={rowIndex}
        />
      </section>
    )
  const hourPeak = distributionPeak(result.commitDistribution.byHour, selectedAuthors)
  const weekdayPeak = distributionPeak(result.commitDistribution.byWeekday, selectedAuthors)
  const heatmapAuthorIds = useMemo(() => new Set(selectedAuthors.map((author) => author.id)), [selectedAuthors])
  const heatmapMatrix = useMemo(() => buildWeekdayHourMatrix(
    result.commitDistribution.byWeekdayHour,
    heatmapAuthorIds,
    viewPreferences.heatmapHourSpan,
  ), [heatmapAuthorIds, result.commitDistribution.byWeekdayHour, viewPreferences.heatmapHourSpan])
  const heatmapNames = selectedAuthors.map((author) => author.name).join(', ')
  const appliedPeriod = `${dateInTimeZone(result.query.from, result.query.timeZone)} – ${dateInTimeZone(result.query.to, result.query.timeZone)}`
  const heatmapSubject = selectedAuthors.length === 1
    ? selectedAuthors[0]!.name
    : i18n.t('Total for {count} selected items', { count: selectedAuthors.length })
  return (
    <>
      {primaryCharts}
      <section className="chart-panel chart-panel-wide time-pattern-panel" aria-labelledby="time-pattern-title">
        <div className="panel-heading time-pattern-heading">
          <div>
            <h2 id="time-pattern-title">{i18n.t('Weekday × hour commit pattern')}</h2>
            <span>{i18n.t('Applied {period} · {zone} · {name} · {hours}-hour buckets', { period: appliedPeriod, zone: result.query.timeZone, name: heatmapSubject, hours: viewPreferences.heatmapHourSpan })}</span>
          </div>
          <strong>{i18n.t('{commits} commits total', { commits: i18n.number(heatmapMatrix.total) })}</strong>
        </div>
        <div className="heatmap-toolbar" aria-label={i18n.t('Heatmap display controls')}>
          <div className="heatmap-resolution" role="group" aria-label={i18n.t('Hour resolution')}>
            {([1, 3] as const).map((hourSpan) => (
              <button
                aria-pressed={viewPreferences.heatmapHourSpan === hourSpan}
                key={hourSpan}
                onClick={() => onViewPreferenceChange({ heatmapHourSpan: hourSpan })}
                type="button"
              >
                {i18n.t(hourSpan === 1 ? '1 hour' : '3 hours')}
              </button>
            ))}
          </div>
          <label className="switch-control">
            <input
              checked={viewPreferences.showHeatmapValuesAndTotals}
              onChange={(event) => onViewPreferenceChange({ showHeatmapValuesAndTotals: event.target.checked })}
              role="switch"
              type="checkbox"
            />
            <span>{i18n.t('Show values and totals')}</span>
          </label>
          <button
            aria-controls="heatmap-data-table"
            aria-expanded={tableExpanded}
            disabled={heatmapMatrix.total === 0}
            onClick={() => setTableExpanded((expanded) => !expanded)}
            type="button"
          >
            {i18n.t('View heatmap as table')}
          </button>
          <span className="heatmap-scale">{i18n.t('Scale 0–{max}', { max: i18n.number(heatmapMatrix.max) })}</span>
        </div>
        {heatmapMatrix.total === 0 ? (
          <div className="heatmap-empty" role="status">
            <strong>{i18n.t('No commits in the applied period')}</strong>
            <span>{i18n.t('Try a wider period or select different contributors.')}</span>
          </div>
        ) : (
          <>
            <div className={`heatmap-visual hour-span-${viewPreferences.heatmapHourSpan}`}>
              <div className="heatmap-chart-scroll" tabIndex={0} aria-label={i18n.t('Scrollable weekday and hour heatmap')}>
                <div className="heatmap-chart-content">
                  <EChartsPanel
                    ariaLabel={i18n.t('Combined weekday and hourly commit distribution for {period}. {names}. {commits} commits total. Use View heatmap as table for exact values.', { period: appliedPeriod, names: heatmapNames, commits: i18n.number(heatmapMatrix.total) })}
                    exportId="commit-weekday-hour-heatmap"
                    exportTitle={i18n.t('Weekday × hour commit pattern')}
                    exportOption={() => createWeekdayHourHeatmapOption(heatmapMatrix, printThemeColors, viewPreferences.showHeatmapValuesAndTotals)}
                    renderer="svg"
                    option={createWeekdayHourHeatmapOption(heatmapMatrix, colors, viewPreferences.showHeatmapValuesAndTotals)}
                  />
                </div>
              </div>
              {viewPreferences.showHeatmapValuesAndTotals ? (
                <div className="heatmap-row-totals" aria-hidden="true">
                  <strong>Σ {i18n.t('Total')}</strong>
                  {heatmapMatrix.rowTotals.map((total, index) => <span key={index}>{i18n.number(total, true)}</span>)}
                  <span />
                </div>
              ) : null}
            </div>
            {tableExpanded ? <HeatmapDataTable id="heatmap-data-table" matrix={heatmapMatrix} names={heatmapNames} period={appliedPeriod} timeZone={result.query.timeZone} /> : null}
          </>
        )}
      </section>
      <details className="time-pattern-details">
        <summary>{i18n.t('Show separate hourly and weekday distributions')}</summary>
        <section className="charts-grid distribution-charts" aria-label={i18n.t('Hourly and weekday commit distribution charts')}>
          <article className="chart-panel">
            <div className="panel-heading">
              <h2>{i18n.t('Hourly commit distribution')}</h2>
              <span>{hourPeak ? `${i18n.t(selectedAuthors.length === 1 ? 'Peak' : 'Highest total')} ${hourPeak.bucketLabel} · ${i18n.number(hourPeak.commits)}` : i18n.t('Local time')}</span>
            </div>
            <EChartsPanel
              ariaLabel={i18n.t('Commit distribution by hour for the selected period. {names}', { names: selectedAuthors.map((author) => author.name).join(', ') })}
              exportId="commit-hour-distribution"
              exportTitle={i18n.t('Hourly commit distribution')}
              exportOption={() => createDistributionOption(result.commitDistribution.byHour, selectedAuthors, printThemeColors, 'hour')}
              renderer="svg"
              option={createDistributionOption(result.commitDistribution.byHour, selectedAuthors, colors, 'hour')}
            />
          </article>
          <article className="chart-panel">
            <div className="panel-heading">
              <h2>{i18n.t('Weekday commit distribution')}</h2>
              <span>{weekdayPeak ? `${i18n.t(selectedAuthors.length === 1 ? 'Peak' : 'Highest total')} ${weekdayPeak.bucketLabel} · ${i18n.number(weekdayPeak.commits)}` : i18n.t('Local time')}</span>
            </div>
            <EChartsPanel
              ariaLabel={i18n.t('Commit distribution by weekday for the selected period. {names}', { names: selectedAuthors.map((author) => author.name).join(', ') })}
              exportId="commit-weekday-distribution"
              exportTitle={i18n.t('Weekday commit distribution')}
              exportOption={() => createDistributionOption(result.commitDistribution.byWeekday, selectedAuthors, printThemeColors, 'weekday')}
              renderer="svg"
              option={createDistributionOption(result.commitDistribution.byWeekday, selectedAuthors, colors, 'weekday')}
            />
          </article>
        </section>
      </details>
    </>
  )
}

interface ChurnPanelProps {
  readonly authors: readonly { readonly id: string | null; readonly name: string }[]
  readonly bucketCount: number
  readonly colors: ThemeColors
  readonly result: StatisticsResult
  readonly rowIndex: RowIndex
  readonly wide?: boolean
}

function ChurnPanel({ authors, bucketCount, colors, result, rowIndex, wide = false }: ChurnPanelProps) {
  const i18n = useI18n()
  const title = i18n.t('{grain} additions/deletions', { grain: i18n.grain(result.query.grain) })
  if (authors.length === 1) {
    return (
      <article className={`chart-panel${wide ? ' chart-panel-wide' : ''}`}>
        <div className="panel-heading"><h2>{title}</h2></div>
        <EChartsPanel
          ariaLabel={i18n.t('{title}. Deletions are shown below zero.', { title })}
          exportId="churn"
          exportTitle={title}
          exportOption={() => createChurnOption(result, rowIndex, authors, printThemeColors)}
          renderer={rendererForPointCount(bucketCount * 2)}
          option={createChurnOption(result, rowIndex, authors, colors)}
        />
      </article>
    )
  }

  return (
    <article className={`chart-panel churn-multiple-panel${wide ? ' chart-panel-wide' : ''}`}>
      <div className="panel-heading">
        <h2>{i18n.t('{title} by contributor', { title })}</h2>
        <span>{i18n.t('Same period · individual axes')}</span>
      </div>
      <div className="churn-multiples">
        {authors.map((author, index) => (
          <section className="small-chart churn-small-chart" key={author.id ?? 'overall'}>
            <h3><span className="author-dot" style={{ background: authorColor(author.id, index) }} />{author.name}</h3>
            <EChartsPanel
              compact
              ariaLabel={i18n.t('{name} {title}. Additions are above zero and deletions are below zero.', { name: author.name, title })}
              exportId={index === 0 ? 'churn' : `churn-${author.id ?? index}`}
              exportTitle={index === 0 ? title : `${author.name} · ${title}`}
              exportOption={index === 0
                ? () => createChurnOption(result, rowIndex, authors, printThemeColors)
                : () => createSingleAuthorChurnOption(result, rowIndex, author.id, printThemeColors)}
              renderer={rendererForPointCount(bucketCount * 2)}
              option={createSingleAuthorChurnOption(result, rowIndex, author.id, colors)}
            />
          </section>
        ))}
      </div>
    </article>
  )
}

function createAggregateCommitOption(
  result: StatisticsResult,
  rowIndex: RowIndex,
  authors: readonly { readonly id: string | null }[],
  colors: ThemeColors,
): EChartsCoreOption {
  const buckets = uniqueBuckets(result)
  return baseOption(colors, {
    grid: colors.variant === 'print'
      ? { top: 18, right: 20, bottom: 48, left: 62 }
      : { top: 8, right: 10, bottom: 24, left: 42 },
    xAxis: {
      type: 'category',
      data: buckets.map((bucket) => bucket.label),
      axisLabel: categoryAxisLabel(colors, { show: colors.variant === 'print' || buckets.length <= 32 }),
      axisLine: axisLine(colors),
    },
    yAxis: valueAxis(colors, 1),
    series: [{
      type: 'line',
      data: buckets.map((bucket) => authors.reduce(
        (total, author) => total + (findRow(rowIndex, bucket.key, author.id)?.metrics.commits ?? 0),
        0,
      )),
      showSymbol: false,
      lineStyle: { width: 2 },
      itemStyle: { color: colors.primary },
      areaStyle: { color: colors.primary, opacity: 0.08 },
      emphasis: stableEmphasis,
    }],
  })
}

function createWeekdayHourHeatmapOption(matrix: WeekdayHourMatrix, colors: ThemeColors, showValuesAndTotals: boolean): EChartsCoreOption {
  const values = matrix.cells.flatMap((row, weekdayIndex) => row.map((value, hourIndex) => [
    hourIndex,
    weekdayIndex,
    value,
  ]))
  const visualMax = Math.max(1, matrix.max)
  const hourLabels = matrix.hours.map((hour) => matrix.hourSpan === 1
    ? documentI18n.t('{hour}:00', { hour: String(hour).padStart(2, '0') })
    : documentI18n.t('{start}:00–{end}:00', { start: String(hour).padStart(2, '0'), end: String(hour + matrix.hourSpan - 1).padStart(2, '0') }))
  const compactHourLabels = matrix.hours.map((hour) => matrix.hourSpan === 1
    ? `${String(hour).padStart(2, '0')}:00`
    : `${String(hour).padStart(2, '0')}–${String(hour + matrix.hourSpan - 1).padStart(2, '0')}`)
  return baseOption(colors, {
    aria: chartAria(false),
    dataZoom: [],
    grid: colors.variant === 'print'
      ? { top: showValuesAndTotals ? 78 : 52, right: 24, bottom: 50, left: 62 }
      : { top: showValuesAndTotals ? 78 : 48, right: 18, bottom: 44, left: 52 },
    tooltip: {
      trigger: 'item',
      confine: true,
      backgroundColor: colors.surface,
      borderColor: colors.border,
      textStyle: { color: colors.text },
      formatter: (params: unknown) => {
        const value = (params as { readonly value?: readonly number[] }).value
        if (!value) return ''
        return documentI18n.t('{weekday} {hour}<br/>Commits {commits}', {
          weekday: weekdayLabel(String((value[1] ?? 0) + 1)),
          hour: hourLabels[value[0] ?? 0] ?? '',
          commits: documentI18n.number(value[2] ?? 0),
        })
      },
    },
    visualMap: {
      show: false,
      min: 0,
      max: visualMax,
      calculable: false,
      orient: 'horizontal',
      top: 6,
      right: 18,
      text: [documentI18n.t('Scale 0–{max}', { max: documentI18n.number(matrix.max) }), ''],
      textStyle: legendTextStyle(colors),
      inRange: { color: colors.variant === 'print' ? ['#eff6ff', '#2563eb'] : [colors.background, colors.primary] },
    },
    xAxis: {
      type: 'category',
      data: hourLabels,
      position: showValuesAndTotals ? 'top' : 'bottom',
      axisLabel: categoryAxisLabel(colors, {
        fontSize: showValuesAndTotals ? 10 : colors.fontSize,
        hideOverlap: !showValuesAndTotals,
        interval: showValuesAndTotals ? 0 : matrix.hourSpan === 1 ? 2 : 0,
        formatter: showValuesAndTotals
          ? (_value: string, index: number) => `Σ ${documentI18n.number(matrix.columnTotals[index] ?? 0, true)}\n${compactHourLabels[index] ?? ''}`
          : undefined,
      }),
      axisLine: axisLine(colors),
      splitArea: { show: true },
    },
    yAxis: {
      type: 'category',
      data: Array.from({ length: 7 }, (_, index) => documentI18n.weekday(index + 1)),
      inverse: true,
      axisLabel: axisLabel(colors),
      axisLine: axisLine(colors),
      splitArea: { show: true },
    },
    series: [{
      type: 'heatmap',
      data: values,
      itemStyle: { borderColor: colors.border, borderWidth: colors.variant === 'print' ? 1 : 0.5 },
      label: {
        show: showValuesAndTotals,
        formatter: (params: unknown) => {
          const value = (params as { readonly value?: readonly number[] }).value?.[2] ?? 0
          return value === 0 ? '' : documentI18n.number(value, true)
        },
        color: colors.variant === 'print' ? '#111827' : '#ffffff',
        textBorderColor: colors.variant === 'print' ? '#ffffff' : '#111827',
        textBorderWidth: 2,
      },
      emphasis: stableEmphasis,
    }],
  })
}

function HeatmapDataTable({ id, matrix, names, period, timeZone }: {
  readonly id: string
  readonly matrix: WeekdayHourMatrix
  readonly names: string
  readonly period: string
  readonly timeZone: string
}) {
  const i18n = useI18n()
  return (
    <div className="heatmap-table-scroll" id={id} tabIndex={0}>
      <table className="heatmap-data-table">
        <caption>{i18n.t('Weekday × hour commit table for {period} · {zone} · {names} · {hours}-hour buckets', { period, zone: timeZone, names, hours: matrix.hourSpan })}</caption>
        <thead>
          <tr>
            <th scope="col">{i18n.t('Weekday')}</th>
            {matrix.hours.map((hour) => <th scope="col" key={hour}>{hourBucketLabel(hour, matrix.hourSpan, i18n)}</th>)}
            <th scope="col">Σ {i18n.t('Total')}</th>
          </tr>
        </thead>
        <tbody>
          {matrix.cells.map((row, weekdayIndex) => (
            <tr key={weekdayIndex}>
              <th scope="row">{i18n.weekday(weekdayIndex + 1)}</th>
              {row.map((value, hourIndex) => <td className="numeric" key={hourIndex}>{i18n.number(value)}</td>)}
              <td className="numeric heatmap-total-cell">{i18n.number(matrix.rowTotals[weekdayIndex] ?? 0)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">Σ {i18n.t('Total')}</th>
            {matrix.columnTotals.map((value, index) => <td className="numeric heatmap-total-cell" key={index}>{i18n.number(value)}</td>)}
            <td className="numeric heatmap-total-cell">{i18n.number(matrix.total)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  )
}

function hourBucketLabel(hour: number, hourSpan: 1 | 3, i18n: ReturnType<typeof useI18n>): string {
  return hourSpan === 1
    ? i18n.t('{hour}:00', { hour: String(hour).padStart(2, '0') })
    : i18n.t('{start}:00–{end}:00', { start: String(hour).padStart(2, '0'), end: String(hour + hourSpan - 1).padStart(2, '0') })
}

function dateInTimeZone(instant: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(instant))
  const values = new Map(parts.map((part) => [part.type, part.value]))
  return `${values.get('year')}-${values.get('month')}-${values.get('day')}`
}

function createDistributionOption(
  rows: StatisticsResult['commitDistribution']['byHour'],
  authors: readonly { readonly id: string | null; readonly name: string }[],
  colors: ThemeColors,
  kind: 'hour' | 'weekday',
): EChartsCoreOption {
  const bucketKeys = kind === 'hour'
    ? Array.from({ length: 24 }, (_, index) => String(index).padStart(2, '0'))
    : Array.from({ length: 7 }, (_, index) => String(index + 1))
  const values = new Map(rows.map((row) => [rowKey(row.bucketKey, row.authorId), row.commits]))
  const categoryLabel = (bucket: string) => kind === 'hour'
    ? documentI18n.t('{hour}:00', { hour: bucket })
    : weekdayLabel(bucket)
  const showLegend = colors.variant !== 'print' || authors.length > 1
  return baseOption(colors, {
    aria: chartAria(authors.length > 1),
    grid: colors.variant === 'print'
      ? { top: showLegend ? 52 : 18, right: 20, bottom: 48, left: 62 }
      : { top: 42, right: 18, bottom: 52, left: 52 },
    legend: { show: showLegend, top: 0, type: 'scroll', textStyle: legendTextStyle(colors) },
    xAxis: {
      type: 'category',
      data: bucketKeys.map(categoryLabel),
      axisLabel: categoryAxisLabel(colors, { interval: kind === 'hour' ? (colors.variant === 'print' ? 1 : 2) : 0 }),
      axisLine: axisLine(colors),
    },
    yAxis: valueAxis(colors, 1),
    series: authors.map((author, index) => ({
      name: author.name,
      type: 'bar',
      data: bucketKeys.map((bucket) => values.get(rowKey(bucket, author.id)) ?? 0),
      barMaxWidth: kind === 'hour' ? 22 : 42,
      itemStyle: { color: seriesColor(author.id, index, colors), opacity: kind === 'weekday' ? 0.88 : 1 },
      emphasis: stableEmphasis,
    })),
  })
}

function distributionPeak(
  rows: StatisticsResult['commitDistribution']['byHour'],
  authors: readonly { readonly id: string | null }[],
): { readonly bucketLabel: string; readonly commits: number } | undefined {
  const selectedIds = new Set(authors.map((author) => author.id))
  const totals = new Map<string, number>()
  for (const row of rows) {
    if (selectedIds.has(row.authorId)) totals.set(row.bucketKey, (totals.get(row.bucketKey) ?? 0) + row.commits)
  }
  const peak = [...totals].reduce<{ readonly bucketKey: string; readonly commits: number } | undefined>(
    (best, [bucketKey, commits]) => !best || commits > best.commits ? { bucketKey, commits } : best,
    undefined,
  )
  if (!peak) return undefined
  return {
    bucketLabel: rows.length / Math.max(1, authors.length) === 24
      ? documentI18n.t('{hour}:00', { hour: peak.bucketKey })
      : weekdayLabel(peak.bucketKey),
    commits: peak.commits,
  }
}

function weekdayLabel(bucketKey: string): string {
  return documentI18n.weekday(bucketKey)
}

function createCommitOption(
  result: StatisticsResult,
  rowIndex: RowIndex,
  authors: readonly { readonly id: string | null; readonly name: string; readonly dimension: string }[],
  colors: ThemeColors,
): EChartsCoreOption {
  const buckets = uniqueBuckets(result)
  const source = buckets.map((bucket) => {
    const item: Record<string, string | number> = { bucket: bucket.label }
    for (const author of authors) {
      item[author.dimension] = findRow(rowIndex, bucket.key, author.id)?.metrics.commits ?? 0
    }
    return item
  })
  const showLegend = colors.variant !== 'print' || authors.length > 1
  return baseOption(colors, {
    dataset: { source },
    grid: colors.variant === 'print'
      ? { top: showLegend ? 52 : 18, right: 20, bottom: 48, left: 62 }
      : { top: 42, right: 18, bottom: 52, left: 52 },
    legend: { show: showLegend, top: 0, textStyle: legendTextStyle(colors) },
    xAxis: { type: 'category', axisLabel: categoryAxisLabel(colors), axisLine: axisLine(colors) },
    yAxis: valueAxis(colors, 1),
    series: authors.map((author, index) => ({
      name: author.name,
      type: 'line',
      encode: { x: 'bucket', y: author.dimension },
      showSymbol: buckets.length < 32,
      symbolSize: 5,
      smooth: false,
      lineStyle: { width: 2, type: index % 3 === 2 ? 'dashed' : 'solid' },
      itemStyle: { color: seriesColor(author.id, index, colors) },
      emphasis: stableEmphasis,
    })),
  })
}

function createChurnOption(
  result: StatisticsResult,
  rowIndex: RowIndex,
  authors: readonly { readonly id: string | null; readonly name: string }[],
  colors: ThemeColors,
): EChartsCoreOption {
  const buckets = uniqueBuckets(result)
  return baseOption(colors, {
    legend: { top: 0, type: 'scroll', textStyle: legendTextStyle(colors) },
    xAxis: {
      type: 'category',
      data: buckets.map((bucket) => bucket.label),
      axisLabel: categoryAxisLabel(colors),
      axisLine: axisLine(colors),
    },
    yAxis: valueAxis(colors),
    series: authors.flatMap((author, index) => [
      {
        name: documentI18n.t('{name} additions', { name: author.name }),
        type: 'bar',
        data: buckets.map((bucket) => findRow(rowIndex, bucket.key, author.id)?.metrics.additions ?? 0),
        itemStyle: { color: colors.additions, opacity: Math.max(0.45, 1 - index * 0.12) },
        emphasis: stableEmphasis,
      },
      {
        name: documentI18n.t('{name} deletions', { name: author.name }),
        type: 'bar',
        data: buckets.map((bucket) => -(findRow(rowIndex, bucket.key, author.id)?.metrics.deletions ?? 0)),
        itemStyle: { color: colors.deletions, opacity: Math.max(0.45, 1 - index * 0.12) },
        emphasis: stableEmphasis,
      },
    ]),
  })
}

function createSingleAuthorChurnOption(
  result: StatisticsResult,
  rowIndex: RowIndex,
  authorId: string | null,
  colors: ThemeColors,
): EChartsCoreOption {
  const buckets = uniqueBuckets(result)
  return baseOption(colors, {
    dataZoom: [],
    grid: colors.variant === 'print'
      ? { top: 24, right: 16, bottom: 44, left: 58 }
      : { top: 8, right: 8, bottom: 24, left: 44 },
    legend: { show: false },
    xAxis: {
      type: 'category',
      data: buckets.map((bucket) => bucket.label),
      axisLabel: categoryAxisLabel(colors, { show: colors.variant === 'print' || buckets.length <= 18 }),
      axisLine: axisLine(colors),
    },
    yAxis: valueAxis(colors),
    series: [
      {
        name: documentI18n.t('Additions'),
        type: 'bar',
        data: buckets.map((bucket) => findRow(rowIndex, bucket.key, authorId)?.metrics.additions ?? 0),
        itemStyle: { color: colors.additions },
        emphasis: stableEmphasis,
      },
      {
        name: documentI18n.t('Deletions'),
        type: 'bar',
        data: buckets.map((bucket) => -(findRow(rowIndex, bucket.key, authorId)?.metrics.deletions ?? 0)),
        itemStyle: { color: colors.deletions },
        emphasis: stableEmphasis,
      },
    ],
  })
}

function createSingleAuthorOption(
  result: StatisticsResult,
  rowIndex: RowIndex,
  authorId: string | null,
  color: string,
  colors: ThemeColors,
): EChartsCoreOption {
  const buckets = uniqueBuckets(result)
  return baseOption(colors, {
    grid: { top: 8, right: 8, bottom: 22, left: 34 },
    xAxis: { type: 'category', data: buckets.map((bucket) => bucket.label), axisLabel: { show: false } },
    yAxis: valueAxis(colors, 1),
    series: [{
      type: 'line',
      data: buckets.map((bucket) => findRow(rowIndex, bucket.key, authorId)?.metrics.commits ?? 0),
      showSymbol: false,
      lineStyle: { width: 2 },
      itemStyle: { color },
      areaStyle: { color, opacity: 0.08 },
      emphasis: stableEmphasis,
    }],
  })
}

function baseOption(colors: ThemeColors, option: EChartsCoreOption): EChartsCoreOption {
  return {
    animation: false,
    aria: chartAria(true),
    backgroundColor: colors.variant === 'print' ? '#ffffff' : 'transparent',
    textStyle: { color: colors.text, fontFamily: colors.font, fontSize: colors.fontSize },
    tooltip: { trigger: 'axis', confine: true, backgroundColor: colors.surface, borderColor: colors.border, textStyle: { color: colors.text } },
    grid: { top: 42, right: 18, bottom: 52, left: 52 },
    dataZoom: [{ type: 'inside', filterMode: 'none' }, { type: 'slider', height: 16, bottom: 8, show: false }],
    ...option,
  }
}

function chartAria(showDecals: boolean): Record<string, unknown> {
  // Keep ECharts' visual decals while preserving the concise Korean label supplied by EChartsPanel.
  // The full normalized values remain available in the adjacent accessible table.
  return { enabled: true, label: { enabled: false }, decal: { show: showDecals } }
}

function uniqueBuckets(result: StatisticsResult): readonly { readonly key: string; readonly label: string }[] {
  const buckets = new Map<string, string>()
  for (const row of result.rows) buckets.set(row.bucketKey, row.bucketLabel)
  return [...buckets].map(([key, label]) => ({ key, label }))
}

type RowIndex = ReadonlyMap<string, StatisticsRow>

function indexRows(rows: readonly StatisticsRow[]): RowIndex {
  return new Map(rows.map((row) => [rowKey(row.bucketKey, row.authorId), row]))
}

function findRow(index: RowIndex, bucketKey: string, authorId: string | null) {
  return index.get(rowKey(bucketKey, authorId))
}

function rowKey(bucketKey: string, authorId: string | null): string {
  return `${bucketKey}\0${authorId ?? 'overall'}`
}

interface ThemeColors {
  readonly variant: 'screen' | 'print'
  readonly background: string
  readonly text: string
  readonly muted: string
  readonly border: string
  readonly grid: string
  readonly surface: string
  readonly additions: string
  readonly deletions: string
  readonly primary: string
  readonly font: string
  readonly fontSize: number
}

const stableEmphasis = { focus: 'none' as const }

function readThemeColors(): ThemeColors {
  const style = getComputedStyle(document.documentElement)
  const dark = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)').matches : true
  return {
    variant: 'screen',
    background: style.getPropertyValue('--vscode-editor-background').trim() || (dark ? '#1e1e1e' : '#ffffff'),
    text: style.getPropertyValue('--vscode-foreground').trim() || (dark ? '#cccccc' : '#24292f'),
    muted: style.getPropertyValue('--vscode-descriptionForeground').trim() || (dark ? '#9d9d9d' : '#57606a'),
    border: style.getPropertyValue('--vscode-panel-border').trim() || (dark ? '#30363d' : '#d0d7de'),
    grid: style.getPropertyValue('--vscode-editorWidget-border').trim() || 'rgba(128,128,128,.22)',
    surface: style.getPropertyValue('--vscode-editorWidget-background').trim() || (dark ? '#1f252d' : '#ffffff'),
    additions: style.getPropertyValue('--vscode-gitDecoration-addedResourceForeground').trim() || '#73c991',
    deletions: style.getPropertyValue('--vscode-gitDecoration-deletedResourceForeground').trim() || '#f14c4c',
    primary: style.getPropertyValue('--vscode-charts-blue').trim() || '#4da6ff',
    font: style.getPropertyValue('--vscode-font-family').trim() || 'system-ui, sans-serif',
    fontSize: 12,
  }
}

const printThemeColors: ThemeColors = {
  variant: 'print',
  background: '#ffffff',
  text: '#344054',
  muted: '#667085',
  border: '#98a2b3',
  grid: '#e4e7ec',
  surface: '#ffffff',
  additions: '#08783f',
  deletions: '#b42318',
  primary: '#2563eb',
  font: 'Arial, "Malgun Gothic", sans-serif',
  fontSize: 18,
}

function seriesColor(authorId: string | null, index: number, colors: ThemeColors): string {
  return colors.variant === 'print' ? printAuthorColor(authorId) : authorColor(authorId, index)
}

function axisLabel(colors: ThemeColors, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { color: colors.muted, fontSize: colors.fontSize, show: true, ...overrides }
}

function categoryAxisLabel(colors: ThemeColors, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return axisLabel(colors, { hideOverlap: true, showMinLabel: true, showMaxLabel: true, ...overrides })
}

function valueAxis(colors: ThemeColors, minInterval?: number): Record<string, unknown> {
  return {
    type: 'value',
    ...(minInterval === undefined ? {} : { minInterval }),
    axisLabel: axisLabel(colors, { formatter: (value: number) => formatCount(value, documentI18n.languageTag) }),
    axisLine: axisLine(colors),
    axisTick: { show: true },
    splitLine: splitLine(colors),
  }
}

function axisLine(colors: ThemeColors): { readonly lineStyle: { readonly color: string } } {
  return { lineStyle: { color: colors.border } }
}

function splitLine(colors: ThemeColors): { readonly lineStyle: { readonly color: string } } {
  return { lineStyle: { color: colors.grid } }
}

function legendTextStyle(colors: ThemeColors): { readonly color: string; readonly fontSize: number } {
  return { color: colors.text, fontSize: colors.fontSize }
}

let themeRevision = 0
const themeListeners = new Set<() => void>()
const themeObserver = typeof MutationObserver === 'undefined' ? undefined : new MutationObserver(() => {
  themeRevision += 1
  for (const listener of themeListeners) listener()
})
if (typeof document !== 'undefined') themeObserver?.observe(document.body, { attributes: true, attributeFilter: ['class', 'style'] })

function subscribeToTheme(listener: () => void): () => void {
  themeListeners.add(listener)
  return () => themeListeners.delete(listener)
}

function getThemeSnapshot(): number {
  return themeRevision
}
