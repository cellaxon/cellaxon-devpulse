# DevPulse VS Code Extension Development Guide

> 기준 버전: CELLAXON DevPulse 0.8.1
> 마지막 검증: 2026-12-26, Windows x64

## 1. 개발 기준선

DevPulse는 VS Code Extension Host와 브라우저형 Webview를 별도 산출물로 만든다.

| 영역 | 기준 | 산출물 |
| --- | --- | --- |
| Extension Host | TypeScript, esbuild, Node 22 target | `dist/extension/extension.cjs` |
| Webview | Vite, React 19, ECharts | `dist/webview/` |
| 공유 계약 | npm workspace 패키지 | 각 bundle에 포함 |
| PDF fonts | Pretendard GOV + Noto Sans CJK fallback, OFL | `dist/assets/fonts/` |

개발 도구의 재현 기준선은 Node.js 24와 npm 11이다. 제품은 VS Code `^1.106.0`의 workspace Extension Host에서 실행되고, 이 최소선의 Node 22 런타임에서 제공되는 `node:sqlite`를 캐시 adapter 안에서 사용한다. Git CLI가 필요하므로 virtual workspace와 `vscode.dev`는 지원하지 않는다.

## 2. 최초 설치와 검증

저장소 루트에서 실행한다.

```powershell
npm ci
npm run lint
npm run typecheck
npm test
npm run build
```

단일 `package-lock.json`이 root와 `webview`, `packages/*` workspace를 고정한다. dependency를 변경했다면 lockfile을 함께 커밋하고 다시 `npm ci`로 재현성을 확인한다.

## 3. 개발 실행

### Extension Development Host

1. 이 저장소를 VS Code로 연다.
2. `F5`를 누르고 `Run DevPulse Extension`을 선택한다.
3. 열린 Extension Development Host에서 두 개 이상의 Git 저장소를 포함한 workspace를 연다.
4. Source Control 저장소 행의 graph action 또는 Command Palette의 `DevPulse: Open Repository Statistics`를 실행한다.

launch configuration은 `npm: build`를 먼저 실행한다. 수정 중 빠른 rebuild가 필요하면 별도 terminal에서 다음을 사용한다.

```powershell
npm run dev
```

Webview watch와 Extension Host watch가 동시에 실행된다. Extension Host bundle 변경 후에는 Development Host에서 `Developer: Reload Window`를 실행한다.

### 자동 Extension Host smoke

```powershell
npm run build
npm run test:extension
```

테스트는 임시 Git 저장소 두 개를 가진 multi-root workspace를 만들고, 격리된 Extension Development Host에서 DevPulse를 활성화한다. command 등록, 실제 Extension Host의 `node:sqlite`, 두 저장소별 panel 분리를 확인하고 `dist/extension-host-smoke.json`에 timing과 결과를 남긴다.

`VSCODE_EXECUTABLE_PATH`로 검사할 VS Code 실행 파일을 지정할 수 있다. 지정하지 않은 Windows 환경에서는 사용자 LocalAppData의 기본 설치를 사용한다.

## 4. 구조와 변경 규칙

```text
src/extension/                 VS Code API, Git 실행, SQLite, export
packages/statistics-core/      Git parser와 순수 통계 cube/query
packages/dashboard-contract/   versioned Host-Webview protocol
webview/src/                   React UI와 lazy ECharts
test/                          unit, integration, component, host smoke
scripts/                       benchmark, PDF fixture, release 검증
```

장기 유지보수 계약:

- Git과 filesystem 접근은 Extension Host에만 둔다.
- Git은 `findGitExecutable`이 찾은 전체 경로로 실행하고 `cwd`를 넘기지 않는다. Windows는 이름만으로 실행하면 현재 폴더를 PATH보다 먼저 찾아 저장소 안의 `git.exe`를 실행할 수 있다.
- 통계 코어는 VS Code와 React를 import하지 않는다.
- UI-only 모드·작업자·시간 단위 전환은 보유한 cube를 투영하고 Git을 재실행하지 않는다.
- Webview message는 version과 payload를 경계에서 검증한다.
- 캐시는 선택적 최적화다. DB 오류나 손상은 cache miss로 처리하며 Git 기록이 정답의 원천이다.
- 기간과 버킷은 모두 author date(`%at`) 기준이다. Git의 `--since`/`--until`은 committer date를 쓰므로 `git log`에는 `--since`만 넘기고 `--until`은 쓰지 않는다. 정확한 기간은 `selectAuthoredCommits`가 파싱 뒤에 적용한다.
- 제외 규칙(`cellaxonDevPulse.analysis.excludePatterns`)은 Git pathspec으로 넘기지 않는다. 커밋은 항상 세고, 일치하는 경로만 줄·파일 통계에서 뺀다. glob 문법은 `packages/statistics-core/src/path-filter.ts`가 정의한다.
- Git 이력 스트림에는 고정 타임아웃을 두지 않는다. 긴 분석은 Webview의 `cancel` 메시지와 `AbortSignal`로 멈춘다. 짧은 Git 명령(`rev-parse`, `config` 등)은 30초 제한을 유지한다.
- 수집·제외 규칙처럼 같은 입력에서 결과가 달라지는 변경은 `AnalysisCoordinator`의 cache key `schemaVersion`을 올려 기존 스냅샷을 무효화한다.
- 언어·디렉터리별 분포는 기간 전체를 참여자별로 한 번만 집계한다. 언어, 1단계, 2단계 디렉터리는 각각 따로 집계한다(2단계 커밋 수를 더해 1단계를 만들 수 없다). 각 분포의 파일 변경, 고유 파일, 추가·삭제한 줄 수의 합은 같은 선택의 요약 값과 같아야 하고, 시간 단위와 관계없이 같아야 한다. 언어 판별 표는 `packages/statistics-core/src/path-classification.ts`에 있으며, 표를 바꾸면 cache key `schemaVersion`도 올린다.
- cached payload에는 commit subject, raw file event, author email을 넣지 않는다.
- 차트와 표, Markdown/CSV/PDF는 같은 normalized statistics DTO를 사용한다. PDF는 핵심 지표와 의사결정용 차트를 담는 1페이지 요약에 이어, 정확한 셀 숫자와 요일·시간·전체 합계가 표시된 요일×시간 히트맵을 2페이지에 담는다. CSV는 표 전체와 시간대·요일·요일×시간대 분포, 전체 언어·디렉터리 분포를 담는 상세 데이터 계약이다. 요일×시간대 분포는 기존 hourly cube에서 파생해 cache hit와 fresh 분석의 결과가 같아야 한다.

