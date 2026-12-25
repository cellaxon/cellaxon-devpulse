# Changelog

## 0.8.1 - 2026-12-26

- Security: on Windows, opening statistics for a repository in a trusted workspace could run a `git.exe` placed at the top of that repository instead of the installed Git. DevPulse now runs Git only by its full path from absolute `PATH` entries, on every platform.
- Show a clear message when Git cannot be found.
- Correct the privacy notes in the README and user guide: they now list where full paths appear on screen.
- Change the license from proprietary terms to the MIT License.
- Include `THIRD-PARTY-NOTICES.txt` with the licenses of the bundled libraries, icons, and fonts.
- Publish the source code at [github.com/cellaxon/cellaxon-devpulse](https://github.com/cellaxon/cellaxon-devpulse) and link the repository and issue tracker from the extension.

## 0.8.0 - 2026-12-25

- Add **Changes by language and directory** to Repository Statistics. Switch between languages and one- or two-level directories, see the ten largest items plus the rest, compare contributors or groups, and open a table of every item.
- Include the same breakdown in Markdown and CSV exports. These reports now contain directory names from the repository; the PDF report is unchanged.
- Store each file path once in the analysis cache, which makes cached snapshots smaller. Existing snapshots are rebuilt the first time you open a repository after upgrading.

## 0.7.3 - 2026-12-24

- Shorten the Korean label for contributors from "개발 참여자" to "참여자" in the dashboard and user guide.

## 0.7.2 - 2026-11-27

- Link the online user guide (English and Korean) from the extension README.
- Add an English and Korean user guide with screenshots in `docs/guide`, plus a reproducible capture script that uses a fictional demo repository.
- Show **DevPulse: Open Repository Statistics** once in the Command Palette instead of repeating the `DevPulse:` prefix.
- Make the **Show overall** check mark visible in light themes.
- Call people **Contributors** throughout the English dashboard and reports (previously "Development participants" and "Participant"). Other languages are unchanged.
- Replace the untranslated `MY` badge with a localized **You** badge ("나" in Korean) on your own row and on groups that include you, with a tooltip. The badge replaces the "Me · " name prefix in the contributor list.
- Tidy related wording in Japanese, Chinese, and Spanish (for example, "参加者" instead of "開発参加者") and use "1 contributor" for single-member groups.
- Rename the English **Prune Legacy Cache** command to **Prune Old Cache** and describe the cache size limit as removing the least recently used snapshots first, matching the actual behavior.

## 0.7.1 - 2026-11-26

- Select commits by author date for every period. Git date limits previously used the committer date, so rebased, cherry-picked, or amended commits could disappear from the period they were written in, and daily and weekly totals for the same period could differ. Counts for past periods can change after upgrading; cached snapshots are rebuilt automatically.
- Keep commits that only touch excluded files in commit counts. Exclusions now apply to line and file statistics only and match nested paths such as `packages/app/dist/**`.
- Add the `cellaxonDevPulse.analysis.excludePatterns` setting (default: lockfiles, `dist`, and `build`) and show the active exclusions above the statistics.
- Record the active exclusions in Markdown, CSV (`exclude_patterns`), and PDF report metadata.
- Add a **Cancel** button while an analysis runs and a **Retry** action after cancelling the first analysis. Git history collection no longer stops after a fixed 120-second timeout.

## 0.7.0 - 2026-11-26

- Remove the Codex/Claude agent activity feature: the DevPulse Activity Bar, Agent Activity Overview, Sessions, Trace, Source Health, agent-source commands, the agent activity store worker, and the Repository Statistics **Agent sessions** button. Provider history formats changed faster than the metadata adapters could be verified, so DevPulse now focuses on local Git analytics.
- On activation, delete the local agent metadata store and the approved-source and saved-investigation state written by 0.4.0–0.6.0. The Git-analysis cache and original provider history are not touched.
- Drop agent-only release gates (recovery, accessibility review, provider compatibility) and agent benchmarks; trust, performance, package, fresh-VSIX, and Extension Host gates now cover the Git analytics surface only.
- Restore the Git-only Marketplace description and keywords in all six languages and remove unused agent translations.

## 0.6.0 - 2026-08-14

- Expand repository-statistics PDF export to two pages, with exact cell values plus weekday, hour, and grand totals inside the page 2 weekday-by-hour heatmap.
- Update the development-only Nano ID dependency to the patched 3.3.18 release used by the Webview build toolchain.

## 0.5.1 - 2026-08-07

- Rewrite the Marketplace README around installation, everyday workflows, privacy controls, troubleshooting, support, and current limitations while removing maintainer-only implementation and build material.
- Publish `https://cellaxon.com` as the extension homepage and remove inaccessible private repository and issue URLs from Marketplace metadata.
- Add release and manifest regression guards that prevent private GitHub URLs or maintainer build instructions from returning to the packaged user surface.

## 0.5.0 - 2026-08-07

- Move Trace and Phases lane headers, lane boundaries, and elapsed-time guides into the React Flow viewport so they pan, zoom, and fit with the graph instead of drifting away from nodes.
- Derive node placement, guide bounds, and elapsed-time ticks from one tested world-coordinate layout contract.
- Keep guide labels legible at every graph zoom level, prevent tick marks from crossing elapsed-time labels, and compact graph controls at narrow editor widths.
- Refresh vulnerable development-only transitive packages and upgrade `concurrently` to 10.0.4; the shipped dependency audit remains clean.
- Make the fresh-profile VSIX command smoke wait for asynchronous panel-title transitions instead of relying on a fixed delay.

## 0.4.0 - 2026-07-28

- Present Git analytics and local Codex/Claude work tracking together in the README and localized extension descriptions, standardize the user-facing `CELLAXON DevPulse` brand, and remove obsolete icon comparisons and the unused README screenshot.
- Classify provider records as normalized, known ignored, unknown unsupported, or malformed while preserving legacy generations as explicitly unavailable until a safe reparse.
- Add record-aware Codex and Claude compatibility profiles, content-free aggregate release evidence, and an explicit `unverified-current` state when approved current-provider evidence is missing.
- Add Source Health cards and Side Bar states that separate format support, active-generation observation, and current action availability; supported zero values no longer collapse into unavailable evidence.
- Add Trace Inspector capability rows for file, test, and commit evidence and preserve complete Linear investigation parity.
- Add a dedicated Source Health command and focusable deep link, then restore Data & Privacy focus after source refresh/reparse/remove/reveal flows.
- Defer actively changing provider files without counting them as failed and preserve the last-known-good generation until a stable refresh or atomic reparse succeeds.
- Add opaque canonical repository identities and schema-v3 exact file evidence for successful allowlisted Codex and Claude structured file tools, without storing repository roots or raw tool input.
- Add schema-v4 exact provider commit targets and read-only immutable Git correlation with named exact, correlated, conflict, and unresolved reasons.
- Add schema-v5 structured test evidence with category, passed/failed outcome, and observation time while excluding commands and tool output.
- Add schema-v6 same-time Git checkpoint evidence for provider-confirmed write paths, including bounded status, object hashes, diff counts, and file traits without repository roots or content.
- Reject stale and internally inconsistent checkpoints, and keep clean paths `unchanged` instead of inferring an unprovable revert.
- Separate the Inspector's file, test, and commit evidence state from the agent runtime completion outcome.
- Keep overlapping commit/session/repository candidates and clock skew ambiguous instead of attributing one agent session, while ignoring current worktree changes for historical evidence.
- Let the Evidence Inspector open only current-session file evidence through a Host-validated opaque action that rechecks open-repository, traversal, missing-file, and symlink boundaries.
- Add capability-gated file, checkpoint diff, Source Control, and immutable commit actions with structured stale, missing, unavailable, boundary, and unsupported results.
- Connect Repository Statistics to repository-scoped Agent Sessions and a single-repository Trace back to statistics without exposing repository identities or roots to the Webview.
- Add schema-v7 repository evidence indexes, cancellable Host/Git correlation, allocation-free action lookup, and an end-to-end file → checkpoint → test → commit fixture.
- Record a reproducible 2,500-artifact query/action benchmark and protect package, worker-schema, fresh-VSIX, and Extension Host release gates.
- Add the threat/privacy gate, production license inventory, packaged private-root scan, and strict message fuzz coverage.
- Add a trusted, confirmed **Clear All Agent Activity** action that removes source approvals and the agent activity store without touching provider history or Git statistics cache data.
- Add fail-closed recovery evidence and a confirmed corrupt-store reset that recreates only the Agent Activity database.
- Add a machine-readable release performance gate for statistics, one-million-event agent storage, adapters, Trace/Linear projection, repository evidence, bundles, and VSIX size.
- Add a rendered accessibility gate with responsive/theme/keyboard/reduced-motion UI fingerprinting and Extension Host zoom verification.
- Exclude the development-only design QA ledger, which can contain local screenshot paths, from the VSIX and reject future package re-entry.
- Connect production Sessions to the metadata-only Agent Trace query, preserve investigation state and Sessions focus, and provide explicit loading, empty, unavailable, and error recovery states without fixture fallback.
- Keep Trace, Phases, and complete Linear projections on one selection and Inspector contract, including failure parents, children, last successful step, keyboard shortcuts, and a focus-trapped Inspector drawer below 900px.
- Group repeated tools and cap large graphs at 300 rendered nodes while retaining every logical event in Linear; add reproducible 100/500/2,000-event performance coverage and graph fail-soft recovery.
- Extend fresh-VSIX verification to activate the packaged extension, confirm the Activity Bar contribution, and open Overview, Sessions, and Agent Trace commands from an isolated profile.
- Localize Agent Activity Overview, Sessions, filters, charts, equivalent tables, and export preview across all six supported languages, including locale-correct document metadata for assistive technology.
- Preserve keyboard focus through the Agent Activity Overview-to-Sessions investigation flow and restore it to the selected outcome when returning.
- Keep narrow Sessions cards readable by containing secondary metadata within each responsive cell.
- Reject non-allowlisted fields at every Agent Activity Host-Webview metadata boundary and keep cursor paging from clearing partial-coverage diagnostics.
- Keep browser-review fixtures, filtered Overview totals, and Sessions rows on one deterministic projection instead of mixing global and filtered data.
- Preserve readable high-contrast filter controls and quantity-correct English and Spanish evidence labels across responsive Agent Activity layouts.

### Initial agent trace foundation (2026-07-27)

- Add the DevPulse Activity Bar surface and an agent-work trace foundation with Trace, Phases, and Linear projections.
- Add a React Flow investigation canvas with failure-path filtering, search, session and node evidence inspection, and responsive narrow-editor behavior.
- Add a fail-closed, metadata-only agent activity contract with explicit source origin, evidence provenance, unresolved-event isolation, and a synthetic acceptance fixture.
- Establish the long-term local agent observability goal, roadmap, screen architecture, and product-shell acceptance criteria.
- Localize agent-trace product chrome and accessibility labels across all six supported VS Code languages while preserving imported event text as evidence.
- Keep Phase and Linear projections in chronological order, refit the React Flow viewport after editor resizing, and improve node-card readability at desktop and narrow widths.
- Extend manifest and Extension Host smoke coverage to the DevPulse Activity Bar, Agent Activity view, and Agent Trace command.

## 0.3.0 - 2026-07-24

- Add calendar-aligned This/Last week, month, and year periods with timezone-correct boundaries, explicit applied-versus-draft dates, and export protection for unapplied changes.
- Add stable one- and three-hour weekday heatmap resolutions, optional cell values and row/column totals, exact scale metadata, and an equivalent semantic data table.
- Collapse participant editing into a persistent summary at narrow editor widths while keeping the desktop sidebar unchanged and the result filters immediately reachable.
- Add a Source Control screenshot to the README and require the referenced PNG in release packages.

## 0.2.1 - 2026-07-16

- Fully embed PDF fonts to prevent missing or corrupted text when Pretendard GOV and Noto Sans CJK subsets are rendered by PDFium- or MuPDF-based viewers.

## 0.2.0 - 2026-07-16

- Add English, Korean, Japanese, Simplified Chinese, Traditional Chinese, and Spanish localization for VS Code commands, settings, cache management, the React dashboard, accessibility labels, Markdown reports, and one-page PDF reports.
- Follow the active VS Code display language, with English as the fallback for unsupported locales while preserving stable CSV schema keys.
- Embed subsetted Pretendard GOV for Korean/Latin PDF output and automatically use a CJK fallback for Japanese, Chinese, and mixed-script repository or participant names so localized reports remain self-contained without oversized PDF files.
- Verify every supported localization bundle and bundled font during packaging and fresh-profile installation.

## 0.1.2 - 2026-07-15

- Add explicit start and end dates, grain-specific quick ranges, and server-side range limits that keep dense charts and Git analysis bounded.
- Add a persisted, mouse- and keyboard-adjustable participant sidebar and improve responsive reflow below desktop widths.
- Show contributor names with every comparison metric and split multi-contributor churn into readable per-contributor charts.
- Add the weekday-by-hour heatmap, keep hour and weekday distributions in a collapsible detail section, and preserve stable chart marks on hover.
- Export CSV with the full weekday-by-hour distribution and render PDF charts sequentially at 2400×930 resolution to lower peak memory use.
- Improve the one-page PDF with localized metadata, white print-safe charts, additions/deletions context, and a concise comparison table.
- Preserve concise Korean chart labels for assistive technology while retaining visual decals and detailed normalized table data.

## 0.1.1 - 2026-07-15

- Add one saved participant tree per repository with nested person/team groups, drag-and-drop and keyboard-accessible move controls.
- Add logical group selection that combines descendant Git identities without rerunning Git, while preventing overlapping parent/child comparisons.
- Preserve saved group identities outside the current date range when a broader analysis is restored.
- Use group names consistently in charts, tables, Markdown, CSV, and PDF reports.
- Add hour-of-day and weekday commit-distribution charts for the selected period and time zone.
- Replace the paginated PDF detail export with a high-resolution one-page summary and make CSV the explicit detailed-data export, including both time distributions.

## 0.1.0 - 2026-07-15

- Add a repository-specific graph action to VS Code Source Control with a Command Palette fallback.
- Add local Git analysis with mailmap-aware authors, HEAD/all-ref scope, merge policy, cancellation, and hour/day/week/month/year aggregates.
- Add overall, individual, and multi-participant comparison views in a Vite, React 19, and ECharts Webview.
- Add the left participant multi-select, explicit current-identity inclusion, accessible charts, responsive layouts, and a paginated data table.
- Add Markdown, formula-safe CSV, and paginated Korean-capable PDF exports.
- Add an optional local SQLite aggregate cache, automatic age/size pruning, corruption recovery, session-only fallback when storage is unavailable, and the Source Control `DevPulse Cache` management view.
- Add performance, security, packaging, release verification, and fresh-install smoke-test coverage.
- Add the Pulse Graph favicon and keep non-selected design candidates out of the runtime package.
