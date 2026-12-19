param(
    [ValidateSet("All", "Form", "WebApi")]
    [string]$Target = "All",

    [switch]$SkipGenerate,

    [string]$EntitiesDir = (Join-Path (Resolve-Path (Join-Path $PSScriptRoot "..\..\..\..")).Path "src\Pl.ModernReport.WebResource\entities")
)

$ErrorActionPreference = "Stop"

function Assert-ToolInstalled {
    param([string]$ToolName, [string]$InstallHint)
    if (-not (Get-Command $ToolName -ErrorAction SilentlyContinue)) {
        throw "Không tìm thấy '$ToolName'. Vui lòng cài đặt bằng: $InstallHint"
    }
}

function Invoke-DevKitGenerator {
    param([string]$ProfileName, [string]$WorkingDir)
    Write-Host "==> Đang chạy devkit generator (profile: $ProfileName)..." -ForegroundColor Cyan
    Push-Location $WorkingDir
    try {
        & devkit generator --json "DynamicsCrm.DevKit.Cli.json" --profile $ProfileName
        if ($LASTEXITCODE -ne 0) {
            throw "devkit generator thất bại với profile '$ProfileName' (exit code: $LASTEXITCODE)."
        }
    }
    finally {
        Pop-Location
    }
}

function Merge-EntityJsFiles {
    param(
        [string]$WorkingDir,
        [string]$Filter,
        [string]$OutputFileName
    )

    $sourceFiles = Get-ChildItem -Path $WorkingDir -Filter $Filter -File | Sort-Object Name
    if ($sourceFiles.Count -eq 0) {
        Write-Warning "Không tìm thấy file nào khớp '$Filter' trong '$WorkingDir'. Bỏ qua."
        return
    }

    $outputPath = Join-Path $WorkingDir $OutputFileName
    $tempDir = Join-Path $env:TEMP ("report_merge_" + [guid]::NewGuid().ToString("N"))
    New-Item -ItemType Directory -Path $tempDir -Force | Out-Null

    try {
        Write-Host "==> Đang minify và gộp $($sourceFiles.Count) file ($Filter) -> $OutputFileName..." -ForegroundColor Cyan
        $sb = [System.Text.StringBuilder]::new()

        foreach ($file in $sourceFiles) {
            $tempMin = Join-Path $tempDir ($file.BaseName + ".min.js")
            & devkit-tool nuglify --source $file.FullName --destination $tempMin | Out-Null
            if ($LASTEXITCODE -ne 0) {
                throw "devkit-tool nuglify thất bại với file '$($file.Name)' (exit code: $LASTEXITCODE)."
            }
            $content = [System.IO.File]::ReadAllText($tempMin, [System.Text.Encoding]::UTF8)
            [void]$sb.AppendLine($content)
            [void]$sb.AppendLine()
        }

        $utf8NoBom = [System.Text.UTF8Encoding]::new($false)
        [System.IO.File]::WriteAllText($outputPath, $sb.ToString(), $utf8NoBom)

        & devkit-tool nuglify --source $outputPath --destination $outputPath | Out-Null
        if ($LASTEXITCODE -ne 0) {
            throw "devkit-tool nuglify lần cuối thất bại với '$OutputFileName' (exit code: $LASTEXITCODE)."
        }

        $sizeKb = [math]::Round((Get-Item $outputPath).Length / 1KB, 2)
        Write-Host "    Hoàn tất: $OutputFileName ($($sourceFiles.Count) files, $sizeKb KB)" -ForegroundColor Green
    }
    finally {
        Remove-Item -Path $tempDir -Recurse -Force -ErrorAction SilentlyContinue
    }
}

if (-not (Test-Path $EntitiesDir)) {
    throw "Không tìm thấy thư mục entities: '$EntitiesDir'"
}

if (-not $SkipGenerate) {
    Assert-ToolInstalled -ToolName "devkit" -InstallHint "dotnet tool install -g DynamicsCrm.DevKit.Cli"
}
Assert-ToolInstalled -ToolName "devkit-tool" -InstallHint "dotnet tool install -g DynamicsCrm.DevKit.Tool"

if ($Target -in @("All", "Form")) {
    if (-not $SkipGenerate) {
        Invoke-DevKitGenerator -ProfileName "JS-FORM" -WorkingDir $EntitiesDir
    }
    Merge-EntityJsFiles -WorkingDir $EntitiesDir -Filter "*.form.js" -OutputFileName "Entities.form.min.js"
}

if ($Target -in @("All", "WebApi")) {
    if (-not $SkipGenerate) {
        Invoke-DevKitGenerator -ProfileName "JS-WEBAPI" -WorkingDir $EntitiesDir
    }
    Merge-EntityJsFiles -WorkingDir $EntitiesDir -Filter "*.webapi.js" -OutputFileName "Entities.webapi.min.js"
}
