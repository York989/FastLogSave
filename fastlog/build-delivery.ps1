param(
  [string]$OutputDirectory = (Join-Path (Split-Path -Parent $PSScriptRoot) 'dist')
)

$ErrorActionPreference = 'Stop'
$package = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'package.json') | ConvertFrom-Json
$version = $package.version
$packageName = 'FastLog-' + $version
$vsix = Join-Path $PSScriptRoot ('fastlog-workspace-' + $version + '.vsix')
$temporaryBase = [System.IO.Path]::GetFullPath([System.IO.Path]::GetTempPath())
$temporaryRoot = Join-Path $temporaryBase ('fastlog-delivery-' + [guid]::NewGuid().ToString('N'))
$staging = Join-Path $temporaryRoot $packageName
$archive = Join-Path $OutputDirectory ($packageName + '.zip')

if (-not (Test-Path -LiteralPath $vsix -PathType Leaf)) {
  throw "VSIX not found: $vsix"
}

New-Item -ItemType Directory -Force -Path $OutputDirectory | Out-Null
try {
  New-Item -ItemType Directory -Force -Path $staging | Out-Null

  Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'README.md') -Destination $staging
  Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'LICENSE') -Destination $staging
  Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'CHANGELOG.md') -Destination $staging
  Copy-Item -LiteralPath $vsix -Destination $staging

  $source = Join-Path $staging 'source'
  New-Item -ItemType Directory -Force -Path $source | Out-Null
  $sourceItems = @('README.md', 'LICENSE', 'CHANGELOG.md', 'build-delivery.ps1', 'src', 'cli', 'skills', 'media', 'test', 'package.json', 'package-lock.json', 'tsconfig.json', '.npmrc', '.vscodeignore', '.gitignore')
  foreach ($item in $sourceItems) {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $item) -Destination $source -Recurse -Force
  }

  $vscodeSource = Join-Path $source '.vscode'
  New-Item -ItemType Directory -Force -Path $vscodeSource | Out-Null
  foreach ($item in @('launch.json', 'tasks.json')) {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot ".vscode/$item") -Destination $vscodeSource
  }

  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $temporaryArchive = Join-Path $temporaryRoot ($packageName + '.zip')
  [System.IO.Compression.ZipFile]::CreateFromDirectory(
    $staging,
    $temporaryArchive,
    [System.IO.Compression.CompressionLevel]::Optimal,
    $true
  )
  Copy-Item -LiteralPath $temporaryArchive -Destination $archive -Force
} finally {
  if (Test-Path -LiteralPath $temporaryRoot) {
    $resolvedTemporaryRoot = (Resolve-Path -LiteralPath $temporaryRoot).ProviderPath
    $resolvedTemporaryBase = (Resolve-Path -LiteralPath $temporaryBase).ProviderPath.TrimEnd([System.IO.Path]::DirectorySeparatorChar)
    if ([System.IO.Path]::GetDirectoryName($resolvedTemporaryRoot) -ne $resolvedTemporaryBase -or
        [System.IO.Path]::GetFileName($resolvedTemporaryRoot) -notmatch '^fastlog-delivery-[0-9a-f]{32}$') {
      throw "Unexpected staging directory: $resolvedTemporaryRoot"
    }
    [System.IO.Directory]::Delete($resolvedTemporaryRoot, $true)
  }
}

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
