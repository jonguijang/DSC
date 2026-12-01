param(
    [ValidateSet("before", "after")]
    [string]$Stage = "after",

    [string]$SourceDir = "E:\DSCPortal\real\fe",

    [string]$BackupRoot = "E:\DSCPortal\BACKUP\FE"
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path $SourceDir)) {
    throw "원본 소스 폴더를 찾을 수 없습니다: $SourceDir"
}

$timestamp = Get-Date -Format "yyyy-MM-dd_HHmmss"
$targetDir = Join-Path $BackupRoot "${timestamp}_${Stage}"

New-Item -ItemType Directory -Path $targetDir -Force | Out-Null

# .git, node_modules 등을 제외하고 백업
robocopy $SourceDir $targetDir /E /XD ".git" "node_modules" ".next" "dist" /NFL /NDL /NJH /NJS /NP | Out-Null

# robocopy 종료 코드 0~7은 정상 또는 경미한 복사 완료를 의미
if ($LASTEXITCODE -gt 7) {
    throw "백업 복사 중 오류가 발생했습니다. (코드: $LASTEXITCODE)"
}

Write-Host "백업 완료: $targetDir" -ForegroundColor Green