## 5. 변경 유형별 검증

| 변경 | 최소 검증 |
| --- | --- |
| manifest/SCM menu | manifest test, `npm run package`, `npx vsce ls`, Extension Host smoke |
| Git parser/query | fixture, 경계/property test, author/committer date가 다른 커밋 fixture, 단위별 합계 일치, 10만 commit benchmark 영향 확인 |
| React/ECharts | component test, 680/1440px, light/dark, keyboard, chart/table 합계 |
| SQLite/schema | invalidation, corruption fallback, cleanup/LRU, repeated coordinator integration |
| export/PDF | formula injection, message limit, 2페이지 보장, 2페이지 heatmap 셀·행·열·전체 합계 일치, 지원 언어·혼합 이름 font fallback, 전체 font 임베딩, MuPDF/PDFium 계열 page render, 고해상도 chart 확인 |
| release metadata | `npm run release:verify`, fresh VSIX smoke |

## 6. 캐시 개발 주의사항

DB는 VS Code extension global storage의 `devpulse-cache.sqlite3`다. `CacheDatabase` 밖으로 SQL과 `node:sqlite` 타입을 노출하지 않는다. schema를 바꿀 때는 schema version을 cache key에 반영하고, 기존 DB가 통계 화면을 막지 않도록 migration 또는 안전한 재생성 전략을 테스트한다.

대형 payload의 압축 해제 폭주를 막는 크기 제한, transaction, prepared statement, WAL, foreign key 설정을 유지한다. 삭제 UI는 DevPulse DB만 다루고 Git 저장소 파일은 절대 변경하지 않는다.

## 7. 사용 안내서 화면 캡처

사용 안내서(`docs/guide/README.md`, `README.ko.md`)의 화면은 가상의 예제 저장소로 다시 찍는다.

```powershell
npm run package
npm run guide:capture                                   # 모든 장면, 영어·한국어, Dark 2026
pwsh -File scripts/guide/capture.ps1 -Scenes overview -Themes 'Light 2026' -KeepRepository
```

- `scripts/guide/create-demo-repository.mjs`가 `.capture/demo/aurora-shop`에 가상의 참여자(`@example.com`)와 지난 120일의 커밋을 만든다. 실제 사람·저장소 정보가 화면에 나오지 않는다.
- 캡처는 VSIX를 따로 만든 프로필(`.capture/ext`, `.capture/user-*`)에 설치해 쓴다. DevPulse는 시작 시 켜지지 않으므로 `scripts/guide/capture-helper`의 보조 확장(배포하지 않음)이 DevPulse를 깨운다.
- 장면은 `DEVPULSE_CAPTURE_SCENE`으로 고르고 `src/extension/capture-scene.ts`와 `webview/src/capture-scene.ts`가 장면을 꾸민다. 환경 변수가 없으면 이 코드는 아무 일도 하지 않는다. 장면이 준비되면 `DEVPULSE_CAPTURE_READY` 파일을 만들어 스크립트가 그때 찍는다.
- VS Code 1.148용 한국어 언어 팩이 적용되지 않아 VS Code 메뉴는 영어로 두고, DevPulse 화면 언어만 `DEVPULSE_CAPTURE_LOCALE`로 정한다.
- UI가 바뀐 장면만 `-Scenes`로 골라 다시 찍는다. 안내서 문장을 바꾸면 영어·한국어 원어민 관점의 문장 검토를 함께 한다.

## 8. 문제 진단

- graph action이 없으면 VS Code가 1.106 이상인지, Source Control provider가 Git인지 확인한다.
- 통계가 열리지 않으면 workspace trust, Git `PATH`, DevPulse Output을 확인한다.
- 동일 화면이 느리면 cache 설정, `DevPulse Cache` view, Output의 cache hit/miss를 확인한다.
- 캐시를 의심하면 화면의 **Refresh**로 우회하거나 관리 view에서 해당 저장소 cache만 삭제한다.
- Webview가 비어 있으면 `Developer: Toggle Developer Tools`의 CSP/message 오류와 `dist/webview` asset을 확인한다.

외부 참조 저장소 없이 이 문서와 root script만으로 개발·검증할 수 있어야 한다.
