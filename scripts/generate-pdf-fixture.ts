import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createPdfReport } from '../src/extension/report-export'
import { createDemoState } from '../webview/src/demo-state'

async function main(): Promise<void> {
  const outputDirectory = 'output/pdf'
  const chartFixtures = [
    { id: 'commits', title: '일별 커밋 수 추이', path: process.argv[2] ?? 'output/playwright/commits.png', width: 1638, height: 990 },
    { id: 'churn', title: '일별 추가/삭제 라인 수', path: process.argv[3] ?? 'output/playwright/churn.png', width: 1638, height: 990 },
    { id: 'commit-hour-distribution', title: '시간대별 커밋 분포', path: process.argv[4] ?? 'output/playwright/commit-hour-distribution.png', width: 1638, height: 855 },
    { id: 'commit-weekday-distribution', title: '요일별 커밋 분포', path: process.argv[5] ?? 'output/playwright/commit-weekday-distribution.png', width: 1638, height: 855 },
  ] as const
  const fallback = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  )
  const charts = await Promise.all(chartFixtures.map(async (chart) => ({
    id: chart.id,
    title: chart.title,
    mimeType: 'image/png' as const,
    dataBase64: (await readFile(chart.path).catch(() => fallback)).toString('base64'),
    width: chart.width,
    height: chart.height,
  })))
  const font = await readFile('node_modules/pretendard-gov/dist/public/static/alternative/PretendardGOV-Regular.ttf')
  const pdf = await createPdfReport(createDemoState(), charts, font)
  await mkdir(outputDirectory, { recursive: true })
  await writeFile(`${outputDirectory}/devpulse-pdf-validation.pdf`, pdf)
  console.log(`${outputDirectory}/devpulse-pdf-validation.pdf (${pdf.length} bytes)`)
}

void main()
