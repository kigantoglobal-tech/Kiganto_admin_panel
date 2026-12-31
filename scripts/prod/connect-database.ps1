<#
Puts the panel's database into the real Supabase project, from this PC. docs/13-real-database-panel-on-this-pc.md is
the guide for the person who starts it.

It does the database part of .github/workflows/deploy-prod.yml and nothing else, with the same tools, the same version of
them and in the same order, so that deploy-prod.yml goes on later without a difference:
  right project and mark, what is in the database, link, list, a typed "yes", migrations, reference data, edge functions,
  sign-in settings, check of every setting. Added here: the background jobs are switched off (docs/12 part 10).

The files come from the last commit of this folder (git archive), never from files somebody is still changing, and never
an .env file. The database password is typed into a hidden prompt. It and the sign-in to Supabase live in this window
only: the sign-in is kept in a folder of its own, read once and deleted, so no other program on this PC can use it.

-Rehearsal is for scripts/prod/rehearse-connect.sh: every address is then the local test database, written below.
There is no way to give it another one, and it asks for no password and no sign-in.
#>
param([switch]$Rehearsal, [string]$RehearsalDir)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false

$Distro = 'Ubuntu-24.04'
$PsqlImage = 'public.ecr.aws/supabase/postgres:17.12.0.009'
$LocalDb = 'postgresql://postgres:postgres@127.0.0.1:48322/postgres'
# $* and not "$@": PowerShell 5.1 loses double quotes on the way. No argument here has a space.
$Launch = 'c=$HOME/.local/share/kiganto/supabase; HOME=$KOS_HOME exec $c $*'
$Secret = 'SUPABASE_ACCESS_TOKEN', 'PROD_SUPABASE_ACCESS_TOKEN', 'SUPABASE_DB_PASSWORD', 'PGPASSWORD'
$Vars = $Secret + 'KOS_HOME', 'SUPABASE_NO_KEYRING', 'PGSSLMODE', 'PGCONNECT_TIMEOUT', 'PROD_PROJECT_REF'

function Say([string]$text) { Write-Host $text }
function Step([string]$text) { Write-Host ''; Write-Host "== $text" -ForegroundColor Cyan }
function Stop-Here([string]$text) { throw [System.OperationCanceledException]$text }
# $null as input: nothing that runs here may wait for a key without saying so.
function Invoke-Supabase { $null | & wsl.exe -d $Distro --cd $script:Work -e sh -c $Launch supabase @args }
function Invoke-Connect([string]$mode, [string]$sentence) {
  $extra = @(); if ($Rehearsal) { $extra = '--rehearsal', $RehearsalDir }
  $null | & node (Join-Path $script:Work 'scripts/prod/connect.mjs') $mode @extra
  if ($LASTEXITCODE -ne 0) { Stop-Here $sentence }
}

