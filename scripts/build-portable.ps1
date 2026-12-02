param(
    [string]$OutDir = "dist-portable\KlipAdja-Portable",
    [switch]$SkipModels,
    [switch]$Zip,
    [switch]$AppOnly
)

$ErrorActionPreference = "Stop"

if ($AppOnly -and -not $PSBoundParameters.ContainsKey('OutDir')) {
    $OutDir = "dist-portable\KlipAdja-AppOnly"
}

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$TargetOutDir = if ([System.IO.Path]::IsPathRooted($OutDir)) {
    $OutDir
} else {
    Join-Path $RepoRoot $OutDir
}

function Invoke-Checked {
    param(
        [string]$Label,
        [scriptblock]$Command
    )
    Write-Host "==> $Label" -ForegroundColor Cyan
    & $Command
    if ($LASTEXITCODE -ne 0) {
        throw "$Label failed with exit code $LASTEXITCODE"
    }
}

Push-Location $RepoRoot
try {
    Invoke-Checked "Building frontend bundle (frontend/dist)" {
        npm --prefix frontend run build
    }

    $FrontendIndex = Join-Path $RepoRoot "frontend\dist\index.html"
    if (-not (Test-Path -LiteralPath $FrontendIndex -PathType Leaf)) {
        throw "Expected frontend build output missing: $FrontendIndex"
    }

    $DesktopExe = Join-Path $RepoRoot "target\release\klipadja-desktop.exe"
    $ServerExe = Join-Path $RepoRoot "target\release\klipadja-server.exe"

    if ($AppOnly) {
        Invoke-Checked "Building Rust release binary (klipadja-desktop, App-Only)" {
            cargo build --release -p klipadja-desktop
        }
        if (-not (Test-Path -LiteralPath $DesktopExe -PathType Leaf)) {
            throw "Release desktop binary not found: $DesktopExe"
        }
    } else {
        Invoke-Checked "Building Rust release binaries (klipadja-desktop, klipadja-server)" {
            cargo build --release -p klipadja-desktop -p klipadja-server
        }
        if (-not (Test-Path -LiteralPath $DesktopExe -PathType Leaf)) {
            throw "Release desktop binary not found: $DesktopExe"
        }
        if (-not (Test-Path -LiteralPath $ServerExe -PathType Leaf)) {
            throw "Release server binary not found: $ServerExe"
        }
    }

    Write-Host "==> Preparing portable directory: $TargetOutDir" -ForegroundColor Cyan
    if (Test-Path -LiteralPath $TargetOutDir) {
        Remove-Item -LiteralPath $TargetOutDir -Recurse -Force
    }

    $DestFrontendDist = Join-Path $TargetOutDir "frontend\dist"
    $DestBin = Join-Path $TargetOutDir "bin"
    $DestData = Join-Path $TargetOutDir "data"
    $DestFonts = Join-Path $DestData "fonts"
    $DestModels = Join-Path $DestData "models"
    $DestProjects = Join-Path $DestData "projects"

    New-Item -ItemType Directory -Path $DestFrontendDist, $DestBin, $DestFonts, $DestModels, $DestProjects -Force | Out-Null

    Copy-Item -LiteralPath $DesktopExe -Destination (Join-Path $TargetOutDir "KlipAdja.exe") -Force
    if (-not $AppOnly) {
        Copy-Item -LiteralPath $ServerExe -Destination (Join-Path $TargetOutDir "klipadja-server.exe") -Force
    }

    Write-Host "==> Copying frontend/dist..." -ForegroundColor Cyan
    Copy-Item -Path (Join-Path $RepoRoot "frontend\dist\*") -Destination $DestFrontendDist -Recurse -Force

    if ($AppOnly) {
        Write-Host "==> App-Only mode: keeping bin/ empty (tools not bundled)" -ForegroundColor Cyan
    } else {
        $SrcBin = Join-Path $RepoRoot "bin"
        if (Test-Path -LiteralPath $SrcBin -PathType Container) {
            Write-Host "==> Copying runtime tools (bin/)..." -ForegroundColor Cyan
            Copy-Item -Path (Join-Path $SrcBin "*") -Destination $DestBin -Recurse -Force
        }
    }

    $SrcFonts = Join-Path $RepoRoot "data\fonts"
    if (Test-Path -LiteralPath $SrcFonts -PathType Container) {
        Write-Host "==> Copying bundled fonts (data/fonts/)..." -ForegroundColor Cyan
        Copy-Item -Path (Join-Path $SrcFonts "*") -Destination $DestFonts -Recurse -Force
    }

    if ($AppOnly) {
        Write-Host "==> App-Only mode: keeping data/models/ empty (models not bundled)" -ForegroundColor Cyan
    } else {
        $SrcModels = Join-Path $RepoRoot "data\models"
        if (Test-Path -LiteralPath $SrcModels -PathType Container) {
            if ($SkipModels) {
                Write-Host "==> Copying lightweight ONNX models only (-SkipModels active)..." -ForegroundColor Cyan
                Get-ChildItem -LiteralPath $SrcModels -Filter "*.onnx" -File | ForEach-Object {
                    Copy-Item -LiteralPath $_.FullName -Destination $DestModels -Force
                }
            } else {
                Write-Host "==> Copying all AI models (data/models/)..." -ForegroundColor Cyan
                Copy-Item -Path (Join-Path $SrcModels "*") -Destination $DestModels -Recurse -Force
            }
        }
    }

    if (-not $AppOnly) {
        $StartWebBat = @'
@echo off
setlocal
cd /d "%~dp0"
start "" "http://127.0.0.1:8787"
"%~dp0klipadja-server.exe"
'@
        Set-Content -LiteralPath (Join-Path $TargetOutDir "Start-KlipAdja-Web.bat") -Value $StartWebBat -Encoding ASCII
    }

    if ($AppOnly) {
        $ReadmePortable = @'
KlipAdja Studio - App-Only Edition (Windows x64)
=================================================

Paket ini hanya berisi aplikasi utama + UI + font (tanpa FFmpeg, yt-dlp, whisper-cli, CUDA DLLs, dan model AI).
Seluruh aset & data disimpan di sebelah KlipAdja.exe (tidak menulis ke %APPDATA% / %LOCALAPPDATA%).

Cara Menjalankan:
1. Double-click "KlipAdja.exe".
   Prasyarat Windows: Microsoft Edge WebView2 Runtime (sudah terpasang default di Windows 11 & mayoritas Windows 10).

Menambahkan Tools & Model Sendiri:
- Letakkan tools eksternal ke folder "bin\" di sebelah KlipAdja.exe (atau atur path-nya lewat menu Settings):
  * ffmpeg.exe
  * ffprobe.exe
  * yt-dlp.exe
  * whisper-cli.exe (+ whisper.dll, ggml*.dll, CUDA/SDL2 DLLs jika pakai GPU/CUDA)
- Letakkan model AI ke folder "data\models\":
  * Model Whisper GGML (contoh: ggml-large-v3-turbo-q5_0.bin)
  * Model Face Detection ONNX (contoh: face_detection_yunet_2023mar.onnx)

Struktur Folder:
- KlipAdja.exe      : Aplikasi desktop utama
- frontend\dist\    : Asset UI produksi
- bin\              : Folder kosong siap diisi ffmpeg, ffprobe, yt-dlp, whisper-cli & DLL
- data\fonts\       : Font subtitle & hook overlay
- data\models\      : Folder kosong siap diisi model Whisper (.bin) & Face (.onnx)
- data\projects\    : Workspace project & hasil clip export
- data\webview2\    : Cache/profil WebView2 lokal (otomatis dibuat di sini)
- data\klipadja.db  : Database lokal (otomatis dibuat saat pertama dijalankan)
- data\settings.json: Konfigurasi lokal (otomatis dibuat saat pertama menyimpan Settings)
'@
    } else {
        $ReadmePortable = @'
KlipAdja Studio - Portable Edition (Windows x64)
=================================================

Cara Menjalankan (How to Run):
1. Desktop App (Recommended):
   Double-click "KlipAdja.exe".
   Prasyarat Windows: Microsoft Edge WebView2 Runtime (sudah terpasang default di Windows 11 & mayoritas Windows 10).

2. Browser / Web Mode (Optional):
   Double-click "Start-KlipAdja-Web.bat" untuk menjalankan server lokal di http://127.0.0.1:8787 dan membukanya di browser.

Struktur Folder Portable:
- KlipAdja.exe             : Aplikasi desktop utama
- klipadja-server.exe      : Backend server standalone
- frontend\dist\           : Asset UI produksi
- bin\                     : FFmpeg, FFprobe, yt-dlp, whisper-cli & CUDA/CPU DLLs
- data\fonts\              : Font subtitle & hook overlay
- data\models\             : Model Whisper GGML & YuNet face detection (.onnx)
- data\projects\           : Workspace project & hasil clip export
- data\klipadja.db         : Dibuat otomatis saat pertama dijalankan
- data\settings.json       : Dibuat otomatis saat pertama menyimpan pengaturan

Catatan Portabilitas:
Seluruh data disimpan relatif terhadap folder aplikasi ini. Anda bebas memindahkan atau menyalin folder KlipAdja-Portable ke drive lain atau PC lain tanpa instalasi.
'@
    }
    Set-Content -LiteralPath (Join-Path $TargetOutDir "README-PORTABLE.txt") -Value $ReadmePortable -Encoding UTF8

    if ($Zip) {
        $ZipPath = "$TargetOutDir.zip"
        if (Test-Path -LiteralPath $ZipPath) {
            Remove-Item -LiteralPath $ZipPath -Force
        }
        Write-Host "==> Creating zip archive: $ZipPath" -ForegroundColor Cyan
        $ParentDir = Split-Path -Path $TargetOutDir -Parent
        $FolderName = Split-Path -Path $TargetOutDir -Leaf
        Push-Location $ParentDir
        try {
            if (Get-Command "tar.exe" -ErrorAction SilentlyContinue) {
                & tar.exe -a -cf $ZipPath $FolderName
                if ($LASTEXITCODE -ne 0) {
                    throw "tar.exe failed with exit code $LASTEXITCODE"
                }
            } else {
                Compress-Archive -Path $TargetOutDir -DestinationPath $ZipPath -CompressionLevel Optimal
            }
        } finally {
            Pop-Location
        }
    }

    $AllFiles = Get-ChildItem -LiteralPath $TargetOutDir -Recurse -File
    $TotalBytes = ($AllFiles | Measure-Object -Property Length -Sum).Sum
    $TotalMB = [math]::Round($TotalBytes / 1MB, 2)
    $TotalGB = [math]::Round($TotalBytes / 1GB, 2)

    Write-Host ""
    Write-Host "Portable build complete!" -ForegroundColor Green
    Write-Host "  Output : $TargetOutDir"
    Write-Host "  Files  : $($AllFiles.Count)"
    Write-Host "  Size   : $TotalMB MB ($TotalGB GB)"
} finally {
    Pop-Location
}
