<#
Runs the panel on this PC with the real database (docs/13-real-database-panel-on-this-pc.md, step 6).

It builds the production version of the last state of this folder and starts it on http://127.0.0.1:3000, for this PC
only. The project's address and its publishable key are asked once and kept outside the project folder, in
%LOCALAPPDATA%\KigantoOS\panel-on-this-pc.json. Neither is a secret. -Forget asks again.

The test sign-in stays shut: web/src/lib/hosting.ts lets it run only when the panel is built for a database on this
machine, and this script takes nothing but https://<project>.supabase.co. It also switches it off by name and looks at
the page before it opens the browser.

-Rehearsal: the local database of scripts/prod/rehearse-connect.sh, on port 48330, with a settings file of its own.
#>
param([switch]$Forget, [switch]$Rehearsal, [string]$RehearsalUrl = 'http://127.0.0.1:48321', [string]$RehearsalKey)
$ErrorActionPreference = 'Stop'
$port = 3000; if ($Rehearsal) { $port = 48330 }
$page = "http://127.0.0.1:$port"
$file = Join-Path $env:LOCALAPPDATA 'KigantoOS\panel-on-this-pc.json'

function Say([string]$text) { Write-Host $text }
function Stop-Here([string]$text) { throw [System.OperationCanceledException]$text }
function Get-Status([string]$path) {
  try { return [int](Invoke-WebRequest "$page$path" -UseBasicParsing -MaximumRedirection 0 -TimeoutSec 20).StatusCode }
  catch { if ($_.Exception.Response) { return [int]$_.Exception.Response.StatusCode }; return 0 }
}

$server = $null
$code = 1
try {
  $own = Join-Path $env:USERPROFILE '.kiganto\node'
  if (Test-Path $own) { $env:Path = "$own;$env:Path" }
  foreach ($tool in 'git', 'node', 'pnpm') {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) { Stop-Here "The program $tool is missing on this PC. Tell the coordinator." }
  }
  $web = (Resolve-Path (Join-Path $PSScriptRoot '..\..\web')).Path
  if (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue) {
    Stop-Here "Another panel runs on this PC already ($page). Close its window (the trial panel uses the same address), then start again."
  }

  # Which project.
  if ($Rehearsal) {
    if ($RehearsalUrl -notmatch '^http://127\.0\.0\.1:48321$|^https://[a-z.]+\.invalid$') { Stop-Here 'A rehearsal knows only the database on this PC.' }
    $url = $RehearsalUrl; $key = $RehearsalKey
  }
  else {
    if ($Forget -and (Test-Path $file)) { Remove-Item $file }
    if (-not (Test-Path $file)) {
      Say 'Two values from Supabase, asked only this once. Neither is a secret.'
      Say ''
      Say '1. Open the project. In the address bar, copy the 20 letters after /project/.'
      $ref = (Read-Host 'Paste them here').Trim()
      if ($ref -cnotmatch '^[a-z0-9]{20}$') { Stop-Here 'That is not a project reference (20 small letters and digits). Start again.' }
      Say '2. Project Settings, API Keys: copy the publishable key. It starts with sb_publishable_.'
      $key = (Read-Host 'Paste it here').Trim()
      if ($key -clike 'sb_secret_*') { Stop-Here 'That is the SECRET key. It was not kept. It must never leave Supabase: make a new one there (API Keys), then start again with the publishable key.' }
      if ($key -cnotmatch '^sb_publishable_[A-Za-z0-9_-]+$') { Stop-Here 'That is not the publishable key (it starts with sb_publishable_). Start again.' }
      New-Item -ItemType Directory -Force (Split-Path $file) | Out-Null
      @{ url = "https://$ref.supabase.co"; key = $key } | ConvertTo-Json | Out-File $file -Encoding utf8
    }
    $saved = Get-Content -Raw $file | ConvertFrom-Json
    $url = $saved.url; $key = $saved.key
    if ($url -cnotmatch '^https://[a-z0-9]{20}\.supabase\.co$' -or $key -cnotmatch '^sb_publishable_[A-Za-z0-9_-]+$') {
      Stop-Here "The two values kept on this PC are damaged. Start again with -Forget at the end of the line."
    }
  }

  # These win over any .env file in web/.
  $env:NEXT_PUBLIC_SUPABASE_URL = $url
  $env:NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = $key
  $env:KIGANTO_TEST_SIGN_IN = 'off'
  $env:NEXT_TELEMETRY_DISABLED = '1'
  $env:NODE_OPTIONS = '--max-old-space-size=2500'

  # Build only when the version or the two values changed.
  $version = (& git -C $web rev-parse HEAD) + ' ' + [string](& git -C $web status --porcelain -- .) + " $url $key"
  $mark = Join-Path $web '.next\panel-on-this-pc.txt'
  if (-not (Test-Path $mark) -or (Get-Content -Raw $mark).Trim() -ne $version.Trim()) {
    $free = [math]::Round((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1MB, 1)
    if ($free -lt 2) { Stop-Here "Only $free GB of memory is free, and preparing the panel needs 2. Close some programs, then start again." }
    if (Test-Path $mark) { Remove-Item $mark }
    Say 'Preparing the panel. This takes a few minutes, and only after a change.'
    Push-Location $web
    try {
      $null | & pnpm install --frozen-lockfile --reporter=silent
      if ($LASTEXITCODE -ne 0) { Stop-Here 'The parts of the panel could not be fetched. Is this PC online? Start again.' }
      $null | & pnpm build
      if ($LASTEXITCODE -ne 0) { Stop-Here 'The panel could not be prepared. Send the coordinator the last lines.' }
    }
    finally { Pop-Location }
    [IO.File]::WriteAllText($mark, $version)
  }

  # -H 127.0.0.1: other computers in the office cannot open it.
  $next = Join-Path $web 'node_modules\next\dist\bin\next'
  $server = Start-Process node -ArgumentList "`"$next`"", 'start', '-H', '127.0.0.1', '-p', "$port" -WorkingDirectory $web -NoNewWindow -PassThru
  $up = 0
  foreach ($i in 1..60) { $up = Get-Status '/login'; if ($up -eq 200 -or $server.HasExited) { break }; Start-Sleep 1 }
  if ($up -ne 200) { Stop-Here 'The panel does not answer. Start again; if it stays so, tell the coordinator.' }
  $test = Get-Status '/login/test'
  if ($test -ne 404) { Stop-Here "The test sign-in is not shut (it answered $test). The panel was stopped. Tell the coordinator." }
  Say ''
  Write-Host "READY. The panel runs at $page" -ForegroundColor Green
  Say 'Always open exactly this address (not "localhost"). The test sign-in is shut: only Google works.'
  Say 'Leave this window open. To stop the panel, close it or press Ctrl and C.'
  if (-not $Rehearsal) { Start-Process $page }
  $server.WaitForExit()
  $code = 0
}
catch [System.OperationCanceledException] {
  Write-Host ''
  Write-Host "STOPPED. $($_.Exception.Message)" -ForegroundColor Yellow
}
finally {
  if ($server -and -not $server.HasExited) { Stop-Process -Id $server.Id -Force }
}
if ($code -ne 0 -and -not $Rehearsal) { Read-Host 'Press Enter to close' | Out-Null }
exit $code
