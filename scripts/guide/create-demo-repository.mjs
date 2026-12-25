// 사용 안내서 화면에 쓸 가상의 Git 저장소를 만든다.
//
// 쓰는 법: node scripts/guide/create-demo-repository.mjs [대상 폴더]   (기본: .capture/demo/aurora-shop)
//
// - 실제 사람·저장소 정보가 화면에 나오지 않도록 가상의 참여자(@example.com)와 파일 이름만 쓴다.
// - 시드를 고정한 난수로 오늘 기준 지난 120일의 커밋을 만들어, 같은 날 실행하면 같은 이력이 나온다.
// - 커밋마다 git을 부르지 않고 `git fast-import` 한 번으로 만든다.
// - lockfile과 dist/ 변경도 섞어 제외 규칙이 어떻게 보이는지 확인할 수 있게 한다.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..', '..')
const target = resolve(process.argv[2] ?? resolve(root, '.capture', 'demo', 'aurora-shop'))
const days = 120

const authors = [
  { name: 'Mina Park', email: 'mina.park@example.com', team: 'web', weight: 1.4, hours: [9, 10, 11, 14, 15, 16, 17], weekend: 0.02, offset: '+0900' },
  { name: 'Daniel Kim', email: 'daniel.kim@example.com', team: 'api', weight: 1.2, hours: [10, 11, 13, 14, 15, 16, 18], weekend: 0.05, offset: '+0900' },
  { name: 'Sora Lee', email: 'sora.lee@example.com', team: 'api', weight: 1.0, hours: [8, 9, 10, 11, 13, 14], weekend: 0.0, offset: '+0900' },
  { name: 'Jiho Han', email: 'jiho.han@example.com', team: 'web', weight: 0.8, hours: [13, 15, 17, 20, 21, 22, 23], weekend: 0.25, offset: '+0900' },
  { name: 'Alex Chen', email: 'alex.chen@example.com', team: 'platform', weight: 0.7, hours: [9, 10, 11, 12, 14, 15], weekend: 0.0, offset: '+0900' },
  { name: 'Yuna Choi', email: 'yuna.choi@example.com', team: 'platform', weight: 0.5, hours: [10, 14, 15, 16], weekend: 0.1, offset: '+0900' },
]

const filesByTeam = {
  web: ['web/src/App.tsx', 'web/src/pages/Checkout.tsx', 'web/src/pages/Catalog.tsx', 'web/src/components/Cart.tsx', 'web/src/styles/app.css', 'web/tests/checkout.test.tsx'],
  api: ['api/src/server.ts', 'api/src/routes/orders.ts', 'api/src/routes/products.ts', 'api/src/db/schema.sql', 'api/tests/orders.test.ts'],
  platform: ['infra/deploy.yaml', 'scripts/release.mjs', 'docs/operations.md', '.github/workflows/ci.yml', 'README.md'],
}
const generatedFiles = ['package-lock.json', 'web/dist/app.js']
const subjects = {
  web: ['Improve checkout layout', 'Fix cart total rounding', 'Add catalog filters', 'Polish product cards', 'Update checkout tests'],
  api: ['Add order status endpoint', 'Validate product payloads', 'Tune order query', 'Fix inventory race', 'Extend order tests'],
  platform: ['Update CI cache', 'Adjust deploy resources', 'Document rollback steps', 'Bump release script', 'Refresh README'],
}

let seed = 20261127
function random() {
  seed |= 0
  seed = (seed + 0x6d2b79f5) | 0
  let value = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value
  return ((value ^ (value >>> 14)) >>> 0) / 4294967296
}
const pick = (items) => items[Math.floor(random() * items.length)]
const integer = (min, max) => min + Math.floor(random() * (max - min + 1))

const contents = new Map()
function touch(path) {
  const lines = contents.get(path) ?? []
  const remove = lines.length > 300 ? integer(20, 80) : integer(0, Math.min(lines.length, 12))
  for (let index = 0; index < remove; index += 1) lines.splice(integer(0, lines.length - 1), 1)
  const add = integer(3, 45)
  for (let index = 0; index < add; index += 1) {
    lines.splice(integer(0, lines.length), 0, `// ${path} line ${Math.floor(random() * 1e9).toString(36)}`)
  }
  contents.set(path, lines)
  return `${lines.join('\n')}\n`
}

// 커밋 시각을 만든다. 날짜와 시간은 참여자의 시간대 기준이다.
const now = new Date()
const commits = []
for (let dayOffset = days; dayOffset >= 1; dayOffset -= 1) {
  const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - dayOffset))
  const weekday = day.getUTCDay()
  const weekend = weekday === 0 || weekday === 6
  // 중간에 출시 주간을 두어 추이 차트에 변화가 보이게 한다.
  const releaseWeek = dayOffset >= 38 && dayOffset <= 44 ? 1.8 : 1
  for (const author of authors) {
    if (weekend && random() > author.weekend) continue
    const expected = (weekend ? 1.2 : 2.6) * author.weight * releaseWeek
    const count = Math.max(0, Math.round(expected + (random() - 0.5) * 3))
    for (let index = 0; index < count; index += 1) {
      const hour = pick(author.hours)
      const minute = integer(0, 59)
      const offsetHours = Number(author.offset.slice(0, 3))
      const epoch = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), hour - offsetHours, minute, integer(0, 59)) / 1000
      if (epoch * 1000 >= now.getTime()) continue
      commits.push({ author, epoch })
    }
  }
}
commits.sort((left, right) => left.epoch - right.epoch)

const chunks = []
const write = (text) => chunks.push(Buffer.from(text, 'utf8'))
const data = (text) => {
  const buffer = Buffer.from(text, 'utf8')
  chunks.push(Buffer.from(`data ${buffer.length}\n`, 'utf8'), buffer, Buffer.from('\n', 'utf8'))
}

let mark = 0
for (const { author, epoch } of commits) {
  mark += 1
  const team = filesByTeam[author.team]
  const paths = new Set([pick(team)])
  while (random() < 0.45 && paths.size < 4) paths.add(pick(team))
  if (random() < 0.08) paths.add(pick(generatedFiles))
  write(`commit refs/heads/main\nmark :${mark}\n`)
  write(`author ${author.name} <${author.email}> ${epoch} ${author.offset}\n`)
  write(`committer ${author.name} <${author.email}> ${epoch} ${author.offset}\n`)
  data(`${pick(subjects[author.team])}\n`)
  if (mark > 1) write(`from :${mark - 1}\n`)
  for (const path of paths) {
    write(`M 100644 inline ${path}\n`)
    data(touch(path))
  }
  write('\n')
}

if (existsSync(target)) rmSync(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
mkdirSync(target, { recursive: true })
run(['init', '-q', '-b', 'main'])
run(['config', 'user.name', authors[0].name])
run(['config', 'user.email', authors[0].email])
run(['config', 'core.autocrlf', 'false'])
run(['fast-import', '--quiet'], Buffer.concat(chunks))
run(['reset', '-q', '--hard', 'main'])
console.log(`Created ${commits.length} commits by ${authors.length} participants in ${target}`)

function run(args, input) {
  const result = spawnSync('git', ['-C', target, ...args], { input, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, shell: false })
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr || result.stdout}`)
}
