param(
    [string]$PortableDir = "dist-portable\KlipAdja-Portable",
    [string]$OutDir = "dist-installer",
    [string]$AppVersion = "0.1.0",
    [switch]$SkipModels,
    [switch]$SkipPortableBuild,
    [switch]$AppOnly
)

$ErrorActionPreference = "Stop"

if ($AppOnly -and -not $PSBoundParameters.ContainsKey('PortableDir')) {
    $PortableDir = "dist-portable\KlipAdja-AppOnly"
}

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path

function Resolve-RepoRelative {
    param([string]$PathValue)
    if ([System.IO.Path]::IsPathRooted($PathValue)) {
        return $PathValue
    }
    return (Join-Path $RepoRoot $PathValue)
}

function Find-Iscc {
    $cmd = Get-Command "ISCC.exe" -ErrorAction SilentlyContinue
    if ($cmd) {
        return $cmd.Source
    }
    $candidates = @(
        "C:\Program Files (x86)\Inno Setup 6\ISCC.exe",
        "C:\Program Files\Inno Setup 6\ISCC.exe",
        (Join-Path $env:LOCALAPPDATA "Programs\Inno Setup 6\ISCC.exe")
    )
    foreach ($candidate in $candidates) {
        if ($candidate -and (Test-Path -LiteralPath $candidate -PathType Leaf)) {
            return $candidate
        }
    }
    throw "ISCC.exe (Inno Setup 6) not found. Install JRSoftware.InnoSetup or add ISCC.exe to PATH."
}

$ResolvedPortableDir = Resolve-RepoRelative $PortableDir
$ResolvedOutDir = Resolve-RepoRelative $OutDir

if (-not $SkipPortableBuild) {
    $PortableScript = Join-Path $PSScriptRoot "build-portable.ps1"
    Write-Host "==> Running portable build to refresh binaries and assets..." -ForegroundColor Cyan
    & $PortableScript -OutDir $ResolvedPortableDir -SkipModels:$SkipModels -AppOnly:$AppOnly
    if ($LASTEXITCODE -ne 0) {
        throw "build-portable.ps1 failed with exit code $LASTEXITCODE"
    }
}

if (-not (Test-Path -LiteralPath (Join-Path $ResolvedPortableDir "KlipAdja.exe") -PathType Leaf)) {
    throw "Portable build directory incomplete (missing KlipAdja.exe): $ResolvedPortableDir"
}

$Iscc = Find-Iscc
New-Item -ItemType Directory -Path $ResolvedOutDir -Force | Out-Null

$IssPath = Join-Path $PSScriptRoot "installer.iss"
Write-Host "==> Compiling Inno Setup installer with $Iscc..." -ForegroundColor Cyan
$IsccArgs = @(
    "/DSourceDir=$ResolvedPortableDir",
    "/DOutputDir=$ResolvedOutDir",
    "/DAppVersion=$AppVersion"
)
if ($AppOnly) {
    $IsccArgs += "/DAppOnly=1"
}
& $Iscc @IsccArgs $IssPath
if ($LASTEXITCODE -ne 0) {
    throw "ISCC.exe failed with exit code $LASTEXITCODE"
}

$ExpectedName = if ($AppOnly) {
    "KlipAdja-Setup-$AppVersion-x64-AppOnly.exe"
} else {
    "KlipAdja-Setup-$AppVersion-x64.exe"
}
$InstallerExe = Join-Path $ResolvedOutDir $ExpectedName
if (-not (Test-Path -LiteralPath $InstallerExe -PathType Leaf)) {
    throw "Expected installer executable not found: $InstallerExe"
}

$Info = Get-Item -LiteralPath $InstallerExe
$SizeMB = [math]::Round($Info.Length / 1MB, 2)
$SizeGB = [math]::Round($Info.Length / 1GB, 2)

Write-Host ""
Write-Host "Installer build complete!" -ForegroundColor Green
Write-Host "  Output : $InstallerExe"
Write-Host "  Size   : $SizeMB MB ($SizeGB GB)"
