param(
    [switch]$SkipChecks
)

$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Set-Location $repoRoot

function Invoke-CheckedCommand {
    param(
        [Parameter(Mandatory = $true)][string]$File,
        [Parameter(Mandatory = $true)][string[]]$Arguments
    )

    & $File @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "Команда завершилась с кодом $LASTEXITCODE`: $File $($Arguments -join ' ')"
    }
}

function Read-Choice {
    param(
        [Parameter(Mandatory = $true)][string]$Title,
        [Parameter(Mandatory = $true)][string[]]$Options
    )

    Write-Host "`n$Title" -ForegroundColor Cyan
    for ($index = 0; $index -lt $Options.Count; $index++) {
        Write-Host ("  {0}. {1}" -f ($index + 1), $Options[$index])
    }

    while ($true) {
        $answer = Read-Host 'Выберите номер'
        $number = 0
        if ([int]::TryParse($answer, [ref]$number) -and $number -ge 1 -and $number -le $Options.Count) {
            return $number
        }
        Write-Host 'Введите номер одного из вариантов.' -ForegroundColor Yellow
    }
}

function Get-VersionParts {
    param([string]$Version)

    $match = [regex]::Match($Version, '^(?<major>0|[1-9]\d*)\.(?<minor>0|[1-9]\d*)\.(?<patch>0|[1-9]\d*)(?:-(?<channel>alpha|beta|rc)\.(?<counter>\d+))?$')
    if (-not $match.Success) {
        throw "Версия '$Version' не подходит. Поддерживаются X.Y.Z и X.Y.Z-alpha.N / beta.N / rc.N."
    }

    return [pscustomobject]@{
        Major = [int]$match.Groups['major'].Value
        Minor = [int]$match.Groups['minor'].Value
        Patch = [int]$match.Groups['patch'].Value
        Channel = $match.Groups['channel'].Value
        Counter = if ($match.Groups['counter'].Success) { [int]$match.Groups['counter'].Value } else { 0 }
        Core = '{0}.{1}.{2}' -f $match.Groups['major'].Value, $match.Groups['minor'].Value, $match.Groups['patch'].Value
    }
}

function Get-BumpedCore {
    param([object]$Parts, [string]$Kind)

    switch ($Kind) {
        'patch' { return '{0}.{1}.{2}' -f $Parts.Major, $Parts.Minor, ($Parts.Patch + 1) }
        'minor' { return '{0}.{1}.0' -f $Parts.Major, ($Parts.Minor + 1) }
        'major' { return '{0}.0.0' -f ($Parts.Major + 1) }
    }
}

