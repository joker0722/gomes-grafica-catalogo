# Gera um arquivo discloud-upload.zip limpo e pronto para subir na Discloud
# Uso:
#   .\scripts\pack-discloud.ps1               (pacote completo inicial)
#   .\scripts\pack-discloud.ps1 -CodeOnly     (atualizacao de codigo sem sobrescrever dados de producao em data/)
#   .\scripts\pack-discloud.ps1 -SkipEnv      (omite o arquivo .env do ZIP)
param(
    [switch]$CodeOnly,
    [switch]$SkipEnv
)

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$outZip = Join-Path $root "discloud-upload.zip"
$staging = Join-Path $env:TEMP ("discloud-stage-" + [guid]::NewGuid().ToString("N"))

try {
    New-Item -ItemType Directory -Path $staging -Force | Out-Null

    $filesToCopy = @(
        "server.js",
        "package.json",
        "package-lock.json",
        "discloud.config",
        "license.key"
    )
    if (-not $SkipEnv) {
        $filesToCopy += ".env"
    }

    foreach ($f in $filesToCopy) {
        $src = Join-Path $root $f
        if (Test-Path $src) {
            Copy-Item $src (Join-Path $staging $f) -Force
        }
    }

    $dirsToCopy = @("services", "public")
    if (-not $CodeOnly) {
        $dirsToCopy += "data"
    }
    foreach ($d in $dirsToCopy) {
        $srcDir = Join-Path $root $d
        if (Test-Path $srcDir) {
            Copy-Item $srcDir (Join-Path $staging $d) -Recurse -Force
        }
    }

    # Remove arquivos temporarios .tmp e custos privados (regenerados no sync)
    $stagedData = Join-Path $staging "data"
    if (Test-Path $stagedData) {
        Get-ChildItem -Path $stagedData -Filter "*.tmp" -ErrorAction SilentlyContinue | Remove-Item -Force
        $privateCosts = Join-Path $stagedData "xbz-costs-private.json"
        if (Test-Path $privateCosts) { Remove-Item $privateCosts -Force }
    }

    if (Test-Path $outZip) { Remove-Item $outZip -Force }
    Compress-Archive -Path (Join-Path $staging "*") -DestinationPath $outZip -CompressionLevel Optimal

    $sizeMb = [math]::Round((Get-Item $outZip).Length / 1MB, 2)
    $modeLabel = if ($CodeOnly) { "CODE-ONLY (preserva data/ de producao)" } else { "COMPLETO" }
    Write-Output "=========================================================="
    Write-Output "  ZIP Discloud gerado com sucesso! [$modeLabel]"
    Write-Output "  Arquivo: $outZip ($sizeMb MB)"
    Write-Output "  Lembre-se de conferir ID no discloud.config e fazer backup (/api/admin/backup) antes de deploy."
    Write-Output "=========================================================="
} finally {
    if (Test-Path $staging) { Remove-Item $staging -Recurse -Force -ErrorAction SilentlyContinue }
}
