export type DirectoryDepth = 1 | 2

/** Breakdown key for files whose name and extension are not in the language table. */
export const otherLanguageKey = ''
/** Breakdown key for files that sit directly in the repository root. */
export const rootDirectoryKey = ''

// Names are decided from the path alone, so languages sharing an extension are grouped instead of guessed.
const extensionsByLanguage: Readonly<Record<string, string>> = {
  'Assembly': 'asm s',
  'Astro': 'astro',
  'Batch': 'bat cmd',
  'C#': 'cs csx',
  'C/C++': 'c cc cpp cxx h hh hpp hxx inl ipp',
  'CSS': 'css less pcss sass scss styl',
  'Clojure': 'clj cljc cljs edn',
  'Dart': 'dart',
  'Docker': 'dockerfile',
  'Elixir': 'ex exs',
  'Erlang': 'erl hrl',
  'F#': 'fs fsi fsx',
  'GLSL/HLSL': 'frag glsl hlsl vert wgsl',
  'Go': 'go',
  'GraphQL': 'gql graphql',
  'Groovy': 'gradle groovy',
  'HTML': 'htm html xhtml',
  'Haskell': 'hs lhs',
  'INI/Properties': 'cfg conf editorconfig ini properties',
  'JSON': 'json json5 jsonc jsonl webmanifest',
  'Java': 'java',
  'JavaScript': 'cjs js jsx mjs',
  'Jupyter Notebook': 'ipynb',
  'Kotlin': 'kt kts',
  'Lua': 'lua',
  'Markdown': 'markdown md mdx',
  'Objective-C/MATLAB': 'm mm',
  'PHP': 'php phtml',
  'Perl': 'pl pm',
  'PowerShell': 'ps1 psd1 psm1',
  'Protocol Buffers': 'proto',
  'Python': 'py pyi pyw',
  'R': 'r rmd',
  'Ruby': 'erb gemspec rake rb',
  'Rust': 'rs',
  'SQL': 'sql',
  'SVG': 'svg',
  'Scala': 'sbt sc scala',
  'Shell': 'bash fish ksh sh zsh',
  'Solidity': 'sol',
  'Svelte': 'svelte',
  'Swift': 'swift',
  'TOML': 'toml',
  'TeX': 'bib cls sty tex',
  'Terraform': 'hcl tf tfvars',
  'Text': 'adoc rst text txt',
  'TypeScript': 'cts mts ts tsx',
  'Visual Basic': 'bas vb vbs',
  'Vue': 'vue',
  'XML': 'csproj fsproj plist props resx targets vbproj vcxproj xaml xml xsd xsl xslt',
  'YAML': 'yaml yml',
  'Zig': 'zig',
}

const languageByFileName = new Map([
  ['cmakelists.txt', 'CMake'],
  ['containerfile', 'Docker'],
  ['dockerfile', 'Docker'],
  ['gemfile', 'Ruby'],
  ['gnumakefile', 'Makefile'],
  ['jenkinsfile', 'Groovy'],
  ['makefile', 'Makefile'],
  ['rakefile', 'Ruby'],
])

const languageByExtension = new Map<string, string>([
  ['cmake', 'CMake'],
  ['mk', 'Makefile'],
  ...Object.entries(extensionsByLanguage).flatMap(([language, extensions]) =>
    extensions.split(' ').map((extension): [string, string] => [extension, language])),
])

/** Classifies a repository path by file name and extension without reading its content. */
export function languageOf(path: string): string {
  const fileName = path.slice(path.lastIndexOf('/') + 1).toLowerCase()
  const named = languageByFileName.get(fileName)
  if (named) return named
  if (fileName.startsWith('dockerfile.')) return 'Docker'
  const dot = fileName.lastIndexOf('.')
  return dot < 0 ? otherLanguageKey : languageByExtension.get(fileName.slice(dot + 1)) ?? otherLanguageKey
}

/** Returns up to `depth` leading directories. Files above that depth keep the directory they are in. */
export function directoryOf(path: string, depth: DirectoryDepth): string {
  const first = path.indexOf('/')
  if (first < 0) return rootDirectoryKey
  if (depth === 1) return path.slice(0, first)
  const second = path.indexOf('/', first + 1)
  return path.slice(0, second < 0 ? first : second)
}
