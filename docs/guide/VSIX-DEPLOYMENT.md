# DevPulse VSIX 생성 및 배포 가이드

> 대상: CELLAXON DevPulse 유지보수자
> 기준 버전: 0.8.1
> 최종 검증: 2026-12-26, Windows x64

이 문서는 설치 가능한 VSIX를 생성해 로컬에 설치하고 배포하는 운영 절차를 설명한다. 릴리스 정책, 버전 변경, Marketplace 승인 기준의 상세 배경은 [`RELEASE.md`](RELEASE.md)를 따른다.

## 1. 배포 방식

| 방식 | 용도 | 외부 상태 변경 |
| --- | --- | --- |
| 로컬 VSIX 설치 | 개발·검수·특정 사용자 설치 | 없음 |
| GitHub Release | 검증한 산출물 배포 | GitHub 저장소 release/tag 생성 |
| Visual Studio Marketplace | 공개 또는 조직 Marketplace 배포 | 있음, 별도 승인과 publisher 인증 필요 |

VSIX 생성과 검증은 게시 승인을 의미하지 않는다. Marketplace 게시 명령은 사용자의 명시적 승인과 `cellaxon` publisher 소유권을 확인한 뒤에만 실행한다.

## 2. 사전 조건

- Node.js 24, npm 11
- Git CLI
- VS Code 1.106 이상
- lockfile과 일치하는 의존성
- `package.json` version과 `CHANGELOG.md`의 동일 버전 항목
- 릴리스와 무관한 변경이 없는 작업 트리

깨끗한 환경에서는 저장소 루트에서 다음을 먼저 실행한다.

```powershell
npm ci
npm run lint
npm run typecheck
npm test
```

## 3. VSIX 생성

```powershell
npm run package
```

이 명령은 기존 `dist/`를 지우고 다음 순서로 새 산출물을 만든다.

1. Vite로 React 19 Webview를 `dist/webview/`에 build
2. esbuild로 Extension Host를 `dist/extension/extension.cjs`에 bundle
3. Pretendard GOV와 CJK fallback font 및 각 license를 `dist/assets/fonts/`에 포함
4. VS Code package NLS와 Extension Host/Webview/report 번역 bundle을 포함
5. `@vscode/vsce`로 `dist/cellaxon-devpulse-<version>.vsix` 생성

현재 manifest version의 기본 산출물 경로는 다음과 같다.

```text
dist/cellaxon-devpulse-<version>.vsix
```

`dist/`와 `*.vsix`는 재생성 가능한 산출물이므로 Git에 커밋하지 않는다.

## 4. 필수 검증

```powershell
npm run release:verify
npm run benchmark:release
npm run verify:trust
npm run smoke:vsix
npm run test:extension
npm run release:gate
npm run release:evidence
```

각 명령의 통과 기준:

- `release:verify`: 버전, CHANGELOG, 크기, SHA-256, 필수 runtime 파일과 개발 파일 제외 확인
- `smoke:vsix`: 임시 user-data/extensions 경로의 깨끗한 프로필에 설치하고 필수 asset 확인
- `test:extension`: 실제 VS Code Extension Host에서 활성화, 명령, SQLite, 두 저장소 panel 분리 확인
- `release:gate`: trust/performance/package/fresh install/Extension Host 증거의 version과 Git commit 일치 확인
- `release:evidence`: release gate와 설치 증거를 현재 Git commit의 하나의 `passed` 판정으로 종합

검증 파일은 `dist/`에 생성된다.

```text
dist/release-verify.json
dist/smoke-evidence.json
dist/extension-host-smoke.json
dist/trust-evidence.json
dist/performance-evidence.json
dist/release-gate.json
dist/release-evidence.json
```

VSIX 크기와 SHA-256은 재생성할 때 달라질 수 있다. 배포하는 실제 파일의 version, 크기, hash, fresh-profile 설치 결과는 항상 `dist/release-verify.json`과 `dist/smoke-evidence.json`에서 확인한다. 다음 명령으로 hash를 독립적으로 다시 확인할 수도 있다.

```powershell
$version = (Get-Content .\package.json | ConvertFrom-Json).version
$vsix = ".\dist\cellaxon-devpulse-$version.vsix"
Get-FileHash $vsix -Algorithm SHA256
```

## 5. 로컬 설치와 제거

### VS Code 화면에서 설치

1. VS Code의 Extensions View를 연다.
2. 상단 `...` 메뉴에서 `Install from VSIX...`를 선택한다.
3. `dist/cellaxon-devpulse-<version>.vsix`를 선택한다.
4. 설치 후 `Developer: Reload Window`를 실행한다.

### CLI로 설치

