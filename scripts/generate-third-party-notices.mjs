// VSIX에 실제로 들어가는 외부 코드·아이콘·글꼴의 고지문(THIRD-PARTY-NOTICES.txt)을 만든다.
//
// 쓰는 법: npm run notices          고지문을 다시 만든다.
//          npm run notices:check    저장된 고지문이 지금 번들과 같은지만 확인한다.
//
// package.json의 의존성 목록이 아니라 번들 결과를 읽으므로, 번들에서 빠진 패키지는 적지 않고
// 간접 의존성도 빠뜨리지 않는다. 라이선스 파일이 없는 패키지는 아래 extraText에 원문을 적는다.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import * as esbuild from 'esbuild'
import { build } from 'vite'

const root = resolve(import.meta.dirname, '..')
const target = join(root, 'THIRD-PARTY-NOTICES.txt')

const extraText = {
  pako: readText(join(root, 'scripts', 'third-party', 'pako-zlib.txt')),
  '@pdf-lib/fontkit': readText(join(root, 'scripts', 'third-party', 'fontkit-embedded.txt')),
}
const extraNote = {
  '@vscode/codicons': 'Icons: "Codicons" by Microsoft Corporation, CC BY 4.0, used without changes.\n'
    + 'Source: https://github.com/microsoft/vscode-codicons\n'
    + 'License: https://creativecommons.org/licenses/by/4.0/\n'
    + 'The accompanying style sheet is under the MIT License (LICENSE-CODE).',
}
const fonts = [
  {
    title: 'Pretendard GOV (PretendardGOV-Regular.ttf)',
    folder: 'pretendard-gov',
    license: 'dist/LICENSE.txt',
    note: 'Source: https://github.com/orioncactus/pretendard\nIncluded without changes.',
  },
  {
    title: 'Noto Sans CJK JP (DevPulseCJK-Regular.otf)',
    folder: 'noto-fontface-cjk-jp',
    license: 'fonts/LICENSE_OFL.txt',
    note: 'Copyright © 2014, 2015 Adobe Systems Incorporated (http://www.adobe.com/).\n'
      + 'Source: https://github.com/notofonts/noto-cjk\nThe file is renamed; its contents are unchanged.',
  },
]

const packages = new Map()
for (const file of [...await extensionModules(), ...await webviewModules()]) {
  const folder = packageFolder(file)
  if (!folder) continue
  const manifest = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'))
  const entry = packages.get(manifest.name) ?? { license: manifest.license, folder, versions: new Set() }
  entry.versions.add(manifest.version)
  packages.set(manifest.name, entry)
}
if (packages.size === 0) throw new Error('No bundled packages were found.')

const rule = '='.repeat(80)
const sections = [...packages].sort(([left], [right]) => (left < right ? -1 : 1)).map(([name, entry]) => {
  const texts = licenseFiles(entry.folder).map((file) => readText(join(entry.folder, file)))
  if (extraText[name]) texts.push(extraText[name])
  if (texts.length === 0) throw new Error(`${name} has no license text. Add it to extraText.`)
  return section(`${name} ${[...entry.versions].sort().join(', ')}`, entry.license, [extraNote[name], ...texts])
})
for (const font of fonts) {
  const folder = join(root, 'node_modules', font.folder)
  sections.push(section(font.title, 'OFL-1.1', [font.note, readText(join(folder, font.license))]))
}
const notices = `Third-Party Notices for CELLAXON DevPulse

CELLAXON DevPulse is released under the MIT License (see LICENSE). The extension
package also contains the third-party software, icons, and fonts listed below.
Each remains under its own license.

${sections.join('\n')}`

if (process.argv.includes('--check')) {
  const current = existsSync(target) ? readText(target) : ''
  if (current !== notices.trim()) throw new Error('THIRD-PARTY-NOTICES.txt is out of date. Run npm run notices.')
  console.log(`THIRD-PARTY-NOTICES.txt matches the bundles (${packages.size} packages, ${fonts.length} fonts).`)
} else {
  writeFileSync(target, `${notices.trim()}\n`)
  console.log(`Wrote THIRD-PARTY-NOTICES.txt (${packages.size} packages, ${fonts.length} fonts).`)
}

async function extensionModules() {
  const result = await esbuild.build({
    absWorkingDir: root,
    entryPoints: ['src/extension/extension.ts'],
    bundle: true,
    external: ['vscode'],
    format: 'cjs',
    platform: 'node',
    target: 'node22',
    outdir: 'dist/extension',
    write: false,
    metafile: true,
    logLevel: 'error',
  })
  return Object.values(result.metafile.outputs)
    .flatMap((output) => Object.entries(output.inputs))
    .filter(([, input]) => input.bytesInOutput > 0)
    .map(([file]) => resolve(root, file))
}

async function webviewModules() {
  const modules = []
  await build({
    root: join(root, 'webview'),
    logLevel: 'error',
    build: { write: false },
    plugins: [{
      name: 'collect-bundled-modules',
      generateBundle(_, bundle) {
        for (const output of Object.values(bundle)) {
          if (output.type === 'asset') {
            modules.push(...output.originalFileNames.map((file) => resolve(root, 'webview', file)))
          } else {
            modules.push(...Object.entries(output.modules).filter(([, info]) => info.renderedLength > 0).map(([file]) => file))
          }
        }
      },
    }],
  })
  return modules
}

function packageFolder(file) {
  // Rollup 계열 도구는 가상 모듈 이름 앞에 NUL 문자를 붙인다.
  const real = file.startsWith('\0') ? file.slice(1) : file
  const normalized = real.replaceAll('\\', '/').split('?')[0]
  const match = /^(.*\/node_modules\/(?:@[^/]+\/)?[^/]+)\//u.exec(normalized)
  return match ? match[1] : undefined
}

function licenseFiles(folder) {
  const own = readdirSync(folder).filter((file) => /^(licen[cs]e|notice|copying)/iu.test(file) && !/^licenses$/iu.test(file))
  const nested = existsSync(join(folder, 'licenses')) ? readdirSync(join(folder, 'licenses')).map((file) => join('licenses', file)) : []
  return [...own, ...nested].sort()
}

function section(title, license, parts) {
  return `${rule}\n${title}\nLicense: ${license}\n${rule}\n\n${parts.filter(Boolean).join('\n\n')}\n`
}

function readText(file) {
  return readFileSync(file, 'utf8').replace(/^\uFEFF/u, '').replaceAll('\r\n', '\n').split('\n').map((line) => line.trimEnd()).join('\n').trim()
}
