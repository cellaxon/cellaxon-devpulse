import { createResultDisplayLabels } from '@cellaxon/devpulse-dashboard-contract'
import type { DashboardAuthor } from '@cellaxon/devpulse-dashboard-contract'
import type { StatisticsResult } from '@cellaxon/devpulse-statistics-core/types'
import { authorColor, formatCount } from '../model/visual'
import { useI18n } from '../localization'

interface SummaryBandProps {
  readonly authors: readonly DashboardAuthor[]
  readonly result: StatisticsResult
}

const summaryMetrics = [
  { key: 'commits', label: 'Commits' },
  { key: 'activityDays', label: 'Activity days' },
  { key: 'fileChanges', label: 'File changes' },
  { key: 'additions', label: 'Additions' },
  { key: 'deletions', label: 'Deletions' },
] as const

export function SummaryBand({ authors, result }: SummaryBandProps) {
  const i18n = useI18n()
  const authorLabels = createResultDisplayLabels(authors, result)
  const compare = result.query.mode === 'compare'

  return (
    <section className="summary-band" aria-label={i18n.t('Statistics summary')}>
      {summaryMetrics.map((metric) => (
        <div className="summary-item" key={metric.key}>
          <span className="summary-label">{i18n.t(metric.label)}</span>
          {compare ? (
            <span className="summary-values">
              {result.authorSummaries.map((summary, index) => (
                <span className="summary-comparison-value" key={summary.authorId}>
                  <span className="summary-author-name" title={authorLabels.get(summary.authorId) ?? i18n.t('Unknown')}>
                    <span
                      aria-hidden="true"
                      className="summary-author-marker"
                      style={{ background: authorColor(summary.authorId, index) }}
                    />
                    <span className="summary-author-text">{authorLabels.get(summary.authorId) ?? i18n.t('Unknown')}</span>
                  </span>
                  <strong>{formatCount(metric.key === 'activityDays' ? summary.activityDays : summary.metrics[metric.key], i18n.languageTag)}</strong>
                </span>
              ))}
            </span>
          ) : (
            <strong>{formatCount(metric.key === 'activityDays' ? result.summary.activityDays : result.summary[metric.key], i18n.languageTag)}</strong>
          )}
        </div>
      ))}
    </section>
  )
}
