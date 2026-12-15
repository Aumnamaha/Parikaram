param(
  [switch]$WebOnly
)

$ErrorActionPreference = "Stop"
$root = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
Set-Location $root

if (-not (Test-Path "node_modules")) {
  Write-Host "Installing npm dependencies..." -ForegroundColor Cyan
  npm install
}

if ($WebOnly) {
  Write-Host "Starting Parikaram web UI (Vite)..." -ForegroundColor Cyan
  npm run dev
  exit $LASTEXITCODE
}

if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
  Write-Error "Rust/Cargo not found. Install Rust from https://rustup.rs and reopen PowerShell."
}

Write-Host "Starting Parikaram desktop app (Tauri + Vite)..." -ForegroundColor Cyan
npm run tauri dev
exit $LASTEXITCODE
