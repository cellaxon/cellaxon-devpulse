import { createResultDisplayLabels } from '@cellaxon/devpulse-dashboard-contract'
import type { DashboardAuthor } from '@cellaxon/devpulse-dashboard-contract'
import type { StatisticsResult } from '@cellaxon/devpulse-statistics-core/types'
import { useEffect, useMemo, useState } from 'react'
import { authorColor, formatCount } from '../model/visual'
import { useI18n } from '../localization'

interface StatisticsTableProps {
  readonly authors: readonly DashboardAuthor[]
  readonly result: StatisticsResult
}

export function StatisticsTable({ authors, result }: StatisticsTableProps) {
  const i18n = useI18n()
  const authorLabels = useMemo(() => createResultDisplayLabels(authors, result), [authors, result])
  const pageSize = 100
  const [page, setPage] = useState(0)
  const pageCount = Math.max(1, Math.ceil(result.rows.length / pageSize))
  const safePage = Math.min(page, pageCount - 1)
  const visibleRows = result.rows.slice(safePage * pageSize, (safePage + 1) * pageSize)
  useEffect(() => setPage(0), [result])
  return (
    <section className="table-panel" aria-labelledby="statistics-table-title">
      <div className="panel-heading">
        <h2 id="statistics-table-title">{i18n.t('Detailed statistics')}</h2>
        <div className="table-pagination" aria-label={i18n.t('Table pages')}>
          <span>{i18n.t('{rows} rows · {page}/{pages}', { rows: i18n.number(result.rows.length), page: safePage + 1, pages: pageCount })}</span>
          <button type="button" disabled={safePage === 0} onClick={() => setPage((current) => Math.max(0, current - 1))} aria-label={i18n.t('Previous page')}>‹</button>
          <button type="button" disabled={safePage >= pageCount - 1} onClick={() => setPage((current) => Math.min(pageCount - 1, current + 1))} aria-label={i18n.t('Next page')}>›</button>
        </div>
      </div>
      <div className="table-scroll" tabIndex={0} aria-label={i18n.t('Statistics table scroll area')}>
        <table>
          <thead>
            <tr>
              <th scope="col">{i18n.t('Period')}</th>
              {result.query.mode !== 'overall' ? <th scope="col">{i18n.t('Contributor')}</th> : null}
              <th scope="col" className="numeric">{i18n.t('Commits')}</th>
              <th scope="col" className="numeric">{i18n.t('File changes')}</th>
              <th scope="col" className="numeric">{i18n.t('Unique files')}</th>
              <th scope="col" className="numeric additions">{i18n.t('Additions')}</th>
              <th scope="col" className="numeric deletions">{i18n.t('Deletions')}</th>
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((row, index) => (
              <tr key={`${row.bucketKey}-${row.authorId ?? 'overall'}`}>
                <th scope="row">{row.bucketLabel}</th>
                {result.query.mode !== 'overall' ? (
                  <td>
                    <span className="author-cell">
                      <span className="author-dot" style={{ background: authorColor(row.authorId, index) }} aria-hidden="true" />
                      {authorLabels.get(row.authorId ?? '') ?? i18n.t('Unknown')}
                    </span>
                  </td>
                ) : null}
                <td className="numeric">{formatCount(row.metrics.commits, i18n.languageTag)}</td>
                <td className="numeric">{formatCount(row.metrics.fileChanges, i18n.languageTag)}</td>
                <td className="numeric">{formatCount(row.metrics.uniqueFiles, i18n.languageTag)}</td>
                <td className="numeric additions">+{formatCount(row.metrics.additions, i18n.languageTag)}</td>
                <td className="numeric deletions">{formatCount(row.metrics.deletions, i18n.languageTag)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