$Work = Join-Path ([IO.Path]::GetTempPath()) ('kiganto-connect-' + [Guid]::NewGuid().ToString('N'))
$code = 1
try {
  Step 'Kiganto OS: connect the real database'
  if ($Rehearsal) {
    Say 'REHEARSAL: only the empty test database on this PC (127.0.0.1:48322) is used.'
    if (-not $RehearsalDir -or -not (Test-Path (Join-Path $RehearsalDir 'settings.json'))) { Stop-Here 'Start scripts/prod/rehearse-connect.sh instead.' }
  }

  # The tools and the files.
  $own = Join-Path $env:USERPROFILE '.kiganto\node'
  if (Test-Path $own) { $env:Path = "$own;$env:Path" }
  foreach ($tool in 'git', 'node', 'wsl.exe', 'tar.exe') {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) { Stop-Here "The program $tool is missing on this PC. Tell the coordinator." }
  }
  $root = (& git -C $PSScriptRoot rev-parse --show-toplevel)
  if ($LASTEXITCODE -ne 0) { Stop-Here 'This folder is not the project folder (git does not know it). Tell the coordinator.' }
  New-Item -ItemType Directory $Work | Out-Null
  & git -C $root -c core.autocrlf=false -c core.eol=lf archive -o "$Work\files.tar" HEAD supabase scripts .github/workflows/deploy-prod.yml
  if ($LASTEXITCODE -ne 0) { Stop-Here 'The files of the panel cannot be read. Tell the coordinator.' }
  & "$env:SystemRoot\System32\tar.exe" -xf "$Work\files.tar" -C $Work
  if ($LASTEXITCODE -ne 0) { Stop-Here 'The files of the panel cannot be unpacked. Is the disk full?' }
  Remove-Item "$Work\files.tar"
  Say ('Version: ' + (& git -C $root log -1 --date=format:'%d %b %Y %H:%M' --format='%h of %cd'))

  $env:WSLENV = (($Vars -join ':') + ':' + $env:WSLENV).TrimEnd(':')
  $env:SUPABASE_NO_KEYRING = '1'
  $env:KOS_HOME = ($null | & wsl.exe -d $Distro -e mktemp -d)
  if ($LASTEXITCODE -ne 0 -or -not $env:KOS_HOME) { Stop-Here 'Ubuntu does not start on this PC. Restart the PC, then start again.' }
  $want = [regex]::Match((Get-Content -Raw "$Work\.github\workflows\deploy-prod.yml"), 'SUPABASE_CLI_VERSION: "([0-9.]+)"').Groups[1].Value
  $have = (Invoke-Supabase --version | Select-Object -Last 1)
  if (-not $want -or $have -ne $want) { Stop-Here "The Supabase program on this PC is version '$have', it must be '$want', the one GitHub uses. Tell the coordinator." }

  # The project and the sign-in.
  if ($Rehearsal) { $ref = 'rehearsalrehearsalaa' }
  else {
    Step 'Which project'
    Say 'Open the project in Supabase. In the address bar, copy the 20 letters after /project/.'
    $ref = (Read-Host 'Paste them here').Trim()
    if ($ref -cnotmatch '^[a-z0-9]{20}$') { Stop-Here 'That is not a project reference (20 small letters and digits). Copy it again, then start again.' }

    Step 'Sign in to Supabase'
    Say 'A link appears. Open it in your browser, sign in, and type the code you see there into this window.'
    & wsl.exe -d $Distro --cd $Work -e sh -c $Launch supabase login --no-browser
    if ($LASTEXITCODE -ne 0) { Stop-Here 'The sign-in did not work. Start again.' }
    $env:SUPABASE_ACCESS_TOKEN = ($null | & wsl.exe -d $Distro -e sh -c 'cat $(find $KOS_HOME -name access-token -type f)' | Select-Object -First 1)
    $null | & wsl.exe -d $Distro -e sh -c 'find $KOS_HOME -name access-token -type f -delete'
    if ("$env:SUPABASE_ACCESS_TOKEN".Length -lt 20) { Stop-Here 'You are signed in, but this script cannot find the sign-in. Tell the coordinator.' }
    $env:PROD_SUPABASE_ACCESS_TOKEN = $env:SUPABASE_ACCESS_TOKEN
  }
  $env:PROD_PROJECT_REF = $ref

  Step 'Is it the right project, and is it ready'
  Invoke-Connect project 'This is not a project you can use. Look at the line above, then start again.'
  Invoke-Connect ready 'Nothing was changed. Do what the lines marked WRONG say (docs/13, step 2), then start again.'

  # The list, and yes.
  $target = "--remote=$ref"
  if ($Rehearsal) {
    $target = "--remote=$LocalDb"
    $env:SUPABASE_DB_PASSWORD = 'postgres'; $env:PGPASSWORD = 'postgres'; $env:PGSSLMODE = 'disable'
    $db = '--host=127.0.0.1', '--port=48322', '--username=postgres'
  }
  else {
    Step 'The database password'
    Say 'It is in your password manager (PROD_DB_PASSWORD). You see nothing while you type or paste it. That is right.'
    $typed = Read-Host 'Database password' -AsSecureString
    $env:SUPABASE_DB_PASSWORD = (New-Object Net.NetworkCredential('', $typed)).Password
    if (-not $env:SUPABASE_DB_PASSWORD) { Stop-Here 'No password was typed. Start again.' }
    $env:PGPASSWORD = $env:SUPABASE_DB_PASSWORD; $env:PGSSLMODE = 'require'
    Invoke-Supabase link --project-ref $ref
    if ($LASTEXITCODE -ne 0) { Stop-Here 'Supabase does not let this PC connect to the project. Is the database password right? Nothing was changed. Start again.' }
    $pooler = '^aws-[0-9]+-[a-z0-9-]+\.pooler\.supabase\.com$'
    $saved = "$Work\supabase\.temp\pooler-url"
    $dbHost = ''
    if (Test-Path $saved) { $dbHost = [regex]::Match((Get-Content -Raw $saved), 'aws-[0-9]+-[a-z0-9-]+\.pooler\.supabase\.com').Value }
    while ($dbHost -notmatch $pooler) {
      Say 'In Supabase: Connect (top of the page), Session pooler. Copy the part between @ and :5432 (it starts with aws-).'
      $dbHost = (Read-Host 'Paste it here').Trim()
    }
    $db = "--host=$dbHost", '--port=5432', "--username=postgres.$ref"
  }
  $env:PGCONNECT_TIMEOUT = '20'

  Step 'What would be installed'
  Invoke-Supabase db push --dry-run $target --skip-vault
  if ($LASTEXITCODE -ne 0) { Stop-Here 'The list cannot be made. Is the database password right? Nothing was changed. Start again.' }
  Say ''
  Say 'Nothing is changed yet. The list above goes into the project named further up. No list: everything is there already.'
  if ((Read-Host 'Type yes to install, anything else to stop') -cne 'yes') { Stop-Here 'You stopped it. Nothing was changed.' }

  Step 'Installing (some minutes, do not close this window)'
  Invoke-Supabase db push $target --skip-vault --yes
  if ($LASTEXITCODE -ne 0) { Stop-Here 'The installation stopped half way. What is done stays done. Start again: it goes on where it stopped. If it stops at the same place, send the coordinator the last lines (they hold no password).' }
  Invoke-Connect jobs-off 'The background jobs are still on. Start again. Nothing is sent by them.'

  Step 'Units, departments, services, settings, KPIs and alert rules'
  $mount = ($null | & wsl.exe -d $Distro -e wslpath -a ($Work -replace '\\', '/')) + ':/files:ro'
  $null | & wsl.exe -d $Distro -e docker run --rm --network host -e PGPASSWORD -e PGSSLMODE -e PGCONNECT_TIMEOUT -v $mount -w /files --entrypoint psql $PsqlImage `
    --no-psqlrc --quiet --single-transaction --set=ON_ERROR_STOP=1 @db --dbname=postgres `
    -f scripts/prod/reference-before.sql -f supabase/seed/reference.sql -f scripts/prod/reference-after.sql
  if ($LASTEXITCODE -ne 0) { Stop-Here 'The lists were not loaded, and none of them is half there. Start again. If it stops here again, send the coordinator the last lines.' }
  Say '  OK     loaded'

  Step 'The small programs that run at Supabase (edge functions)'
  if ($Rehearsal) { Say ('  not in a rehearsal: ' + ((Get-ChildItem "$Work\supabase\functions" -Directory | Where-Object Name -ne '_shared').Name -join ', ')) }
  else {
    Invoke-Supabase functions deploy "--remote=$ref" --use-api --yes
    if ($LASTEXITCODE -ne 0) { Stop-Here 'The edge functions were not all installed. Start again.' }
  }

  Step 'Sign-in settings'
  Invoke-Connect apply 'The sign-in settings were not saved. Start again, and let nobody sign in before it says READY.'

  Step 'Last check'
  Invoke-Connect jobs-off 'The background jobs are still on. Start again. Nothing is sent by them.'
  Invoke-Connect check 'Something is not as it must be. Do what the lines marked WRONG say, then start again. Let nobody sign in before it says READY.'
  Write-Host ''
  Write-Host 'READY. The real database is installed.' -ForegroundColor Green
  Say 'Lines marked LATER are normal today. Nothing is sent to anybody, and the background jobs are off.'
  Say 'Go on with step 4 of docs/13: the first four people.'
  $code = 0
}
catch [System.OperationCanceledException] {
  Write-Host ''
  Write-Host "STOPPED. $($_.Exception.Message)" -ForegroundColor Yellow
}
catch {
  Write-Host ''
  Write-Host "STOPPED. This PC reported: $($_.Exception.Message) Tell the coordinator." -ForegroundColor Yellow
}
finally {
  if ($env:KOS_HOME -match '^/tmp/tmp\.[A-Za-z0-9]+$') { $null | & wsl.exe -d $Distro -e rm -rf $env:KOS_HOME }
  foreach ($name in $Vars) { Remove-Item "Env:$name" -ErrorAction SilentlyContinue }
  if (Test-Path $Work) { Remove-Item -Recurse -Force $Work }
  if (-not $Rehearsal) { Read-Host 'Press Enter to close' | Out-Null }
}
exit $code
