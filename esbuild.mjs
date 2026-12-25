import * as esbuild from 'esbuild'
import { copyFile, mkdir } from 'node:fs/promises'

const fontOutput = 'dist/assets/fonts'
await mkdir(fontOutput, { recursive: true })
await Promise.all([
  copyFile(
    'node_modules/noto-fontface-cjk-jp/fonts/Noto/NotoSansCJKjp-Regular.otf',
    `${fontOutput}/DevPulseCJK-Regular.otf`,
  ),
  copyFile(
    'node_modules/noto-fontface-cjk-jp/fonts/LICENSE_OFL.txt',
    `${fontOutput}/NotoSansCJK-OFL.txt`,
  ),
  copyFile(
    'node_modules/pretendard-gov/dist/public/static/alternative/PretendardGOV-Regular.ttf',
    `${fontOutput}/PretendardGOV-Regular.ttf`,
  ),
  copyFile(
    'node_modules/pretendard-gov/dist/LICENSE.txt',
    `${fontOutput}/PretendardGOV-OFL.txt`,
  ),
])

const watch = process.argv.includes('--watch')

const context = await esbuild.context({
  entryPoints: {
    extension: 'src/extension/extension.ts',
  },
  bundle: true,
  external: ['vscode'],
  format: 'cjs',
  logLevel: 'info',
  minify: !watch,
  outdir: 'dist/extension',
  outExtension: { '.js': '.cjs' },
  platform: 'node',
  sourcemap: watch,
  target: 'node22',
})

if (watch) {
  await context.watch()
  console.log('[DevPulse] Extension Host bundle is watching for changes.')
} else {
  await context.rebuild()
  await context.dispose()
}
