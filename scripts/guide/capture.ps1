# 사용 안내서(docs/guide)의 화면을 찍는다.
#
# 쓰는 법(저장소 위치에서): npm run package; pwsh -File scripts/guide/capture.ps1
#
# - scripts/guide/create-demo-repository.mjs로 가상의 저장소(.capture/demo/aurora-shop)를 만들고 그 저장소를 연다.
#   실제 사람·저장소 이름이나 사용자 폴더 경로가 화면에 나오지 않는다.
# - 만든 VSIX를 따로 만든 VS Code 프로필(.capture/ext, .capture/user-*)에 깔아 쓴다. 평소 VS Code 설정·확장과
#   섞이지 않고 "Extension Development Host" 제목도 붙지 않는다.
# - DEVPULSE_CAPTURE_SCENE으로 장면을 고른다(src/extension/capture-scene.ts). 장면마다 프로필을 새로 만들고 VS Code 창을
#   띄워 크기를 맞춘 뒤 PrintWindow로 찍고 닫는다(창이 잠깐 화면에 보인다).
# - VS Code 메뉴는 영어 그대로 두고 DevPulse 화면만 장면 언어로 보인다(DEVPULSE_CAPTURE_LOCALE). 참고 안내서와 같은 방식이다.
# - UI가 바뀐 장면만 다시 찍으려면 -Scenes로 고른다. 예:
#     pwsh -File scripts/guide/capture.ps1 -Scenes 'heatmap,table' -Locales ko
param(
    [string[]]$Scenes = @('overview', 'commands', 'compare', 'groups', 'heatmap', 'breakdown', 'table', 'cache', 'settings'),
    [string[]]$Locales = @('en', 'ko'),
    [string[]]$Themes = @('Dark 2026'),
    [string]$Out = 'docs/guide/images',
    [int]$Width = 1600,
    [int]$Height = 1000,
    [int]$Settle = 1,
    [int]$ReadyTimeout = 120,
    [switch]$KeepRepository
)

$ErrorActionPreference = 'Stop'
# `pwsh -File`로 부르면 쉼표 목록이 한 덩어리로 온다. 나눈다.
$Scenes = @($Scenes | ForEach-Object { $_ -split ',' } | Where-Object { $_ })
$Locales = @($Locales | ForEach-Object { $_ -split ',' } | Where-Object { $_ })
$Themes = @($Themes | ForEach-Object { $_ -split ',' } | Where-Object { $_ })
$root = Split-Path (Split-Path $PSScriptRoot)
$work = Join-Path $root '.capture'
$extensions = Join-Path $work 'ext'
$vscodeDir = Join-Path $env:LOCALAPPDATA 'Programs\Microsoft VS Code'
$codeExe = Join-Path $vscodeDir 'Code.exe'
$cli = Join-Path $vscodeDir 'bin\code.cmd'
$workspace = Join-Path $work 'demo\aurora-shop'
$outDir = Join-Path $root $Out
New-Item -ItemType Directory -Force $work, $outDir, $extensions | Out-Null

if (-not $KeepRepository -or -not (Test-Path $workspace)) {
    & node (Join-Path $PSScriptRoot 'create-demo-repository.mjs') $workspace
    if ($LASTEXITCODE -ne 0) { throw '데모 저장소를 만들지 못했습니다.' }
}

$version = (Get-Content (Join-Path $root 'package.json') | ConvertFrom-Json).version
$vsix = Join-Path $root "dist\cellaxon-devpulse-$version.vsix"
if (-not (Test-Path $vsix)) { throw "VSIX가 없습니다($vsix). 먼저 npm run package를 실행하세요." }
& $cli --extensions-dir $extensions --install-extension $vsix --force | Out-Null

# DevPulse는 시작할 때 켜지지 않으므로, 캡처 프로필에만 까는 보조 확장이 DevPulse 명령 하나를 불러 깨운다.
$helper = Join-Path $work 'devpulse-guide-capture-helper.vsix'
Push-Location (Join-Path $PSScriptRoot 'capture-helper')
try {
    # vsce는 확인 질문(예: LICENSE 없음)을 할 수 있어 'y'를 넘긴다.
    'y' | & node (Join-Path $root 'node_modules\@vscode\vsce\vsce') package --allow-missing-repository --skip-license -o $helper 2>&1 | Out-Null
    if ($LASTEXITCODE -ne 0) { throw '캡처 보조 확장을 만들지 못했습니다.' }
} finally { Pop-Location }
& $cli --extensions-dir $extensions --install-extension $helper --force | Out-Null


Add-Type -AssemblyName System.Drawing
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class DevPulseWin {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hgt, uint flags);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr hdc, uint flags);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
}
'@

function Save-Window([IntPtr]$handle, [string]$path) {
    $r = New-Object DevPulseWin+RECT
    [DevPulseWin]::GetWindowRect($handle, [ref]$r) | Out-Null
    $bitmap = New-Object System.Drawing.Bitmap ($r.Right - $r.Left), ($r.Bottom - $r.Top)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $hdc = $graphics.GetHdc()
    # PW_RENDERFULLCONTENT(2): Chromium 창의 내용까지 그린다.
    [DevPulseWin]::PrintWindow($handle, $hdc, 2) | Out-Null
    $graphics.ReleaseHdc($hdc)
    $graphics.Dispose()
    $bitmap.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
    $bitmap.Dispose()
}

