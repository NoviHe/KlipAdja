param(
    [switch]$Web,
    [int]$Port = 8787
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

if (-not (Test-Path (Join-Path $Root "frontend\dist\index.html"))) {
    Write-Host "Building React Studio frontend (frontend/dist)..." -ForegroundColor Cyan
    Push-Location (Join-Path $Root "frontend")
    if (-not (Test-Path "node_modules")) {
        npm install
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    }
    npm run build
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    Pop-Location
}

if ($Web) {
    $env:KLIPADJA_PORT = "$Port"
    Write-Host "Starting KlipAdja Web Studio at http://127.0.0.1:$Port" -ForegroundColor Green
    Start-Process "http://127.0.0.1:$Port"
    cargo run -p klipadja-server
} else {
    Write-Host "Starting KlipAdja Desktop (Tauri v2 + WebView2)..." -ForegroundColor Green
    cargo run -p klipadja-desktop
}
