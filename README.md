# CELLAXON DevPulse

Local-first Git analytics for Visual Studio Code.

CELLAXON DevPulse helps you understand how a repository changed over time and who contributed. Repository statistics and reports stay on your machine. No DevPulse account or application server is required.

> DevPulse reports observed Git activity. Commit counts, changed lines, and commit times are descriptive signals—not measures of working time, code quality, or individual productivity.

## What you can do

- Analyze repository activity by period, contributor, group, and scope.
- See which languages and directories changed, for the whole repository or for each contributor or group.
- Compare contributors and explore trends with charts, heatmaps, and accessible data tables.
- Export local Markdown, CSV, or two-page PDF reports with an exact weekday-by-hour heatmap and totals.

## Requirements

- Visual Studio Code 1.106 or later
- Git available on `PATH`
- Visual Studio Code Desktop with a trusted, file-backed workspace

Windows desktop is the currently verified environment. Virtual workspaces and `vscode.dev` are not supported. macOS, Linux, WSL, Remote SSH, and Dev Containers have not yet completed the same release validation.

## Install

### Visual Studio Marketplace or Open VSX

DevPulse is published on the [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=cellaxon.cellaxon-devpulse) and [Open VSX](https://open-vsx.org/extension/cellaxon/cellaxon-devpulse).

1. Open **Extensions** in Visual Studio Code.
2. Search for **CELLAXON DevPulse**.
3. Select **Install**.

### VSIX package

1. Open **Extensions**.
2. Open the **...** menu and select **Install from VSIX...**.
3. Choose the provided `cellaxon-devpulse-<version>.vsix` file.
4. Reload Visual Studio Code if prompted.

## Quick start

1. Open a trusted workspace containing a Git repository.
2. Open **Source Control**.
3. In the **Repositories** section, select the graph icon on the repository row. At narrow widths, choose **DevPulse: Open Repository Statistics** from the repository **...** menu, or run it from the Command Palette.
4. Choose the contributors, period, unit, scope, and merge option you want to inspect.
5. Use the chart, heatmap, and table views or export a Markdown, CSV, or PDF report.

Each Git repository is analyzed independently.

For step-by-step instructions with screenshots, see the [DevPulse user guide](https://cellaxon.com/products/devpulse/) ([한국어](https://cellaxon.com/ko/products/devpulse/)).

## Privacy and local data

- Repository analysis is processed locally. DevPulse does not upload analyzed repository data.
- Repository Statistics identifies repositories by name. The full path appears on your screen in the repository picker, the tooltip of a DevPulse Cache entry, some error messages, and the DevPulse output log. After an export, the dashboard shows the full path of the saved file.
- Markdown, CSV, and PDF reports do not contain the full repository path. The local cache stores it to identify each repository.
- Exports remain local until you move or share them. Markdown and CSV exports include directory names from the repository, so review them before sharing.
- To remove stored Git-analysis snapshots, run **Clear All Cache** from the DevPulse Cache view before uninstalling the extension. Visual Studio Code and operating-system backup retention are outside DevPulse control.

Versions 0.4.0–0.6.0 included an agent activity feature. DevPulse 0.7.0 removed it and automatically deletes the agent metadata those versions stored locally. Original Codex or Claude history was never modified.

## Settings

Search for **CELLAXON DevPulse** in Visual Studio Code Settings.

| Setting | Default | Purpose |
| --- | ---: | --- |
| `cellaxonDevPulse.cache.enabled` | `true` | Reuse compatible local Git-analysis snapshots. Reload the window after changing this setting. |
| `cellaxonDevPulse.cache.autoPrune` | `true` | Automatically remove old and least-recently-used snapshots. |
| `cellaxonDevPulse.cache.maxAgeDays` | `30` | Set the unused age after which a snapshot can be removed. |
| `cellaxonDevPulse.cache.maxSizeMb` | `512` | Limit the compressed Git-cache size. |
| `cellaxonDevPulse.analysis.excludePatterns` | `package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`, `dist`, `build` | Exclude repository-relative globs (for example `**/dist/**`) from line and file statistics. Commits that only touch excluded files are still counted. |

## Accessibility and languages

- Charts have equivalent data tables.
- Keyboard navigation, narrow editors, high-contrast themes, reduced motion, and 200% zoom are supported.
- English, Korean, Japanese, Simplified Chinese, Traditional Chinese, and Spanish are included. Other display languages fall back to English.

## Troubleshooting

| Problem | What to check |
| --- | --- |
| Repository Statistics does not open | Confirm that Git is installed, the workspace is trusted and file-backed, and the repository appears in Source Control. |
| The first analysis is slow | Large Git histories can require significant CPU, memory, disk space, and disk I/O on the first run. Select **Cancel** to stop it, then choose a shorter period. Later runs reuse the local cache. |
| The local cache cannot be read | Reload the Visual Studio Code window. If the issue continues, run **Clear All Cache** from the DevPulse Cache view. |

## Current limitations

- Periods and time charts use each commit's author timestamp in the time zone of the computer running Visual Studio Code and do not represent attendance or working hours. A commit whose author date is later than its commit date (for example, from clock skew) can be missed at the start of a period.

## Website and license

- User guide: [cellaxon.com/products/devpulse](https://cellaxon.com/products/devpulse/) ([한국어](https://cellaxon.com/ko/products/devpulse/))
- Source code and issue tracker: [github.com/cellaxon/cellaxon-devpulse](https://github.com/cellaxon/cellaxon-devpulse)
- Product information and company contact: [cellaxon.com](https://cellaxon.com)

Copyright © 2026 CELLAXON Inc. DevPulse is free to use under the MIT License. See the [LICENSE](https://github.com/cellaxon/cellaxon-devpulse/blob/main/LICENSE) file included with the extension. Bundled libraries, icons, and fonts keep their own licenses, listed in [THIRD-PARTY-NOTICES.txt](https://github.com/cellaxon/cellaxon-devpulse/blob/main/THIRD-PARTY-NOTICES.txt).
