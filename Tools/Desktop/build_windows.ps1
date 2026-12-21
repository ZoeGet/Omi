param([string]$Python = "python", [string]$MbedTlsSource = "", [string]$OutputRoot = "")
$ErrorActionPreference = "Stop"
$version = (Get-Content -LiteralPath "$PSScriptRoot/package.json" -Raw -Encoding UTF8 | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$') { throw "Invalid package version" }
$tauri = Get-Content -LiteralPath "$PSScriptRoot/src-tauri/tauri.conf.json" -Raw -Encoding UTF8 | ConvertFrom-Json
$lockVersions = & node -p "const lock = require(process.argv[1]); [lock.version, lock.packages[''].version].join(' ')" "$PSScriptRoot/package-lock.json"
if ($LASTEXITCODE -ne 0 -or $lockVersions -cne "$version $version") { throw "Package lock version mismatch" }
$cargo = Get-Content -LiteralPath "$PSScriptRoot/src-tauri/Cargo.toml" -Raw -Encoding UTF8
if ($tauri.version -cne $version -or
    $cargo -cnotmatch ('(?m)^version = "' + [regex]::Escape($version) + '"\r?$')) {
    throw "Desktop version mismatch"
}
if (-not $OutputRoot) { $OutputRoot = Join-Path $PSScriptRoot "release/$version" }
$OutputRoot = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputRoot)
$releaseDirectory = Join-Path $OutputRoot "Omi"
$archive = Join-Path $OutputRoot "Omi-Windows-$version.zip"
$notes = Join-Path $PSScriptRoot "CHANGELOG.md"
$latest = Get-Content -LiteralPath $notes -Encoding UTF8 | Where-Object { $_ -match '^## ' } | Select-Object -First 1
if ($latest -cne "## $version") { throw "CHANGELOG.md must start with version $version" }
if ((Test-Path -LiteralPath $releaseDirectory) -or (Test-Path -LiteralPath $archive)) {
    throw "Package already exists. Use -OutputRoot with a fresh directory."
}
$toolsDirectory = Split-Path -Parent $PSScriptRoot
$buildDirectory = Join-Path $PSScriptRoot "build"
$helperDirectory = Join-Path $buildDirectory "helper/omi-device"
$cryptoArguments = @()
if ($MbedTlsSource) { $cryptoArguments = @("--source", $MbedTlsSource) }
& $Python (Join-Path $toolsDirectory "DeviceBridge/native/build_windows.py") @cryptoArguments
if ($LASTEXITCODE -ne 0) { throw "Pairing crypto build failed" }
& $Python -m PyInstaller --noconfirm --console --onedir --name omi-device `
    --distpath (Join-Path $buildDirectory "helper") --workpath (Join-Path $buildDirectory "pyinstaller") `
    --specpath $buildDirectory --paths $PSScriptRoot `
    --paths (Join-Path $toolsDirectory "DeviceBridge") --paths (Join-Path $toolsDirectory "CodexMonitor") `
    --add-binary "$(Join-Path $buildDirectory 'crypto/omi_pake.dll');." `
    --copy-metadata websocket-client --copy-metadata pyserial (Join-Path $PSScriptRoot "backend.py")
if ($LASTEXITCODE -ne 0) { throw "Device backend packaging failed" }
Push-Location $PSScriptRoot
try {
    & npm.cmd run tauri -- build --no-bundle
    if ($LASTEXITCODE -ne 0) { throw "Tauri build failed" }
    New-Item -ItemType Directory -Path $releaseDirectory | Out-Null
    Copy-Item -LiteralPath $helperDirectory -Destination $releaseDirectory -Recurse -Force
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot "src-tauri/target/release/omi-desktop.exe") `
        -Destination (Join-Path $releaseDirectory "Omi.exe") -Force
    Copy-Item -LiteralPath $helperDirectory -Destination (Join-Path $PSScriptRoot "src-tauri/target/release") -Recurse -Force
    $docs = Join-Path $releaseDirectory "docs"
    $licenses = Join-Path $releaseDirectory "licenses"
    New-Item -ItemType Directory -Path $docs, $licenses | Out-Null
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot "QUICK_START.md") -Destination (Join-Path $releaseDirectory "使用说明.md")
    Copy-Item -LiteralPath $notes -Destination $docs
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot "THIRD_PARTY_NOTICES.md") -Destination $licenses
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot "src-tauri/icons/README.md") -Destination (Join-Path $licenses "APP_ICON_SOURCE.md")
    Copy-Item -LiteralPath (Join-Path $toolsDirectory "../LICENSE") -Destination (Join-Path $licenses "LICENSE.txt")
    $sourceCommit = & git -C $toolsDirectory rev-parse HEAD
    if ($LASTEXITCODE -ne 0) { throw "Cannot identify source commit" }
    $sourceChanges = & git -C $toolsDirectory status --porcelain --untracked-files=normal
    if ($LASTEXITCODE -ne 0) { throw "Cannot inspect source worktree" }
    @(
        "Repository: https://github.com/ZoeGet/Omi"
        "Baseline commit: $sourceCommit"
        "Baseline source: https://github.com/ZoeGet/Omi/tree/$sourceCommit"
        "Working tree modified: $([bool]$sourceChanges)"
        "A modified worktree requires additional source changes to reproduce this package."
    ) | Set-Content -LiteralPath (Join-Path $docs "SOURCE_VERSION.txt") -Encoding UTF8
    & $Python (Join-Path $PSScriptRoot "collect_licenses.py") --output $licenses
    if ($LASTEXITCODE -ne 0) { throw "Dependency license collection failed" }
    Compress-Archive -LiteralPath $releaseDirectory -DestinationPath $archive
    $digest = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant()
    "$digest  $(Split-Path -Leaf $archive)" | Set-Content -LiteralPath (Join-Path $OutputRoot "SHA256SUMS.txt") -Encoding ASCII
    Write-Output $digest
    Write-Output $releaseDirectory
} finally {
    Pop-Location
}