# 화면 배율이 100%가 아니어도 창 크기를 실제 픽셀로 다룬다(-4: PER_MONITOR_AWARE_V2).
# VS Code도 아래에서 배율 1로 띄운다. 둘 중 하나라도 빠지면 배율이 큰 PC에서 화면이 잘린다.
[DevPulseWin]::SetThreadDpiAwarenessContext([IntPtr]-4) | Out-Null

foreach ($theme in $Themes) {
    $themeSlug = ($theme.ToLower() -replace '[^a-z0-9]+', '-').Trim('-')
    foreach ($locale in $Locales) {
        foreach ($scene in $Scenes) {
            # 장면마다 새 프로필을 써서 앞 장면의 편집기·뷰 상태가 남지 않게 한다.
            $userDir = Join-Path $work "user-$locale-$themeSlug-$scene"
            if (Test-Path $userDir) { Remove-Item $userDir -Recurse -Force }
            $settingsDir = Join-Path $userDir 'User'
            New-Item -ItemType Directory -Force $settingsDir | Out-Null
            @{
                'workbench.colorTheme'                         = $theme
                'workbench.startupEditor'                      = 'none'
                'workbench.tips.enabled'                       = $false
                'workbench.secondarySideBar.defaultVisibility' = 'hidden'
                'workbench.layoutControl.enabled'              = $false
                'window.restoreWindows'                        = 'none'
                'window.commandCenter'                         = $true
                'chat.disableAIFeatures'                       = $true
                'security.workspace.trust.enabled'             = $false
                'update.mode'                                  = 'none'
                'telemetry.telemetryLevel'                     = 'off'
                'extensions.ignoreRecommendations'             = $true
                'git.openRepositoryInParentFolders'            = 'never'
                'editor.minimap.enabled'                       = $false
                'scm.alwaysShowRepositories'                   = $true
                'git.showActionButton'                         = @{ commit = $false; publish = $false; sync = $false }
                'git.autofetch'                                = $false
            } | ConvertTo-Json | Set-Content -Encoding utf8 (Join-Path $settingsDir 'settings.json')
            @{ 'locale' = $locale } | ConvertTo-Json | Set-Content -Encoding utf8 (Join-Path $userDir 'argv.json')

            $env:DEVPULSE_CAPTURE_SCENE = $scene
            # 장면이 준비되면 확장이 이 파일을 만든다(src/extension/capture-scene.ts).
            $ready = Join-Path $work "ready-$locale-$themeSlug-$scene.txt"
            Remove-Item $ready -ErrorAction SilentlyContinue
            $env:DEVPULSE_CAPTURE_READY = $ready
            # 이 VS Code에 맞는 언어 팩이 없을 수 있어, DevPulse 화면 언어는 따로 정한다(VS Code 메뉴는 언어 팩을 따른다).
            $env:DEVPULSE_CAPTURE_LOCALE = $locale
            $process = Start-Process $codeExe -PassThru -ArgumentList @(
                '--user-data-dir', "`"$userDir`"",
                '--extensions-dir', "`"$extensions`"",
                '--locale', $locale,
                '--force-device-scale-factor=1', '--new-window', '--skip-welcome', '--skip-release-notes', '--disable-workspace-trust',
                "`"$workspace`""
            )
            $handle = [IntPtr]::Zero
            for ($i = 0; $i -lt 120 -and $handle -eq [IntPtr]::Zero; $i++) {
                Start-Sleep -Milliseconds 500
                $process.Refresh()
                $handle = $process.MainWindowHandle
            }
            if ($handle -eq [IntPtr]::Zero) { throw "VS Code 창을 찾지 못했습니다($scene)." }
            [DevPulseWin]::ShowWindow($handle, 9) | Out-Null
            [DevPulseWin]::SetWindowPos($handle, [IntPtr]::Zero, 0, 0, $Width, $Height, 0x0040) | Out-Null
            [DevPulseWin]::SetForegroundWindow($handle) | Out-Null
            $deadline = (Get-Date).AddSeconds($ReadyTimeout)
            while (-not (Test-Path $ready) -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 500 }
            if (-not (Test-Path $ready)) { Write-Warning "장면 준비 신호가 오지 않았습니다($scene, $locale). 그대로 찍습니다." }
            Start-Sleep -Seconds $Settle
            $file = Join-Path $outDir "$scene-$locale-$themeSlug.png"
            Save-Window $handle $file
            Write-Host "saved $file"
            & taskkill /PID $process.Id /T /F | Out-Null
            Start-Sleep -Seconds 2
        }
    }
}
Remove-Item Env:DEVPULSE_CAPTURE_SCENE, Env:DEVPULSE_CAPTURE_LOCALE, Env:DEVPULSE_CAPTURE_READY -ErrorAction SilentlyContinue
