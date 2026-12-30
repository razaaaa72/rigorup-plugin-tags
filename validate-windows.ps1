# Checks this copy of the RigorUp plugin on a Windows computer. It installs nothing into the real Antigravity, uses no
# RigorUp account and sends nothing: it works in a throwaway folder and removes it.
# Run:  powershell -ExecutionPolicy Bypass -File .\validate-windows.ps1 [-Stable <folder of plugin 0.15.0>] [-Quick]
param([string]$Stable = '', [switch]$Quick)
$ErrorActionPreference = 'Stop'
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host 'node was not found. Install Node.js 22.13 or later, open a new window and run this again.' -ForegroundColor Yellow
  exit 1
}
if (-not (Get-Command agy -ErrorAction SilentlyContinue)) {
  Write-Host 'agy was not found. Install the Antigravity command line tool, open a new window and run this again.' -ForegroundColor Yellow
  exit 1
}
$list = @((Join-Path $PSScriptRoot 'server\scripts\validate-install.js'), '--report', [Environment]::GetFolderPath('Desktop'))
if ($Stable) { $list += @('--stable', $Stable.TrimEnd('\')) }
if ($Quick) { $list += '--quick' }
& node @list
$code = $LASTEXITCODE
if ($code -eq 0) { Write-Host 'Send the report file on the Desktop to the team.' -ForegroundColor Green }
else { Write-Host 'Some checks failed. Send the report file on the Desktop to the team; do not install this version yet.' -ForegroundColor Yellow }
exit $code
