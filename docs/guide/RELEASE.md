# DevPulse Release Guide

> 적용 범위: release-ready VSIX 생성과 검증
> 외부 게시: 명시적 승인 및 인증 확인 후 별도 수행

실제 생성·설치 명령은 [`VSIX-DEPLOYMENT.md`](VSIX-DEPLOYMENT.md)의 운영 절차를 함께 따른다.

## 1. 릴리스 정책

릴리스 완료선은 설치 가능한 VSIX, 격리 profile 설치, 실제 Extension Host smoke, trust/performance gate와 동일 commit의 release evidence다. Marketplace/Open VSX 게시는 외부 상태를 변경하므로 자동 완료선에 포함하지 않는다.

확장 ID `cellaxon.cellaxon-devpulse`는 [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=cellaxon.cellaxon-devpulse)와 [Open VSX](https://open-vsx.org/extension/cellaxon/cellaxon-devpulse)에 게시되어 있다. 게시할 계정이 publisher `cellaxon`과 Open VSX namespace `cellaxon`에 게시할 권한이 있는지는 게시 직전에 확인한다. 확인 전에는 publish 명령을 실행하지 않는다.

## 2. 릴리스 전 변경

1. `package.json` version을 결정한다.
2. `CHANGELOG.md`에 같은 version heading과 날짜를 추가한다.
3. README, 설정, 제한, 개인정보 문구를 현재 동작과 맞춘다.
4. icon, homepage, repository/bugs, license, category, keyword, gallery metadata를 검토한다. homepage는 `https://cellaxon.com/products/devpulse/`, repository와 bugs는 공개 저장소 `https://github.com/cellaxon/cellaxon-devpulse`를 가리킨다.
5. 의존성이나 번들 구성이 바뀌었으면 `npm run notices`로 `THIRD-PARTY-NOTICES.txt`를 다시 만들고, 새로 들어온 패키지의 라이선스를 확인한다.
6. working tree에서 릴리스와 무관한 사용자 변경을 분리한다.

## 3. 전체 검증

Node.js 24/npm 11의 깨끗한 의존성에서 실행한다.

```powershell
npm ci
npm run lint
npm run typecheck
npm test
npm run benchmark:release
npm run verify:trust
npm run smoke:vsix
npm run test:extension
npm run release:gate
npm run release:evidence
```

`npm run package`는 build를 포함한다. `release:verify`는 다음을 실패 조건으로 검사한다.

- package version과 CHANGELOG heading 불일치
- 공개 홈페이지·저장소·이슈 주소 불일치, 일반 사용자용 README 필수 섹션 누락
- `THIRD-PARTY-NOTICES.txt`가 실제 번들과 다름
- 예상 VSIX 파일 부재, 0 byte, 20 MiB 예산 초과
- icon, extension/Webview bundle, 번역 bundle, PDF fonts/licenses 누락
- source, test, script, docs, node_modules, source map의 package 유입

`smoke:vsix`는 임시 user-data와 extensions directory에 VSIX를 설치하고 정확한 extension/version과 실행 asset을 확인한 뒤 profile을 삭제한다. `test:extension`은 실제 VS Code 프로세스에서 활성화·command·SQLite·multi-repository panel을 확인한다.

## 4. 증거와 판정

검증 성공 시 `dist/`에 다음 파일이 생성된다.

| 파일 | 내용 |
| --- | --- |
| `release-verify.json` | version, VSIX 크기/SHA-256, package 파일 목록 |
| `smoke-evidence.json` | 격리 profile 설치 및 asset 결과 |
| `extension-host-smoke.json` | VS Code version, 활성화/두 panel timing, command/SQLite 결과 |
| `trust-evidence.json` | 위협 경계, 개인정보, package, license와 dependency audit |
| `performance-evidence.json` | 대형 fixture P95/RSS/bundle/VSIX 예산 |
| `release-gate.json` | 위 증거의 version/commit 일치와 사용자 게이트 분리 판정 |
| `release-evidence.json` | 전체 결과, Git commit, 플랫폼, 최종 종합 판정. `not-published`는 증거를 만든 시점에 이 빌드를 아직 게시하지 않았다는 뜻이며, 실제 게시 상태는 각 게시처에서 확인한다 |

이 파일은 재생성 가능한 `dist/` 산출물이므로 Git에는 커밋하지 않는다. release artifact 보관소 또는 승인 기록에 VSIX와 함께 첨부한다. `release-evidence.json`의 `status`가 `passed`가 아니면 release-ready가 아니다.

## 5. 수동 확인

자동 검증 후 다음을 Development Host 또는 격리 설치본에서 확인한다.

1. multi-root Source Control에서 저장소 A와 B의 graph action이 각각 올바른 제목의 panel을 연다.
2. 좁은 Source Control에서 action이 repository overflow 메뉴로 이동하고 계속 실행된다.
3. 전체 → 한 명 → 두 명 이상 비교와 `나를 비교에 포함`이 예상 mode를 만든다.
4. 시간/일/주/월/연간, HEAD/all ref, merge 정책을 전환하고, 같은 기간의 단위별 요약 커밋 수가 같은지 확인한다.
5. 요일×시간대 히트맵과 펼침 영역의 시간대·요일 차트를 확인하고, Markdown/CSV 상세 데이터/PDF 2페이지 리포트를 저장해 2페이지 히트맵의 셀 숫자·요일/시간/전체 합계와 화면 수치를 대조한다.
6. 같은 query 재진입은 cached로 표시되고 Refresh는 fresh 분석을 수행한다.
7. `DevPulse Cache` view에서 한 저장소 삭제, legacy 정리, 전체 삭제 confirmation을 확인한다.
8. 분석 중 **취소**가 진행 중인 분석을 멈추고, 첫 분석을 취소하면 **다시 시도**가 표시되는지 확인한다.
9. `cellaxonDevPulse.analysis.excludePatterns`를 바꾼 뒤 대시보드와 Markdown/CSV/PDF 리포트에 제외 규칙이 표시되고, 제외 파일만 바꾼 커밋이 커밋 수에 남는지 확인한다.
10. 언어·디렉터리별 변경에서 언어와 1·2단계 디렉터리를 전환하고, 표의 수치가 Markdown/CSV 리포트와 같은지 확인한다.

Windows x64가 현재 검증 플랫폼이다. macOS, Linux, Remote SSH, Dev Containers에서 위 흐름을 다시 통과시키기 전에는 지원 검증 완료로 표기하지 않는다.

## 6. 게시 승인 게이트

사용자가 게시를 명시적으로 승인한 뒤에만 다음을 수행한다.

1. 인증된 계정에 publisher `cellaxon`의 게시 권한이 있는지 확인한다.
2. 확장 ID와 기존 공개 version 충돌 여부를 확인한다.
3. `package.json`의 `license`, `LICENSE`, README의 라이선스 표기가 모두 MIT로 같은지 확인한다.
4. 승인된 credential로 `npx vsce login cellaxon` 또는 기존 인증 상태를 확인한다.
5. 검증된 VSIX를 게시한다.
6. Marketplace 페이지의 version/icon/README/command/homepage를 확인하고 저장소·이슈 링크가 공개 저장소로 열리는지 확인한다.
7. Marketplace 설치본을 새 profile에 설치해 핵심 흐름을 다시 smoke한다.

Open VSX에도 같은 VSIX를 게시하고 version을 확인한다. 내려받은 파일의 SHA-256이 `release-verify.json`의 값과 같은지 대조한다. 두 게시처의 version이 다르면 이슈로 남긴다.

## 7. 롤백

문제가 있는 version을 발견하면 Marketplace의 외부 상태를 임의로 변경하지 말고 maintainer에게 영향과 증거를 전달한다. 코드 수정은 patch version으로 만들고 전체 검증을 반복한다. 로컬 사용자는 문제 version을 제거하고 이전 검증 VSIX를 격리 profile에 설치할 수 있다. 캐시 schema 문제는 cache miss/재생성으로 복구되어야 하며 Git 원본을 수정하는 롤백 절차는 존재하지 않는다.
