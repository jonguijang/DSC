param(
    [Parameter(Mandatory = $true)]
    [string]$Message,

    [switch]$MergeMain,

    [string]$LiveUrl = ""
)

$ErrorActionPreference = "Stop"

# 1. 현재 브랜치 및 변경 사항 확인
$currentBranch = (git branch --show-current).Trim()
if ([string]::IsNullOrWhiteSpace($currentBranch)) {
    throw "현재 브랜치 이름을 확인할 수 없습니다."
}

Write-Host "=== [1/4] 작업 반영 준비 (현재 브랜치: $currentBranch) ===" -ForegroundColor Cyan
git status -s

# 2. 스테이징 및 커밋 (변경 사항이 있을 때만 커밋)
git add .
$stagedChanges = git diff --cached --name-only
if (-not [string]::IsNullOrWhiteSpace($stagedChanges)) {
    git commit -m $Message
} else {
    Write-Host "새로 커밋할 변경 사항이 없어 기존 커밋을 기준으로 진행합니다." -ForegroundColor Yellow
}

# 3. 현재 브랜치 원격 푸시
Write-Host "=== [2/4] GitHub 원격 푸시 ($currentBranch) ===" -ForegroundColor Cyan
git push -u origin $currentBranch

# 4. 옵션(-MergeMain) 지정 시 main 브랜치에 병합 후 푸시
if ($MergeMain) {
    if ($currentBranch -ne "main") {
        Write-Host "=== [3/4] main 브랜치 최신화 및 병합 ===" -ForegroundColor Cyan
        git switch main
        git pull --ff-only origin main
        git merge $currentBranch
        git push origin main
        git switch $currentBranch
    } else {
        git push origin main
    }
}

# 5. 웹에서 바로 확인 (GitHub 저장소 + 선택적 실제 서비스 URL)
Write-Host "=== [4/4] 웹 확인 창 열기 ===" -ForegroundColor Cyan
$remoteUrl = (git remote get-url origin).Trim()
if ($remoteUrl -match "github\.com[:/](.+?/.+?)(\.git)?$") {
    $repoPath = $Matches[1]
    $branchViewUrl = "https://github.com/$repoPath/tree/$currentBranch"
    Start-Process $branchViewUrl
}

if (-not [string]::IsNullOrWhiteSpace($LiveUrl)) {
    Start-Process $LiveUrl
}

Write-Host "완료되었습니다! (브랜치: $currentBranch)" -ForegroundColor Green