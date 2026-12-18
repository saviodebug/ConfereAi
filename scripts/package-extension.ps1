param(
  [ValidateSet("chrome", "firefox")]
  [string]$Target = "chrome",

  # producao: o conteúdo de extensao/ como está (API da Vercel e, de reserva, localhost).
  # dev: nome "ConfereAí Dev", ID próprio no Firefox e só o backend de desenvolvimento.
  [ValidateSet("producao", "dev")]
  [string]$Ambiente = "producao",

  # Só para -Ambiente dev. Padrão: backend local (npm run dev na pasta backend).
  [string]$BackendUrl = "http://localhost:3000",

  # Só para -Ambiente producao: tira localhost de config.js e de host_permissions.
  [switch]$SemLocalhost
)

$ErrorActionPreference = "Stop"

$root = Resolve-Path (Join-Path $PSScriptRoot "..")
$extensionPath = Join-Path $root "extensao"
$manifestPath = Join-Path $extensionPath "manifest.json"
$distPath = Join-Path $root "dist"
$utf8 = New-Object System.Text.UTF8Encoding $false

if (-not (Test-Path -LiteralPath $manifestPath)) {
  throw "manifest.json not found at $manifestPath"
}

function Read-Utf8([string]$path) {
  return [System.IO.File]::ReadAllText($path, $utf8)
}

function Write-Utf8([string]$path, [string]$text) {
  [System.IO.File]::WriteAllText($path, $text, $utf8)
}

function Write-BackendConfig([string]$path, [string[]]$urls) {
  $list = ($urls | ForEach-Object { "  `"$_`"" }) -join ",`n"
  Write-Utf8 $path "// Gerado por scripts/package-extension.ps1 ($Ambiente).`nconst CONFEREAI_BACKEND_URLS = [`n$list`n];`n"
}

$manifest = Read-Utf8 $manifestPath | ConvertFrom-Json
$productionUrls = @([regex]::Matches((Read-Utf8 (Join-Path $extensionPath "config.js")), '"(https://[^"]+)"') | ForEach-Object { $_.Groups[1].Value })
$prefix = if ($Ambiente -eq "dev") { "confereai-dev" } else { "confereai" }
$suffix = if ($Ambiente -eq "producao" -and $SemLocalhost) { "-sem-localhost" } else { "" }
$zipName = "$prefix-$Target-$($manifest.version)$suffix.zip"
$zipPath = Join-Path $distPath $zipName

New-Item -ItemType Directory -Force -Path $distPath | Out-Null

if (Test-Path -LiteralPath $zipPath) {
  Remove-Item -LiteralPath $zipPath -Force
}

if ($Ambiente -eq "producao" -and -not $SemLocalhost) {
  $sourcePath = $extensionPath
} else {
  # Copia extensao/ para uma pasta em dist/ e ajusta a cópia; extensao/ não muda.
  # A pasta fica em dist/ para ser carregada sem compactação no navegador.
  $sourcePath = Join-Path $distPath "$prefix-$Target$suffix"

  if (Test-Path -LiteralPath $sourcePath) {
    Remove-Item -LiteralPath $sourcePath -Recurse -Force
  }

  Copy-Item -LiteralPath $extensionPath -Destination $sourcePath -Recurse
  $stagedManifestPath = Join-Path $sourcePath "manifest.json"
  $stagedManifest = Read-Utf8 $stagedManifestPath | ConvertFrom-Json

  if ($Ambiente -eq "dev") {
    $backend = $BackendUrl.TrimEnd("/")

    if ($backend -notmatch "^https?://[^/\s]+$") {
      throw "BackendUrl inválida: use só esquema e host, por exemplo http://localhost:3000"
    }

    if ($productionUrls -contains $backend) {
      throw "O pacote dev não pode apontar para o backend de produção ($backend)."
    }

    $urls = @($backend)

    if ($backend -eq "http://localhost:3000") {
      $urls += "http://127.0.0.1:3000"
    }

    $stagedManifest.name = "ConfereAí Dev"
    $stagedManifest.action.default_title = "ConfereAí Dev"
    $stagedManifest.browser_specific_settings.gecko.id = "confereai-dev@saviodebug.github.io"
  } else {
    $urls = $productionUrls
  }

  if (-not $urls) {
    throw "Nenhum endereço de backend para o pacote."
  }

  Write-BackendConfig (Join-Path $sourcePath "config.js") $urls
  $stagedManifest.host_permissions = @($urls | ForEach-Object { "$_/*" })
  Write-Utf8 $stagedManifestPath ($stagedManifest | ConvertTo-Json -Depth 10)
}

# Nada de segredo, banco local ou dependência do backend dentro do pacote.
$forbidden = Get-ChildItem -LiteralPath $sourcePath -Recurse -Force |
  Where-Object { $_.Name -like ".env*" -or $_.Name -eq "node_modules" -or $_.Name -eq ".git" -or $_.Extension -in ".sqlite", ".sqlite3", ".db" }

if ($forbidden) {
  throw "Arquivos que não podem ir no pacote: $($forbidden.FullName -join ', ')"
}

# Compress-Archive do Windows PowerShell 5.1 grava os caminhos com "\", que as
# lojas recusam; aqui cada entrada usa "/".
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
$sourceFull = (Resolve-Path -LiteralPath $sourcePath).Path.TrimEnd("\")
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
