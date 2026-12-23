[CmdletBinding()]
param(
    [int]$VersionCode = 821,
    [string]$VersionName = '8.2.1',
    [switch]$Unsigned
)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
if ($VersionCode -le 820) { throw 'Select a version above the 8.2.0 baseline.' }
if (!$env:JAVA_HOME -or !$env:ANDROID_HOME) { throw 'Set JAVA_HOME and ANDROID_HOME.' }
$homeDir = Join-Path ([IO.Path]::GetTempPath()) ('tasky-build-' + [guid]::NewGuid().ToString('N'))
$audio = Join-Path $PWD 'android/audio/tasky-madinah-qasas.ogg'
if ((Get-FileHash $audio).Hash -ne 'F7D7969C6C45440948B6A835FAC1368AF4856369C5F80283E01C6DA32F45CCC1') { throw 'Unexpected adhan recording.' }
& node v5/android820-build.mjs
if ($LASTEXITCODE) { throw 'Web bundling failed' }
$mode = @{TestOnly = !$Unsigned; Unsigned = $Unsigned}
& "$PSScriptRoot/build-android.ps1" -TaskyWird -BuildHome $homeDir -Dist .preview/android820 -VersionCode $VersionCode -VersionName $VersionName @mode
if ($LASTEXITCODE) { throw 'Android build failed' }
$apk = if ($Unsigned) {'Tasky-unsigned.apk'} else {"Tasky-TEST-$VersionName.apk"}
$path = Join-Path $homeDir $apk
$bt = Get-ChildItem "$env:ANDROID_HOME/build-tools" -Directory | Where-Object Name -Match '^\d+\.\d+\.\d+$' | Sort-Object { [version]$_.Name } -Descending | Select-Object -First 1
$id = if ($Unsigned) {'app.baytna.taskywird'} else {'app.baytna.taskywird.test'}
$info = & "$($bt.FullName)/aapt.exe" dump badging $path
if ($LASTEXITCODE -or !($info[0].StartsWith("package: name='$id' versionCode='$VersionCode'"))) { throw 'Unexpected APK identity' }
New-Item -Path 'artifacts' -ItemType Directory -Force | Out-Null
Copy-Item -LiteralPath $path -Destination "artifacts/$apk" -Force
Write-Output "Built $id version $VersionCode"
Get-FileHash "artifacts/$apk"
