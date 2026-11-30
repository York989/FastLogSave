param(
  [string]$OutputDirectory = (Join-Path (Split-Path -Parent $PSScriptRoot) 'dist')
)

$ErrorActionPreference = 'Stop'
$package = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'package.json') | ConvertFrom-Json
$version = $package.version
$packageName = 'FastLog-' + $version
$staging = Join-Path $OutputDirectory $packageName

New-Item -ItemType Directory -Force -Path $OutputDirectory | Out-Null
if (Test-Path -LiteralPath $staging) {
  [System.IO.Directory]::Delete($staging, $true)
}
New-Item -ItemType Directory -Force -Path $staging | Out-Null

Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'README.md') -Destination $staging
Copy-Item -LiteralPath (Join-Path $PSScriptRoot ('fastlog-workspace-' + $version + '.vsix')) -Destination $staging

$source = Join-Path $staging 'source'
New-Item -ItemType Directory -Force -Path $source | Out-Null
$sourceItems = @('README.md', 'build-delivery.ps1', 'src', 'cli', 'skills', 'media', 'test', 'package.json', 'package-lock.json', 'tsconfig.json', '.vscodeignore', '.gitignore')
foreach ($item in $sourceItems) {
  Copy-Item -LiteralPath (Join-Path $PSScriptRoot $item) -Destination $source -Recurse -Force
}
Copy-Item -LiteralPath (Join-Path $PSScriptRoot '.vscode') -Destination $source -Recurse -Force
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'docs') -Destination $source -Recurse -Force

$archive = Join-Path $OutputDirectory ($packageName + '.zip')
if (Test-Path -LiteralPath $archive) {
  [System.IO.File]::Delete($archive)
}
Compress-Archive -Path $staging -DestinationPath $archive -CompressionLevel Optimal
[System.IO.Directory]::Delete($staging, $true)

$hash = Get-FileHash -Algorithm SHA256 -LiteralPath $archive
$manifest = [pscustomobject]@{
  package = Split-Path -Leaf $archive
  extension = $package.name
  version = $version
  sha256 = $hash.Hash.ToLowerInvariant()
  createdAt = (Get-Date).ToString('yyyy-MM-ddTHH:mm:ssK')
}
$manifest | ConvertTo-Json | Set-Content -Encoding utf8 -LiteralPath (Join-Path $OutputDirectory 'SHA256.json')

Write-Output $archive
