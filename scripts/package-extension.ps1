param(
  [ValidateSet("chrome", "firefox")]
  [string]$Target = "chrome"
)

$ErrorActionPreference = "Stop"

$root = Resolve-Path (Join-Path $PSScriptRoot "..")
$extensionPath = Join-Path $root "extensao"
$manifestPath = Join-Path $extensionPath "manifest.json"
$distPath = Join-Path $root "dist"

if (-not (Test-Path -LiteralPath $manifestPath)) {
  throw "manifest.json not found at $manifestPath"
}

$manifest = Get-Content -Raw -LiteralPath $manifestPath | ConvertFrom-Json
$zipName = "confereai-$Target-$($manifest.version).zip"
$zipPath = Join-Path $distPath $zipName

New-Item -ItemType Directory -Force -Path $distPath | Out-Null

if (Test-Path -LiteralPath $zipPath) {
  Remove-Item -LiteralPath $zipPath -Force
}

# Compress-Archive do Windows PowerShell 5.1 grava os caminhos com "\", que as
# lojas recusam; aqui cada entrada usa "/".
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
$sourceFull = (Resolve-Path -LiteralPath $extensionPath).Path.TrimEnd("\")
$zip = [System.IO.Compression.ZipFile]::Open($zipPath, [System.IO.Compression.ZipArchiveMode]::Create)

try {
  Get-ChildItem -LiteralPath $sourceFull -Recurse -File -Force | Sort-Object FullName | ForEach-Object {
    $entryName = $_.FullName.Substring($sourceFull.Length + 1).Replace("\", "/")
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $entryName, [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
  }
} finally {
  $zip.Dispose()
}

Write-Host "Package created: $zipPath"
