param(
    [switch]$InstallFfmpegWinget,
    [switch]$DownloadYtDlp,
    [switch]$DownloadFaceModel
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$BinDir = Join-Path $Root "bin"
$ModelsDir = Join-Path $Root "data\models"

New-Item -ItemType Directory -Force -Path $BinDir, $ModelsDir | Out-Null

if ($InstallFfmpegWinget) {
    Write-Host "Installing FFmpeg via winget (Gyan.FFmpeg)..." -ForegroundColor Cyan
    winget install Gyan.FFmpeg
}

if ($DownloadYtDlp) {
    $ytDest = Join-Path $BinDir "yt-dlp.exe"
    Write-Host "Downloading official yt-dlp.exe to $ytDest..." -ForegroundColor Cyan
    Invoke-WebRequest -Uri "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe" -OutFile $ytDest
}

if ($DownloadFaceModel) {
    $faceDest = Join-Path $ModelsDir "face_detection_yunet_2023mar.onnx"
    Write-Host "Downloading OpenCV Zoo YuNet AI face model to $faceDest..." -ForegroundColor Cyan
    Invoke-WebRequest -Uri "https://github.com/opencv/opencv_zoo/raw/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx" -OutFile $faceDest -UseBasicParsing
}

Write-Host "`n=== KlipAdja External Tools Checklist ===" -ForegroundColor Yellow
foreach ($tool in @("ffmpeg.exe", "ffprobe.exe", "yt-dlp.exe", "whisper-cli.exe")) {
    $local = Join-Path $BinDir $tool
    $inPath = Get-Command $tool -ErrorAction SilentlyContinue
    if (Test-Path $local) {
        Write-Host "[OK]   $tool -> $local" -ForegroundColor Green
    } elseif ($inPath) {
        Write-Host "[PATH] $tool -> $($inPath.Source)" -ForegroundColor Green
    } else {
        Write-Host "[MISS] $tool (place in $BinDir)" -ForegroundColor Red
    }
}

$models = Get-ChildItem $ModelsDir -Filter "*.bin" -ErrorAction SilentlyContinue
Write-Host "`n=== Whisper GGML Models ($ModelsDir) ===" -ForegroundColor Yellow
if ($models) {
    $models | ForEach-Object { Write-Host "[OK]   $($_.Name)" -ForegroundColor Green }
} else {
    Write-Host "[MISS] No .bin GGML models found." -ForegroundColor Red
    Write-Host "       Download e.g. ggml-medium.bin or ggml-large-v3-turbo-q5_0.bin from:" -ForegroundColor DarkGray
    Write-Host "       https://huggingface.co/ggerganov/whisper.cpp/tree/main" -ForegroundColor DarkGray
}

$faceModels = Get-ChildItem $ModelsDir -Filter "*.onnx" -ErrorAction SilentlyContinue
Write-Host "`n=== AI Face Detection Models (ONNX) ===" -ForegroundColor Yellow
if ($faceModels) {
    $faceModels | ForEach-Object { Write-Host "[OK]   $($_.Name)" -ForegroundColor Green }
} else {
    Write-Host "[MISS] No .onnx face detection model found (Follow Speaker / Detect Facecam will use heuristic fallback)." -ForegroundColor DarkYellow
    Write-Host "       Run: .\scripts\setup-tools.ps1 -DownloadFaceModel" -ForegroundColor DarkGray
}

Write-Host "`nOfficial tool releases:" -ForegroundColor Cyan
Write-Host "  - FFmpeg (Windows full/essentials): https://www.gyan.dev/ffmpeg/builds/"
Write-Host "  - yt-dlp: https://github.com/yt-dlp/yt-dlp/releases/latest"
Write-Host "  - whisper-cli.exe (CUDA 12 or Vulkan Windows release): https://github.com/ggerganov/whisper.cpp/releases"
Write-Host "  - YuNet AI face model (MIT): https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet"
