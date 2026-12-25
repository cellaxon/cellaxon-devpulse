import { createResultDisplayLabels } from '@cellaxon/devpulse-dashboard-contract'
import type { DashboardAuthor } from '@cellaxon/devpulse-dashboard-contract'
import { changedLines, summarizeBreakdown } from '@cellaxon/devpulse-statistics-core/breakdown-summary'
import type { BreakdownDimension, BreakdownItem, StatisticsMetrics, StatisticsResult } from '@cellaxon/devpulse-statistics-core/types'
import { useEffect, useMemo, useState } from 'react'
import { useI18n } from '../../localization'
import type { DashboardViewPreferences } from '../../model/persisted-state'
import { authorColor, formatCount } from '../../model/visual'

const pageSize = 100

interface BreakdownPanelProps {
  readonly authors: readonly DashboardAuthor[]
  readonly onViewPreferenceChange: (patch: Partial<DashboardViewPreferences>) => void
  readonly result: StatisticsResult
  readonly viewPreferences: DashboardViewPreferences
}

interface Bar {
  readonly key: string
  readonly label: string
  readonly additions: number
  readonly deletions: number
  readonly series: readonly { readonly authorId: string; readonly changedLines: number }[]
}

export function BreakdownPanel({ authors, onViewPreferenceChange, result, viewPreferences }: BreakdownPanelProps) {
  const i18n = useI18n()
  const [tableExpanded, setTableExpanded] = useState(false)
  const dimension = viewPreferences.breakdownDimension
  const items = result.breakdown[dimension]
  const compare = result.query.mode === 'compare'
  const authorLabels = useMemo(() => createResultDisplayLabels(authors, result), [authors, result])
  const itemLabel = (key: string) => key || i18n.t(dimension === 'language' ? 'Other languages' : '(repository root)')
  const { top, rest } = useMemo(() => summarizeBreakdown(items), [items])
  const bars: Bar[] = top.map((item) => ({
    key: `item:${item.key}`,
    label: itemLabel(item.key),
    additions: item.metrics.additions,
    deletions: item.metrics.deletions,
    series: item.series.map((own) => ({ authorId: own.authorId, changedLines: changedLines(own.metrics) })),
  }))
  if (rest) {
    bars.push({ key: 'rest', label: i18n.t('{count} more', { count: i18n.number(rest.count) }), ...rest.metrics, series: rest.series })
  }
  const largest = Math.max(1, ...bars.map(changedLines))
  const total = changedLines(result.summary)
  const width = (lines: number) => `${lines / largest * 100}%`
  const select = (next: BreakdownDimension) => onViewPreferenceChange({ breakdownDimension: next })
  return (
    <section className="chart-panel chart-panel-wide breakdown-panel" aria-labelledby="breakdown-title">
      <div className="panel-heading">
        <h2 id="breakdown-title">{i18n.t('Changes by language and directory')}</h2>
        <span>{i18n.t('Changed lines · whole period')}</span>
      </div>
      <div className="heatmap-toolbar" role="group" aria-label={i18n.t('Breakdown display controls')}>
        <div className="heatmap-resolution" role="group" aria-label={i18n.t('Group changes by')}>
          <button aria-pressed={dimension === 'language'} onClick={() => select('language')} type="button">{i18n.t('Language')}</button>
          <button aria-pressed={dimension !== 'language'} onClick={() => { if (dimension === 'language') select('directory1') }} type="button">{i18n.t('Directory')}</button>
        </div>
        {dimension !== 'language' ? (
          <div className="heatmap-resolution" role="group" aria-label={i18n.t('Directory depth')}>
            <button aria-pressed={dimension === 'directory1'} onClick={() => select('directory1')} type="button">{i18n.t('One level')}</button>
            <button aria-pressed={dimension === 'directory2'} onClick={() => select('directory2')} type="button">{i18n.t('Two levels')}</button>
          </div>
        ) : null}
        <button
          aria-controls="breakdown-table"
          aria-expanded={tableExpanded}
          disabled={items.length === 0}
          onClick={() => setTableExpanded((expanded) => !expanded)}
          type="button"
        >
          {i18n.t('View all items as table ({count})', { count: i18n.number(items.length) })}
        </button>
        <div className="breakdown-legend">
          {compare
            ? result.query.authorIds.map((authorId) => (
              <span key={authorId}>
                <span className="author-dot" style={{ background: authorColor(authorId) }} aria-hidden="true" />
                {authorLabels.get(authorId) ?? i18n.t('Unknown')}
              </span>
            ))
            : (
              <>
                <span><span className="author-dot breakdown-additions" aria-hidden="true" />{i18n.t('Additions')}</span>
                <span><span className="author-dot breakdown-deletions" aria-hidden="true" />{i18n.t('Deletions')}</span>
              </>
            )}
        </div>
      </div>
      {items.length === 0 ? (
        <div className="heatmap-empty" role="status">
          <strong>{i18n.t('No file changes in the applied period')}</strong>
          <span>{i18n.t('Try a wider period or select different contributors.')}</span>
        </div>
      ) : (
        <>
          <ul className="breakdown-bars" aria-label={i18n.t('Changes by language and directory')}>
            {bars.map((bar) => {
              const lines = changedLines(bar)
              return (
                <li key={bar.key}>
                  <span className="breakdown-label" title={bar.label}>{bar.label}</span>
                  <span className="breakdown-track" aria-hidden="true">
                    {compare
                      ? bar.series.map((own) => (
                        <span key={own.authorId} style={{ background: authorColor(own.authorId), width: width(own.changedLines) }} />
                      ))
                      : (
                        <>
                          <span className="breakdown-additions" style={{ width: width(bar.additions) }} />
                          <span className="breakdown-deletions" style={{ width: width(bar.deletions) }} />
                        </>
                      )}
                  </span>
                  <span className="breakdown-value">
                    {i18n.t('{lines} lines', { lines: i18n.number(lines) })}
                    {' · '}
                    {new Intl.NumberFormat(i18n.languageTag, { style: 'percent', maximumFractionDigits: 1 }).format(total === 0 ? 0 : lines / total)}
                  </span>
                </li>
              )
            })}
          </ul>
          {tableExpanded ? (
            <BreakdownTable
              authorLabels={authorLabels}
              dimension={dimension}
              itemLabel={itemLabel}
              items={items}
              showContributors={compare}
            />
          ) : null}
        </>
      )}
    </section>
  )
}