```powershell
$version = (Get-Content .\package.json | ConvertFrom-Json).version
$vsix = ".\dist\cellaxon-devpulse-$version.vsix"
code --install-extension $vsix --force
code --list-extensions --show-versions | Select-String 'cellaxon.cellaxon-devpulse'
```

제거할 때는 다음을 사용한다.

```powershell
code --uninstall-extension cellaxon.cellaxon-devpulse
```

확장을 제거해도 Git 저장소 원본은 변경되지 않는다. 로컬 통계 캐시는 VS Code extension global storage에 별도로 남을 수 있으므로, 필요하면 제거 전에 Source Control의 `DevPulse Cache` View에서 전체 삭제를 수행한다.

## 6. 설치 후 확인

1. 신뢰된 Git workspace를 연다.
2. Source Control의 각 저장소 행에 graph action이 표시되는지 확인한다.
3. 저장소 A와 B에서 각각 action을 실행하고 서로 다른 panel이 열리는지 확인한다.
4. 전체, 한 명 개인, 두 명 이상 비교를 전환한다.
5. 시간·일·주·월·연간과 HEAD/all ref, merge 정책을 확인한다.
6. 요일×시간대 히트맵과 펼침 영역의 시간대·요일 차트를 확인하고, Markdown/CSV 상세 데이터/PDF 2페이지 리포트를 내보내 2페이지 히트맵의 셀 숫자·요일/시간/전체 합계와 화면 수치를 확인한다.
7. 같은 조건으로 다시 열었을 때 SQLite cache가 사용되고, Refresh가 fresh 분석을 수행하는지 확인한다.

## 7. GitHub Release

검증을 통과한 commit에 `v<version>` tag를 만들고 다음 파일을 Release asset으로 첨부한다.

- `cellaxon-devpulse-<version>.vsix`
- `release-evidence.json`
- SHA-256 checksum

Release를 만든 뒤 asset의 SHA-256과 `release-verify.json` 값이 같은지 다시 확인한다. 배포 공지에는 최소 지원 VS Code 1.106, Git 필요, 신뢰된 file-backed workspace만 지원, Windows가 현재 검증 플랫폼이라는 제한을 포함한다. macOS, Linux, Remote SSH, Dev Container는 동일 smoke를 통과하기 전까지 검증 완료로 표시하지 않는다.

## 8. Marketplace 게시

다음 조건이 모두 충족되어야 한다.

1. 사용자가 Marketplace 게시를 명시적으로 승인했다.
2. 인증된 계정이 publisher `cellaxon`을 소유한다.
3. Extension ID `cellaxon.cellaxon-devpulse`와 현재 `package.json` version의 충돌이 없다.
4. `package.json`의 `license`, `LICENSE`, README의 라이선스 표기가 모두 MIT로 같다.
5. `release-evidence.json`의 `status`가 `passed`이고 Git commit이 게시 대상과 일치한다.
6. manifest homepage가 `https://cellaxon.com/products/devpulse/`이고 repository/bugs가 공개 저장소 `https://github.com/cellaxon/cellaxon-devpulse`를 가리킨다.

인증 후 검증된 VSIX 자체를 게시한다.

```powershell
npx vsce login cellaxon
$version = (Get-Content .\package.json | ConvertFrom-Json).version
$vsix = ".\dist\cellaxon-devpulse-$version.vsix"
npx vsce publish --packagePath $vsix
```

PAT는 저장소, 문서, shell history에 기록하지 않는다. CI에서는 승인된 secret store의 `VSCE_PAT`만 사용한다.

게시 후에는 Marketplace의 version, icon, README, command, homepage, 저장소·이슈 링크를 확인한 뒤 Marketplace 설치본을 새 프로필에 다시 설치해 핵심 흐름을 smoke한다. Open VSX 게시와 확인은 [`RELEASE.md`](RELEASE.md) §6을 따른다.

## 9. 실패와 롤백

- `release:verify` 실패: version/CHANGELOG/allowlist를 수정하고 VSIX를 다시 생성한다.
- fresh install 실패: 기존 `dist/`를 재사용하지 말고 `npm ci`부터 다시 검증한다.
- Extension Host 실패: `dist/extension-host-smoke.json`과 DevPulse Output을 확인한다.
- 배포 후 결함: 동일 버전을 덮어쓰지 않고 patch version으로 수정해 전체 절차를 반복한다.
- 로컬 롤백: 현재 버전을 제거하고 이전에 검증·보관한 VSIX를 설치한다.

캐시는 선택적 최적화이므로 손상이나 schema 불일치는 재생성 또는 session-only fallback으로 처리되어야 한다. 롤백 과정에서 Git 저장소 파일을 삭제하거나 수정하지 않는다.
