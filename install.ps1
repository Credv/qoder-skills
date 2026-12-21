[CmdletBinding()]
param(
  [ValidateSet('Copy', 'Junction')]
  [string]$Mode = 'Copy',

  [string]$QoderHome = '',

  [string[]]$Skill = @()
)

$ErrorActionPreference = 'Stop'

$skillsRoot = Join-Path $PSScriptRoot '.qoder\skills'
if (-not (Test-Path -LiteralPath $skillsRoot -PathType Container)) {
  throw "Skills directory not found: $skillsRoot"
}

$available = @(Get-ChildItem -LiteralPath $skillsRoot -Directory | Where-Object {
  Test-Path -LiteralPath (Join-Path $_.FullName 'SKILL.md')
})
if ($available.Count -eq 0) {
  throw "No skills with SKILL.md found under: $skillsRoot"
}

if ($Skill.Count -gt 0) {
  $selected = @()
  foreach ($requestedName in $Skill) {
    $match = @($available | Where-Object { $_.Name -eq $requestedName })
    if ($match.Count -eq 0) {
      throw "Skill not found: $requestedName. Available: $(@($available.Name) -join ', ')"
    }
    $selected += $match
  }
  $available = @($selected | Sort-Object Name -Unique)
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

foreach ($skillDir in $available) {
  $name = $skillDir.Name
  $source = $skillDir.FullName
  $target = Join-Path $skillsDir $name

  if (Test-Path -LiteralPath $target) {
    $item = Get-Item -LiteralPath $target -Force
    if ($item.LinkType -eq 'Junction' -or $item.LinkType -eq 'SymbolicLink') {
      # Delete only the link; do not touch the linked target directory.
      $item.Delete()
    } else {
      $backup = "$target.backup-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
      Move-Item -LiteralPath $target -Destination $backup
      Write-Host "Existing skill backed up to: $backup"
    }
  }

  if ($Mode -eq 'Junction') {
    New-Item -ItemType Junction -Path $target -Target $source | Out-Null
    Write-Host "Installed junction: $target -> $source"
  } else {
    Copy-Item -LiteralPath $source -Destination $target -Recurse -Force
    Write-Host "Copied skill to: $target"
  }
}

Write-Host "Done. Skills installed: $(@($available.Name) -join ', '). Restart Qoder or run /skills reload, then verify with /skills list."