function BreakdownTable({ authorLabels, dimension, itemLabel, items, showContributors }: {
  readonly authorLabels: ReadonlyMap<string, string>
  readonly dimension: BreakdownDimension
  readonly itemLabel: (key: string) => string
  readonly items: readonly BreakdownItem[]
  readonly showContributors: boolean
}) {
  const i18n = useI18n()
  const [page, setPage] = useState(0)
  useEffect(() => setPage(0), [items])
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize))
  const safePage = Math.min(page, pageCount - 1)
  return (
    <div id="breakdown-table">
      <div className="breakdown-note">
        <p>{i18n.t('Commits counts every commit that touched the item. One commit can touch several items, so these counts do not add up to the total.')}</p>
        {pageCount > 1 ? (
          <div className="table-pagination" role="group" aria-label={i18n.t('Table pages')}>
            <span>{i18n.t('{rows} rows · {page}/{pages}', { rows: i18n.number(items.length), page: safePage + 1, pages: pageCount })}</span>
            <button type="button" disabled={safePage === 0} onClick={() => setPage(safePage - 1)} aria-label={i18n.t('Previous page')}>‹</button>
            <button type="button" disabled={safePage >= pageCount - 1} onClick={() => setPage(safePage + 1)} aria-label={i18n.t('Next page')}>›</button>
          </div>
        ) : null}
      </div>
      <div className="table-scroll" tabIndex={0} aria-label={i18n.t('Breakdown table scroll area')}>
        <table>
          <thead>
            <tr>
              <th scope="col">{i18n.t(dimension === 'language' ? 'Language' : 'Directory')}</th>
              {showContributors ? <th scope="col">{i18n.t('Contributor')}</th> : null}
              <th scope="col" className="numeric">{i18n.t('Commits')}</th>
              <th scope="col" className="numeric">{i18n.t('File changes')}</th>
              <th scope="col" className="numeric">{i18n.t('Unique files')}</th>
              <th scope="col" className="numeric additions">{i18n.t('Additions')}</th>
              <th scope="col" className="numeric deletions">{i18n.t('Deletions')}</th>
            </tr>
          </thead>
          {items.slice(safePage * pageSize, (safePage + 1) * pageSize).map((item) => (
            <tbody key={item.key}>
              <tr>
                <th scope={showContributors ? 'rowgroup' : 'row'} rowSpan={showContributors ? item.series.length + 1 : 1}>{itemLabel(item.key)}</th>
                {showContributors ? <td>{i18n.t('Total')}</td> : null}
                <MetricCells metrics={item.metrics} />
              </tr>
              {showContributors ? item.series.map((own) => (
                <tr key={own.authorId}>
                  <td>
                    <span className="author-cell">
                      <span className="author-dot" style={{ background: authorColor(own.authorId) }} aria-hidden="true" />
                      {authorLabels.get(own.authorId) ?? i18n.t('Unknown')}
                    </span>
                  </td>
                  <MetricCells metrics={own.metrics} />
                </tr>
              )) : null}
            </tbody>
          ))}
        </table>
      </div>
    </div>
  )
}

function MetricCells({ metrics }: { readonly metrics: StatisticsMetrics }) {
  const { languageTag } = useI18n()
  return (
    <>
      <td className="numeric">{formatCount(metrics.commits, languageTag)}</td>
      <td className="numeric">{formatCount(metrics.fileChanges, languageTag)}</td>
      <td className="numeric">{formatCount(metrics.uniqueFiles, languageTag)}</td>
      <td className="numeric additions">+{formatCount(metrics.additions, languageTag)}</td>
      <td className="numeric deletions">{formatCount(metrics.deletions, languageTag)}</td>
    </>
  )
}
