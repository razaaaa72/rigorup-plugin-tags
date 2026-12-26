# Installs or updates the Rigorup plugin from this folder (Windows).
# Run it with Antigravity closed: double-click update.cmd, or run .\update.ps1 in PowerShell.
param([switch]$Local)
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot

function Stop-WithMessage([string]$message) {
  Write-Host $message -ForegroundColor Yellow
  exit 1
}

if (Get-Process -Name 'Antigravity' -ErrorAction SilentlyContinue) {
  Stop-WithMessage 'Antigravity is open. Close it completely (every window), then run update again.'
}
foreach ($tool in 'git', 'node', 'agy') {
  if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
    Stop-WithMessage "$tool was not found. Install it (see README.md, Install), then run update again."
  }
}

if (-not $Local) {
  Write-Host 'Downloading the latest version on this branch...'
  git -C $here pull --ff-only
  if ($LASTEXITCODE -ne 0) {
    Stop-WithMessage 'Could not download the update. Check the branch upstream, internet connection and GitHub sign-in, or use -Local.'
  }
}
$stage = Join-Path ([IO.Path]::GetTempPath()) ("rigorup-plugin-" + [Guid]::NewGuid().ToString('N'))
$target = Join-Path $stage 'rigorup'
try {
  git -C $here diff --quiet
  if ($LASTEXITCODE -ne 0) { Stop-WithMessage 'Commit or save tracked changes before installing.' }
  git -C $here diff --cached --quiet
  if ($LASTEXITCODE -ne 0) { Stop-WithMessage 'Commit or save staged changes before installing.' }
  New-Item -ItemType Directory -Path $stage -Force | Out-Null
  $archive = Join-Path $stage 'plugin.zip'
  git -C $here archive --format=zip --output=$archive HEAD
  if ($LASTEXITCODE -ne 0) { Stop-WithMessage 'Could not prepare the plugin archive.' }
  Expand-Archive -Path $archive -DestinationPath $target
  Remove-Item $archive
  node (Join-Path $target 'server/scripts/check-runtime.js')
  if ($LASTEXITCODE -ne 0) { Stop-WithMessage 'The staged plugin runtime did not pass validation.' }
  # Tells the plugin where this folder is, so its update notice can point here.
  [IO.File]::WriteAllText((Join-Path $target 'install-source.json'), (@{ dir = $here } | ConvertTo-Json))
  agy plugin install $target
  if ($LASTEXITCODE -ne 0) { Stop-WithMessage 'Antigravity could not install the plugin. Make sure it is closed, then run update again.' }
} finally {
  Remove-Item -Recurse -Force $stage -ErrorAction SilentlyContinue
}

$version = (Get-Content (Join-Path $here 'plugin.json') -Raw | ConvertFrom-Json).version
$listed = & agy plugin list --json
if ($LASTEXITCODE -ne 0) { Stop-WithMessage 'Could not list installed plugins.' }
$listed | node (Join-Path $here 'server/scripts/verify-install.js') $version
if ($LASTEXITCODE -ne 0) { Stop-WithMessage 'Installation could not be verified. Check agy plugin list.' }
Write-Host 'Open Antigravity again and run RigorUp readiness. Your sign-in and job records are preserved.' -ForegroundColor Green
