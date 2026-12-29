<#
.SYNOPSIS
    Install or link the ulanzi-ahk-runner plugin into Ulanzi Studio's Plugins directory.

.PARAMETER Symlink
    Create a directory symbolic link (or junction) instead of copying files for live development.

.PARAMETER TargetDir
    Override the destination UlanziDeck Plugins directory.
#>
[CmdletBinding()]
param(
    [switch]$Symlink,
    [string]$TargetDir = (Join-Path $env:APPDATA "Ulanzi\UlanziDeck\Plugins")
)

$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$pluginName = "com.ballban.ahkrunner.ulanziPlugin"
$sourcePath = Join-Path $repoRoot $pluginName
$destPath = Join-Path $TargetDir $pluginName

if (-not (Test-Path -LiteralPath $sourcePath)) {
    throw "Plugin directory not found: $sourcePath"
}

$nodeModulesPath = Join-Path $sourcePath "node_modules\ws"
if (-not (Test-Path -LiteralPath $nodeModulesPath)) {
    Write-Host "[install-dev] Installing production dependencies (ws)..." -ForegroundColor Cyan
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

if (-not (Test-Path -LiteralPath $TargetDir)) {
    New-Item -ItemType Directory -Force -Path $TargetDir | Out-Null
}

if (Test-Path -LiteralPath $destPath) {
    Write-Host "[install-dev] Removing existing target: $destPath" -ForegroundColor Yellow
    $existing = Get-Item -LiteralPath $destPath -Force
    if ($existing.Attributes -band [IO.FileAttributes]::ReparsePoint) {
        [IO.Directory]::Delete($destPath)
    } else {
        Remove-Item -LiteralPath $destPath -Recurse -Force
    }
}

if ($Symlink) {
    try {
        New-Item -ItemType SymbolicLink -Path $destPath -Target $sourcePath | Out-Null
        Write-Host "[install-dev] Created symbolic link:" -ForegroundColor Green
    } catch {
        Write-Host "[install-dev] Symbolic link requires elevated privileges; falling back to Junction..." -ForegroundColor Yellow
        New-Item -ItemType Junction -Path $destPath -Target $sourcePath | Out-Null
        Write-Host "[install-dev] Created directory junction:" -ForegroundColor Green
    }
} else {
    Copy-Item -LiteralPath $sourcePath -Destination $destPath -Recurse -Force
    Write-Host "[install-dev] Copied plugin to:" -ForegroundColor Green
}

Write-Host "  $destPath" -ForegroundColor White
Write-Host ""
Write-Host "Next steps:" -ForegroundColor Cyan
Write-Host "  1. Restart Ulanzi Studio (or reload plugins)."
Write-Host "  2. Find 'AHK Runner' -> 'AHK Script Toggle' and drag it onto a key."
Write-Host "  3. Configure the .ahk script path in the right-hand Property Inspector."
