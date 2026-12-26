# CELLAXON DevPulse User Guide

[한국어](README.ko.md) · [Online version](https://cellaxon.com/products/devpulse/)

CELLAXON DevPulse is a VS Code extension that analyzes Git repository activity by period, contributor, and team. It charts trends in commits and changed lines, weekday and hour patterns, and side-by-side contributor comparisons, and it can save the results as Markdown, CSV, or PDF reports. All analysis runs on your computer, and repository data is never uploaded.

![Repository Statistics](images/overview-en-dark-2026.png)

> The screenshots in this guide use a fictional sample repository. You will see your own repository and contributors.
> DevPulse shows observed Git activity. Commit counts, changed lines, and time distributions don't measure working hours, code quality, or individual productivity.

## Contents

1. [Getting started](#getting-started)
2. [Opening Repository Statistics](#opening-repository-statistics)
3. [Screen layout](#screen-layout)
4. [Periods and analysis options](#periods-and-analysis-options)
5. [Comparing contributors](#comparing-contributors)
6. [Grouping contributors](#grouping-contributors)
7. [Weekday and hour pattern](#weekday-and-hour-pattern)
8. [Changes by language and directory](#changes-by-language-and-directory)
9. [Detailed statistics table](#detailed-statistics-table)
10. [Exporting reports](#exporting-reports)
11. [Managing the cache](#managing-the-cache)
12. [Themes and languages](#themes-and-languages)
13. [Settings](#settings)
14. [Privacy](#privacy)
15. [Troubleshooting](#troubleshooting)

## Getting started

**Requirements**

- VS Code 1.106 or later (desktop)
- Git available on your `PATH`
- A Git repository opened in a trusted workspace

DevPulse is currently tested on Windows desktop. Virtual workspaces such as `vscode.dev` aren't supported, and macOS, Linux, WSL, Remote SSH, and Dev Containers haven't been fully tested yet.

**Installation**

In the Extensions view, search for *CELLAXON DevPulse* and select **Install**. It is published on the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=cellaxon.cellaxon-devpulse) and [Open VSX](https://open-vsx.org/extension/cellaxon/cellaxon-devpulse).

To install from a `.vsix` file instead, select **Views and More Actions** (`…`) at the top of the Extensions view, then **Install from VSIX…**. Reload VS Code if prompted.

## Opening Repository Statistics

In the **Source Control** view, find your repository in the **Repositories** list and select the graph icon on its row. If the sidebar is too narrow to show the icon, choose **DevPulse: Open Repository Statistics** from the `…` menu on the repository row. You can also run **DevPulse: Open Repository Statistics** from the Command Palette (`Ctrl+Shift+P`).

![Opening from the Command Palette](images/commands-en-dark-2026.png)

- Each repository is analyzed separately and opens in its own tab.
- By default, it shows the last 90 days, broken down by day. A large repository can take a while the first time; select **Cancel** to stop an analysis in progress.
- Results are saved in a local cache, so reopening it with the same options is much faster.

## Screen layout

| Area | What it shows |
|---|---|
| **Contributors** (left) | Everyone who committed to the repository. Select people to compare them or organize them into groups. The **You** badge marks the Git user on this computer (`user.email`) and any group that includes you |
| Header | Repository name, current view (Overall, Individual, or Compare), **Refresh**, the report format selector, and **Export** |
| Filters | Period, unit, scope, and whether merge commits are included |
| Summary | Commits, activity days, file changes, and added and deleted lines |
| Charts | Commit trend, added/deleted lines, and the weekday × hour heatmap |
| Changes by language and directory | Where the changed lines are, by language or directory |
| Detailed statistics | Values for each period in a table |

The right side of the filter bar shows the time zone, branch, HEAD commit, and how long the analysis took (or **SQLite cache** if cached results were used). The line below it lists the file patterns currently excluded from line and file statistics (see [Settings](#settings)).

## Periods and analysis options

- **Rolling period**: Recent days. The choices depend on the unit: last 7 or 14 days for hours; last 30, 90, or 365 days for days; last 90 or 365 days for weeks; last 365 days for months; and last 365 days or **All history** for years.
- **Calendar period**: This week, last week, this month, last month, this year, or last year. Weeks start on Monday.
- **Custom range**: Choose a start and end date, then select **Apply period**. The end date can't be in the future.
- **Unit**: Hour, day, week, month, or year. Each unit has a maximum period: 14 days for hours, 366 days for days, 5 years for weeks, 20 years for months, and no limit for years. The maximum for the current unit is shown above the period buttons.
- **Scope**: **Current branch** counts commits reachable from HEAD; **All refs** counts commits reachable from any branch or tag.
- **Merge**: Exclude or include merge commits.

Periods are based on when each commit was **authored** (its author date). Work that was rebased or cherry-picked later is still counted in the period when it was first written. Dates and hours follow the time zone of the computer running VS Code.

## Comparing contributors

Select one contributor to see their statistics, or two or more to compare them. Select **Show overall** to return to the repository-wide view.

![Comparing contributors](images/compare-en-dark-2026.png)

- Summary cards show each contributor's values side by side, and the trend chart draws one line per contributor.
- Added/deleted lines are split into a small chart for each contributor. They cover the same period, but each chart has its own scale.
- With **Include me when comparing multiple items** turned on, you're added as a separate item whenever you aren't already part of the comparison.
- Use the search box above the list to find contributors or groups by name.

If the same person committed with several email addresses, the repository's `.mailmap` merges them into one contributor. If you can't use `.mailmap`, put those identities in a group as described below.

## Grouping contributors

Group contributors by team or role to compare their combined activity.

![Comparing groups](images/groups-en-dark-2026.png)

1. Enter a **New group name**, choose a parent group if needed, and select **Add**.
2. Drag contributors or groups into a group. If you're using the keyboard, use the **Move** menu on each row.
3. Select a group to combine the activity of everyone in it, including its subgroups, into a single item.

- Use a group's menu to **Rename** or **Ungroup** it. Ungrouping moves its contributors and subgroups up one level; nothing is lost.
- DevPulse prevents selections that would count the same commit twice, such as a parent group together with one of its members.
- Groups are saved for each repository, and only in VS Code on this computer. DevPulse never changes your Git history or `.mailmap`.

## Weekday and hour pattern

The heatmap shows when commits happen most, by day of the week and hour of the day.

![Weekday × hour heatmap](images/heatmap-en-dark-2026.png)

- Choose **1 hour** or **3 hours** to set the bucket size.
- Turn on **Show values and totals** to show the commit count in each cell, with weekday and hour totals along the edges.
- **View heatmap as table** shows the same values as a table, which is easier to use with a screen reader or keyboard.
- Expand **Show separate hourly and weekday distributions** below the heatmap to see hour-of-day and day-of-week bar charts.

## Changes by language and directory

This section shows which languages and directories the changes were in. It covers the whole selected period, so changing the unit doesn't affect it.

![Changes by language and directory](images/breakdown-en-dark-2026.png)

- Choose **Language** or **Directory**. For directories, **One level** groups by top-level directory and **Two levels** goes one directory deeper, such as `packages/core`. Files directly in a top-level directory stay under that directory's name.
- The bars show the ten items with the most changed lines, and everything else is combined into one last bar. When comparing, each bar is divided by contributor or group.
- **View all items as table** lists every item with its commits, file changes, unique files, and added and deleted lines.
- **Commits** counts every commit that touched the item. One commit can touch several items, so these counts don't add up to the total.
- Languages are identified by file name and extension only. For example, `.c`, `.cpp`, and `.h` files are all counted as **C/C++**, and unrecognized files, including images, appear under **Other languages**.
- A renamed file is counted under its new path. Binary files count as file changes with no lines.

## Detailed statistics table

The table lists commits, file changes, unique files, and added and deleted lines for each period in the selected unit. When comparing, each contributor or group gets its own rows. Use the arrows at the top right to page through long tables.

![Detailed statistics](images/table-en-dark-2026.png)

- **File changes** adds up the number of files changed by each commit. **Unique files** counts the distinct files changed at least once in the period.
- A renamed file may be counted once under its old path and once under its new path.

## Exporting reports

Choose a format from the selector in the header, select **Export**, and pick where to save the file.

| Format | Contents |
|---|---|
| PDF report (2 pages) | Page 1: options, summary values, and key charts. Page 2: the weekday × hour heatmap with a value in every cell plus weekday, hour, and grand totals |
| Markdown | Options, a summary per contributor, the ten largest languages and directories, and detailed statistics per period |
| CSV detailed data | Every period row, hour-of-day, day-of-week, and weekday × hour distributions, and every language and directory, for further analysis in a spreadsheet |

- Reports contain the same values as the screen and list the file patterns excluded from line and file statistics.
- Markdown and CSV reports include names of directories in your repository, up to two levels deep. Check them before sharing a report outside your team. The PDF report doesn't include them.
- If you've changed the dates, **Export** is disabled until you select **Apply period** or **Discard changes**, so that the report always matches what you see.

## Managing the cache

Analysis results are compressed and stored in an SQLite file in VS Code's extension storage. In the **Source Control** view, the **DevPulse Cache** section shows the cache size for each repository and lets you manage it.

![DevPulse Cache view](images/cache-en-dark-2026.png)

- On a repository row: delete that repository's cache or open the cache location.
- In the view's title bar: **Refresh Cache List**, **Prune Old Cache** (removes entries by the age and size limits in [Settings](#settings)), and **Clear All Cache**.
- The cache is rebuilt automatically when the repository gets new commits or its `.mailmap` changes. **Refresh** in Repository Statistics always reanalyzes the repository and bypasses the cache.
- Clearing the cache doesn't touch your Git repository or your contributor groups.

## Themes and languages

DevPulse follows your VS Code color theme, including dark, light, and high contrast themes.

![Light theme](images/overview-en-light-2026.png)

The display language follows VS Code. English, Korean, Japanese, Simplified Chinese, Traditional Chinese, and Spanish are supported; other languages fall back to English. Exported reports use the same language.

## Settings

Open Settings (`Ctrl+,`) and search for *CELLAXON DevPulse*.

![DevPulse settings](images/settings-en-dark-2026.png)

| Setting | Default | Description |
|---|---|---|
| `cellaxonDevPulse.analysis.excludePatterns` | `package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`, `dist`, `build` | Repository-relative glob patterns excluded from line and file statistics. Commits that only touch excluded files are still counted. Supports `**`, `*`, and `?`, for example `**/dist/**` |
| `cellaxonDevPulse.cache.enabled` | `true` | Store analysis results in the local cache and reuse them. Reload the window after changing this |
| `cellaxonDevPulse.cache.autoPrune` | `true` | Remove old and least recently used cache entries automatically when the extension starts |
| `cellaxonDevPulse.cache.maxAgeDays` | `30` | Remove cache entries that haven't been used for this many days |
| `cellaxonDevPulse.cache.maxSizeMb` | `512` | Maximum cache size in MB (compressed). The least recently used entries are removed first |

## Privacy

- All analysis runs locally with Git commands. DevPulse needs no account or server and never sends repository data anywhere.
- Repository Statistics identifies repositories by name. The full path appears in the repository picker, the tooltip of a **DevPulse Cache** entry, some error messages, and the **DevPulse** output channel. After an export, the dashboard shows the full path of the saved file. Keep this in mind when you share your screen.
- Exported reports don't contain the full repository path. The local cache stores it to identify each repository.
- The cache doesn't store commit messages, per-file change history, or author email addresses.
- Exported reports stay on your computer until you move or share them.
- To remove stored data before uninstalling, run **Clear All Cache** from the title bar of the **DevPulse Cache** view.

## Troubleshooting

| Problem | Solution |
|---|---|
| The graph icon is missing | Check that you are using VS Code 1.106 or later and that the repository appears as a Git repository in **Source Control**. If the sidebar is narrow, use the `…` menu on the repository row or the Command Palette |
| Repository Statistics doesn't open | Check that Git is installed and the workspace is trusted. Errors appear in the **DevPulse** channel of the Output panel |
| The first analysis takes a long time | Large histories take a while the first time. Select **Cancel**, then try a shorter period or a larger unit. Later runs use the cache |
| A message says the unit "supports a maximum period" or "supports a maximum analysis period" | The period is too long for the selected unit. Shorten the period or switch to a larger unit, such as week, month, or year |
| One person appears as several contributors | Add a `.mailmap` to the repository or put those identities in one group |
| Results differ from earlier versions | Since 0.7.1, periods are based on the author date, and commits that only touch excluded files are now counted. See the extension's changelog for details |
| A warning says the DevPulse SQLite file is unavailable | DevPulse still works, but this session uses an in-memory cache. Reload the window. If the warning persists, run **Clear All Cache** from the title bar of the **DevPulse Cache** view |
