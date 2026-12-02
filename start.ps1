param(
    [switch]$Web,
    [switch]$Dev,
    [int]$Port = 8787
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

$FrontendDir = Join-Path $Root "frontend"
if (-not (Test-Path (Join-Path $FrontendDir "node_modules"))) {
    Write-Host "Installing frontend dependencies..." -ForegroundColor Cyan
    Push-Location $FrontendDir
    npm install
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    Pop-Location
}

if (-not $Dev -and -not (Test-Path (Join-Path $Root "frontend\dist\index.html"))) {
    Write-Host "Building React Studio frontend (frontend/dist)..." -ForegroundColor Cyan
    Push-Location $FrontendDir
    npm run build
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    Pop-Location
}

if ($Dev) {
    $DevUrl = "http://127.0.0.1:5173"
    $ViteOut = Join-Path $env:TEMP "klipadja-vite-out.log"
    $ViteErr = Join-Path $env:TEMP "klipadja-vite-err.log"
    Remove-Item $ViteOut, $ViteErr -Force -ErrorAction SilentlyContinue

    Write-Host "Starting Vite HMR dev server at $DevUrl..." -ForegroundColor Cyan
    $viteProc = Start-Process -FilePath "cmd.exe" `
        -ArgumentList "/c", "npm run dev" `
        -WorkingDirectory $FrontendDir `
        -WindowStyle Hidden `
        -RedirectStandardOutput $ViteOut `
        -RedirectStandardError $ViteErr `
        -PassThru

    try {
        $ready = $false
        for ($i = 0; $i -lt 40; $i++) {
            if ($viteProc.HasExited) {
                $errDetail = ""
                if (Test-Path $ViteErr) { $errDetail += (Get-Content $ViteErr -Raw) }
                if (Test-Path $ViteOut) { $errDetail += "`n" + (Get-Content $ViteOut -Raw) }
                throw "Vite exited prematurely (code $($viteProc.ExitCode)):`n$errDetail"
            }
            try {
                $resp = Invoke-WebRequest -Uri $DevUrl -UseBasicParsing -TimeoutSec 2
                if ($resp.StatusCode -ge 200) {
                    $ready = $true
                    break
                }
            } catch {
                Start-Sleep -Milliseconds 500
            }
        }
        if (-not $ready) {
            $errDetail = ""
            if (Test-Path $ViteErr) { $errDetail += (Get-Content $ViteErr -Raw) }
            if (Test-Path $ViteOut) { $errDetail += "`n" + (Get-Content $ViteOut -Raw) }
            throw "Vite dev server did not become ready on $DevUrl within 20s.`n$errDetail"
        }

        $env:KLIPADJA_PORT = "$Port"
        if ($Web) {
            Write-Host "Starting KlipAdja Server ($Port) + Vite HMR at $DevUrl" -ForegroundColor Green
            Start-Process $DevUrl
            cargo run -p klipadja-server
        } else {
            $env:KLIPADJA_DEV_URL = $DevUrl
            Write-Host "Starting KlipAdja Desktop with Vite HMR (backend: $Port, UI: $DevUrl)..." -ForegroundColor Green
            cargo run -p klipadja-desktop
        }
    } finally {
        Remove-Item Env:KLIPADJA_DEV_URL -ErrorAction SilentlyContinue
        Remove-Item Env:KLIPADJA_PORT -ErrorAction SilentlyContinue
        if ($viteProc -and -not $viteProc.HasExited) {
            & taskkill.exe /PID $viteProc.Id /T /F 2>$null | Out-Null
        }
        Remove-Item $ViteOut, $ViteErr -Force -ErrorAction SilentlyContinue
    }
} elseif ($Web) {
    $env:KLIPADJA_PORT = "$Port"
    Write-Host "Starting KlipAdja Web Studio at http://127.0.0.1:$Port" -ForegroundColor Green
    Start-Process "http://127.0.0.1:$Port"
    cargo run -p klipadja-server
} else {
    Write-Host "Starting KlipAdja Desktop (Tauri v2 + WebView2)..." -ForegroundColor Green
    cargo run -p klipadja-desktop
}
