[CmdletBinding()]
param(
  [ValidateSet('Copy', 'Junction')]
  [string]$Mode = 'Copy',

  [string]$QoderHome = ''
)

$ErrorActionPreference = 'Stop'

$source = Join-Path $PSScriptRoot '.qoder\skills\zhikong-bell'
if (-not (Test-Path -LiteralPath $source)) {
  throw "Skill source not found: $source"
}

if ([string]::IsNullOrWhiteSpace($QoderHome)) {
  $cnHome = Join-Path $env:USERPROFILE '.qoder-cn'
  $intlHome = Join-Path $env:USERPROFILE '.qoder'
  if (Test-Path -LiteralPath $cnHome) {
    $QoderHome = $cnHome
  } elseif (Test-Path -LiteralPath $intlHome) {
    $QoderHome = $intlHome
  } else {
    $QoderHome = $cnHome
  }
}

$skillsDir = Join-Path $QoderHome 'skills'
New-Item -ItemType Directory -Force -Path $skillsDir | Out-Null
$target = Join-Path $skillsDir 'zhikong-bell'

if (Test-Path -LiteralPath $target) {
  $item = Get-Item -LiteralPath $target -Force
  if ($item.LinkType -eq 'Junction' -or $item.LinkType -eq 'SymbolicLink') {
    # Delete only the link; do not touch the linked target directory.
    $item.Delete()
  } else {
    $backup = "$target.backup-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
    Move-Item -LiteralPath $target -Destination $backup
    Write-Host "Existing user-level skill backed up to: $backup"
  }
}

if ($Mode -eq 'Junction') {
  New-Item -ItemType Junction -Path $target -Target $source | Out-Null
  Write-Host "Installed junction: $target -> $source"
} else {
  Copy-Item -LiteralPath $source -Destination $target -Recurse -Force
  Write-Host "Copied skill to: $target"
}

Write-Host "Done. Restart Qoder or run /skills reload, then verify with /skills list."
