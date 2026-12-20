$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$repository = Split-Path -Parent $project
$package = Get-Content -Raw -LiteralPath (Join-Path $project 'package.json') | ConvertFrom-Json
$packageName = 'FastLog-' + $package.version
$vsixName = 'fastlog-workspace-' + $package.version + '.vsix'
$vsix = Join-Path $project $vsixName

if (-not (Test-Path -LiteralPath $vsix -PathType Leaf)) {
  throw "Build the VSIX before running this test: $vsix"
}

$files = @(git -C $repository ls-files --cached -- fastlog/)
if ($LASTEXITCODE -ne 0 -or $files.Count -eq 0) {
  throw 'Could not list project files from Git.'
}

$temporaryBase = [System.IO.Path]::GetFullPath([System.IO.Path]::GetTempPath())
$temporaryRoot = Join-Path $temporaryBase ('fastlog-test-' + [guid]::NewGuid().ToString('N'))
$fixture = Join-Path $temporaryRoot 'fastlog'
$output = Join-Path $temporaryRoot 'output'

try {
  New-Item -ItemType Directory -Force -Path $fixture, $output | Out-Null
  foreach ($file in $files) {
    $relative = $file.Substring('fastlog/'.Length)
    $destination = Join-Path $fixture $relative
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $destination) | Out-Null
    Copy-Item -LiteralPath (Join-Path $repository $file) -Destination $destination -Force
  }

  Copy-Item -LiteralPath $vsix -Destination (Join-Path $fixture $vsixName)
  Set-Content -LiteralPath (Join-Path $fixture '.vscode/settings.json') -Value '{"secret":"must not be packaged"}'
  $existingDirectory = Join-Path $output $packageName
  New-Item -ItemType Directory -Force -Path $existingDirectory | Out-Null
  Set-Content -LiteralPath (Join-Path $existingDirectory 'keep.txt') -Value 'preserve'

  & (Join-Path $fixture 'build-delivery.ps1') -OutputDirectory $output | Out-Null
  if (-not (Test-Path -LiteralPath (Join-Path $existingDirectory 'keep.txt'))) {
    throw 'The build removed an existing output directory.'
  }

  $archivePath = Join-Path $output ($packageName + '.zip')
  $manifest = Get-Content -Raw -LiteralPath (Join-Path $output 'SHA256.json') | ConvertFrom-Json
  if ((Get-FileHash -Algorithm SHA256 -LiteralPath $archivePath).Hash -ne $manifest.sha256) {
    throw 'The delivery archive checksum does not match the manifest.'
  }

  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $archive = [System.IO.Compression.ZipFile]::OpenRead($archivePath)
  try {
    $entries = @($archive.Entries | ForEach-Object { $_.FullName })
    $required = @(
      "$packageName/README.md",
      "$packageName/CHANGELOG.md",
      "$packageName/LICENSE",
      "$packageName/$vsixName",
      "$packageName/source/LICENSE",
      "$packageName/source/skills/fastlog/SKILL.md",
      "$packageName/source/.npmrc",
      "$packageName/source/.vscode/launch.json",
      "$packageName/source/.vscode/tasks.json"
    )
    foreach ($entry in $required) {
      if ($entries -cnotcontains $entry) {
        throw "Missing delivery file: $entry"
      }
    }
    if ($entries -contains "$packageName/source/.vscode/settings.json") {
      throw 'Workspace settings must not be included in the delivery archive.'
    }
    $stream = $archive.GetEntry("$packageName/$vsixName").Open()
    try {
      if ((Get-FileHash -Algorithm SHA256 -InputStream $stream).Hash -ne (Get-FileHash -Algorithm SHA256 -LiteralPath $vsix).Hash) {
        throw 'The delivery archive does not contain the tested VSIX.'
      }
    } finally {
      $stream.Dispose()
    }
  } finally {
    $archive.Dispose()
  }

  # Run the same queries against the shipped CLI and compiled store, without the source tree.
  $unpacked = Join-Path $temporaryRoot 'unpacked'
  [System.IO.Compression.ZipFile]::ExtractToDirectory($vsix, $unpacked)
  $extension = Join-Path $unpacked 'extension'
  $installed = Get-Content -Raw -LiteralPath (Join-Path $extension 'package.json') | ConvertFrom-Json
  if ($installed.name -ne $package.name -or $installed.version -ne $package.version) {
    throw 'The VSIX manifest does not match the source package.'
  }
  $testDirectory = New-Item -ItemType Directory -Path (Join-Path $extension 'test')
  $smoke = Join-Path $testDirectory.FullName 'smoke.js'
  Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'smoke.js') -Destination $smoke
  & node $smoke
  if ($LASTEXITCODE -ne 0) {
    throw 'The packaged CLI failed its smoke test.'
  }

  Write-Output 'Delivery test passed.'
} finally {
  if (Test-Path -LiteralPath $temporaryRoot) {
    $resolvedTemporaryRoot = (Resolve-Path -LiteralPath $temporaryRoot).ProviderPath
    $resolvedTemporaryBase = (Resolve-Path -LiteralPath $temporaryBase).ProviderPath.TrimEnd([System.IO.Path]::DirectorySeparatorChar)
    if ([System.IO.Path]::GetDirectoryName($resolvedTemporaryRoot) -ne $resolvedTemporaryBase -or
        [System.IO.Path]::GetFileName($resolvedTemporaryRoot) -notmatch '^fastlog-test-[0-9a-f]{32}$') {
      throw "Unexpected test directory: $resolvedTemporaryRoot"
    }
    [System.IO.Directory]::Delete($resolvedTemporaryRoot, $true)
  }
}