try {
    foreach ($tool in @('git', 'node', 'npm')) {
        if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
            throw "Не найдена команда '$tool'. Установите её и повторите запуск."
        }
    }

    $packagePath = Join-Path $repoRoot 'package.json'
    $package = Get-Content -Raw $packagePath | ConvertFrom-Json
    $currentVersion = [string]$package.version
    $currentParts = Get-VersionParts $currentVersion

    Write-Host 'Barashka — мастер подготовки релиза' -ForegroundColor Green
    Write-Host "Текущая версия: $currentVersion"

    $versionChoice = Read-Choice 'Как подготовить версию?' @(
        'Следующий patch (исправления)',
        'Следующий minor (новые возможности)',
        'Следующий major (большое обновление)',
        'Следующий предварительный релиз (alpha / beta / rc)',
        'Стабильный релиз текущей версии (убрать prerelease)',
        'Указать версию вручную'
    )

    switch ($versionChoice) {
        1 { $newVersion = Get-BumpedCore $currentParts 'patch' }
        2 { $newVersion = Get-BumpedCore $currentParts 'minor' }
        3 { $newVersion = Get-BumpedCore $currentParts 'major' }
        4 {
            $channelChoice = Read-Choice 'Тип предварительного релиза?' @('alpha', 'beta', 'rc')
            $channel = @('alpha', 'beta', 'rc')[$channelChoice - 1]
            $baseVersion = if ($currentParts.Channel) { $currentParts.Core } else { Get-BumpedCore $currentParts 'patch' }
            $counter = if ($currentParts.Channel -eq $channel -and $currentParts.Core -eq $baseVersion) { $currentParts.Counter + 1 } else { 1 }
            $newVersion = "$baseVersion-$channel.$counter"
        }
        5 {
            if ($currentParts.Channel) {
                $newVersion = $currentParts.Core
            } else {
                $newVersion = Get-BumpedCore $currentParts 'patch'
            }
        }
        6 { $newVersion = (Read-Host 'Введите версию, например 1.2.0 или 1.2.0-beta.1').Trim() }
    }

    $newParts = Get-VersionParts $newVersion
    $tag = "v$newVersion"
    $isPrerelease = [bool]$newParts.Channel
    if ($newParts.Major -gt 255 -or $newParts.Minor -gt 255 -or $newParts.Patch -gt 65535) {
        throw 'Для MSI допустимы major/minor до 255 и patch до 65535.'
    }
    if ($newParts.Channel -and $newParts.Counter -gt 9999) {
        throw 'Для MSI номер alpha/beta/rc должен быть не больше 9999.'
    }
    if (git status --porcelain) {
        throw 'Рабочая папка не чистая. Сначала сохраните или закоммитьте текущие изменения, затем запускайте релиз.'
    }

    $branch = (git branch --show-current).Trim()
    if (-not $branch) {
        throw 'Скрипт нужно запускать на обычной ветке, не в detached HEAD.'
    }

    $remoteUrl = (git remote get-url origin 2>$null)
    if ($LASTEXITCODE -ne 0 -or -not $remoteUrl) {
        throw 'Не найден Git remote с именем origin.'
    }

    $tagExists = git tag --list $tag
    if ($tagExists) {
        throw "Тег $tag уже существует. Выберите другую версию; опубликованный тег не перезаписывается."
    }

    $upstream = (git rev-parse --abbrev-ref --symbolic-full-name '@{u}' 2>$null)
    if ($LASTEXITCODE -ne 0 -or -not $upstream) {
        throw "У ветки '$branch' нет upstream. Сначала настройте git push -u origin $branch."
    }

    Write-Host "`nПроверяю связь с GitHub ($upstream)..." -ForegroundColor Cyan
    Invoke-CheckedCommand 'git' @('fetch', 'origin', '--tags')
    if (git tag --list $tag) {
        throw "Тег $tag уже есть в origin. Выберите другую версию; опубликованный тег не перезаписывается."
    }
    $remoteHead = (git rev-parse $upstream).Trim()
    $localHead = (git rev-parse HEAD).Trim()
    if ($remoteHead -ne $localHead) {
        throw "Локальная ветка не совпадает с $upstream. Сначала отправьте или получите изменения."
    }

    if (-not $SkipChecks) {
        $checkChoice = Read-Choice 'Запустить проверки до публикации?' @(
            'Да — lint, тесты и web-сборка',
            'Нет — проверки выполнит GitHub Actions'
        )
        if ($checkChoice -eq 1) {
            Invoke-CheckedCommand 'npm' @('run', 'lint')
            Invoke-CheckedCommand 'npm' @('test')
            Invoke-CheckedCommand 'npm' @('run', 'build')
        }
    }

    $releaseKindText = if ($isPrerelease) { 'предварительный релиз' } else { 'стабильный релиз' }
    Write-Host "`nБудет создан $tag ($releaseKindText)." -ForegroundColor Yellow
    Write-Host 'GitHub Actions соберёт web, Windows, Linux, macOS (Intel и Apple Silicon), Android и iOS Simulator.'
    $confirmation = Read-Host 'Продолжить: обновить версии, создать commit/tag и отправить их на GitHub? (y/N)'
    if ($confirmation -notin @('y', 'Y', 'д', 'Д')) {
        Write-Host 'Отменено. Файлы проекта не изменены.' -ForegroundColor Yellow
        exit 0
    }

    Invoke-CheckedCommand 'node' @('scripts/set-release-version.mjs', $newVersion)

    Invoke-CheckedCommand 'git' @('add', 'package.json', 'package-lock.json', 'src-tauri/tauri.conf.json', 'src-tauri/tauri.windows.conf.json', 'src-tauri/Cargo.toml', 'src-tauri/Cargo.lock')
    Invoke-CheckedCommand 'git' @('commit', '-m', "chore(release): $tag")
    Invoke-CheckedCommand 'git' @('tag', '-a', $tag, '-m', "Barashka $tag")
    Invoke-CheckedCommand 'git' @('push', 'origin', "HEAD:refs/heads/$branch")
    Invoke-CheckedCommand 'git' @('push', 'origin', $tag)

    Write-Host "`nРелиз $tag отправлен. Сборка и публикация файлов начались в GitHub Actions." -ForegroundColor Green
    Write-Host 'Откройте вкладку Actions репозитория и дождитесь завершения workflow Release builds.'
}
catch {
    Write-Host "`nОшибка: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
