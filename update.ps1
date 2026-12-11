# Rebuilds the playlist on THIS network and pushes it to GitHub.
# Run manually, or from Windows Task Scheduler (see README.md).
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

node build.mjs *> build.log
if ($LASTEXITCODE -ne 0) { throw "build failed - see build.log" }

# Safety net: don't publish a broken/empty result (e.g. internet was down during the test).
$channels = (Get-Content channels.json -Raw | ConvertFrom-Json).channels.Count
if ($channels -lt 300) { throw "only $channels channels worked - probably a network problem, not publishing" }

if (Test-Path .git) {
  git add playlist.m3u channels.json channels.min.json channel-numbers.json report.json
  git diff --cached --quiet
  if ($LASTEXITCODE -ne 0) {
    git commit -m "Update playlist $(Get-Date -Format 'yyyy-MM-dd HH:mm') - $channels channels"
    git pull --rebase
    git push
  }
}
