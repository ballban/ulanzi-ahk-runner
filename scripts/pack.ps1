<#
.SYNOPSIS
    Package the ulanzi-ahk-runner plugin into a distributable .zip archive.

.PARAMETER OutputDir
    Directory to write the packaged zip archive into. Defaults to <repo>/dist.

.PARAMETER SkipInstall
    Skip checking/installing production npm dependencies inside the plugin directory.
#>
[CmdletBinding()]
param(
    [string]$OutputDir = (Join-Path (Split-Path -Parent $PSScriptRoot) "dist"),
    [switch]$SkipInstall
)

$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$pluginName = "com.ballban.ahkrunner.ulanziPlugin"
$sourcePath = Join-Path $repoRoot $pluginName
$licensePath = Join-Path $repoRoot "LICENSE"
$manifestPath = Join-Path $sourcePath "manifest.json"
$packagePath = Join-Path $sourcePath "package.json"

if (-not (Test-Path -LiteralPath $sourcePath)) {
    throw "Plugin directory not found: $sourcePath"
}

$manifest = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
$pkg = Get-Content -LiteralPath $packagePath -Raw -Encoding UTF8 | ConvertFrom-Json

if ($manifest.Version -ne $pkg.version) {
    throw "Version mismatch: manifest.json ($($manifest.Version)) != package.json ($($pkg.version))"
}

$version = $manifest.Version

if (-not $SkipInstall) {
    $nodeModulesPath = Join-Path $sourcePath "node_modules\ws"
    if (-not (Test-Path -LiteralPath $nodeModulesPath)) {
        Write-Host "[pack] Installing production dependencies (ws)..." -ForegroundColor Cyan
        Push-Location $sourcePath
        try {
            npm install --omit=dev
            if ($LASTEXITCODE -ne 0) {
                throw "npm install failed with exit code $LASTEXITCODE"
            }
        } finally {
            Pop-Location
        }
    }
}

$nodeModulesCheck = Join-Path $sourcePath "node_modules\ws"
if (-not (Test-Path -LiteralPath $nodeModulesCheck)) {
    throw "Missing production dependency 'node_modules\ws' in $sourcePath. Run 'npm install --omit=dev' first."
}

New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null

$stagingRoot = Join-Path $OutputDir ".staging-$pluginName"
$stagingPlugin = Join-Path $stagingRoot $pluginName
$zipName = "$pluginName.zip"
$zipPath = Join-Path $OutputDir $zipName

if (Test-Path -LiteralPath $stagingRoot) {
    Remove-Item -LiteralPath $stagingRoot -Recurse -Force
}
if (Test-Path -LiteralPath $zipPath) {
    Remove-Item -LiteralPath $zipPath -Force
}

try {
    New-Item -ItemType Directory -Force -Path $stagingRoot | Out-Null
    Copy-Item -LiteralPath $sourcePath -Destination $stagingPlugin -Recurse -Force

    # Remove transient/OS junk files if any exist
    Get-ChildItem -LiteralPath $stagingPlugin -Recurse -Force -File |
        Where-Object { $_.Name -in @(".DS_Store", "Thumbs.db", "desktop.ini") -or $_.Extension -in @(".log", ".tmp") } |
        Remove-Item -Force

    # Include LICENSE notice inside distributed bundle
    if (Test-Path -LiteralPath $licensePath) {
        Copy-Item -LiteralPath $licensePath -Destination (Join-Path $stagingPlugin "LICENSE") -Force
    }

    # Verify all manifest icon paths exist inside the staged bundle
    $iconPaths = @(
        $manifest.Icon,
        $manifest.CategoryIcon
    ) + ($manifest.Actions | ForEach-Object {
        $_.Icon
        $_.States | ForEach-Object { $_.Image }
    }) | Where-Object { $_ } | Select-Object -Unique

    foreach ($rel in $iconPaths) {
        $full = Join-Path $stagingPlugin ($rel -replace '/', '\')
        if (-not (Test-Path -LiteralPath $full)) {
            throw "Icon referenced in manifest.json is missing: $rel"
        }
    }

    Compress-Archive -Path $stagingPlugin -DestinationPath $zipPath -CompressionLevel Optimal -Force
} finally {
    if (Test-Path -LiteralPath $stagingRoot) {
        Remove-Item -LiteralPath $stagingRoot -Recurse -Force
    }
}

$zipItem = Get-Item -LiteralPath $zipPath
$hash = (Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash.ToLowerInvariant()
$sizeKB = [Math]::Round($zipItem.Length / 1KB, 1)

Write-Host "[pack] Packaged successfully!" -ForegroundColor Green
Write-Host "  Version : $version"
Write-Host "  Output  : $zipPath"
Write-Host "  Size    : $sizeKB KB ($($zipItem.Length) bytes)"
Write-Host "  SHA-256 : $hash"
