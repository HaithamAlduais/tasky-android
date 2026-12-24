[CmdletBinding()]
param(
    [switch]$TaskyPreview,
    [switch]$TaskyWird,
    [switch]$TestOnly,
    [switch]$Unsigned,
    [switch]$ExistingOnly,
    [switch]$NoBundledAdhan,
    [string]$BuildHome,
    [string]$Dist,
    [string]$AdhanFile,
    [string]$Sdk,
    [string]$JavaHome = $env:JAVA_HOME,
    [string]$VersionName = '1.0.0',
    [ValidateRange(1, 2100000000)][int]$VersionCode = 1
)

$ErrorActionPreference = 'Stop'
if ($TaskyWird -and $TaskyPreview) { throw 'Choose one Android package identity.' }
if (($TestOnly -or $Unsigned) -and !$TaskyWird) { throw 'Select -TaskyWird for the cloud build.' }
if ($TestOnly -and $Unsigned) { throw 'Choose test or unsigned, not both.' }
if ($TaskyWird -and !$TestOnly -and $VersionCode -le 820) { throw 'Update builds require a version code above 820.' }
$project = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$repo = (Resolve-Path -LiteralPath (Join-Path $project '..')).Path
$source = Join-Path $project 'android'
if (!$Dist) { $Dist = Join-Path $project 'dist' }
$Dist = (Resolve-Path -LiteralPath $Dist).Path
if (!(Test-Path -LiteralPath (Join-Path $Dist 'index.html') -PathType Leaf)) { throw 'Build the public Web app before packaging Android.' }
if ($VersionName -notmatch '^\d+\.\d+\.\d+(?:[-.][A-Za-z0-9.-]+)?$') { throw 'Use a semantic version for the public APK.' }

if (!$Sdk) { $Sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { Join-Path $env:LOCALAPPDATA 'Android\Sdk' } }
if (!$JavaHome) { throw 'Point JAVA_HOME to the installed JDK.' }
$bin = Join-Path $JavaHome 'bin'
$buildTools = Get-ChildItem -LiteralPath (Join-Path $Sdk 'build-tools') -Directory |
    Where-Object Name -Match '^\d+\.\d+\.\d+$' | Sort-Object { [version]$_.Name } -Descending | Select-Object -First 1
$platform = Get-ChildItem -LiteralPath (Join-Path $Sdk 'platforms') -Directory |
    Where-Object Name -Match '^android-\d+(?:\.\d+)?$' |
    Sort-Object { [double]($_.Name -replace '^android-', '') } -Descending | Select-Object -First 1
if (!$buildTools -or !$platform) { throw 'Install Android SDK build tools and a current Android platform.' }
$androidJar = Join-Path $platform.FullName 'android.jar'

$private = Join-Path $repo '.baytna-private'
if ($BuildHome) { $private = [IO.Path]::GetFullPath($BuildHome) }
$stageRoot = Join-Path $private 'public-android-build'
$stage = Join-Path $stageRoot ([Guid]::NewGuid().ToString('N'))
$assets = Join-Path $stage 'assets'
$classes = Join-Path $stage 'classes'
$javaSources = Join-Path $stage 'generated'
$dex = Join-Path $stage 'dex'
foreach ($folder in @($assets, $classes, $javaSources, $dex)) { New-Item -Path $folder -ItemType Directory -Force | Out-Null }

$restricted = Get-ChildItem -LiteralPath $Dist -File -Recurse | Where-Object Name -Match '(?i)(?:private|backup|keystore|secret)'
if ($restricted) { throw 'The public distribution contains a file name reserved for private records.' }
Copy-Item -LiteralPath $Dist -Destination (Join-Path $assets 'web') -Recurse
$adhanAsset = 'assets/alarm-sounds/madinah-adhan.ogg'
if (!$NoBundledAdhan) {
if (!$AdhanFile) {
    $AdhanFile = Join-Path $project 'android/audio/tasky-madinah-qasas.ogg'
    if (!(Test-Path -LiteralPath $AdhanFile)) { $AdhanFile = Join-Path $private 'tasky-madinah-qasas.ogg' }
}
if (!(Test-Path -LiteralPath $AdhanFile -PathType Leaf)) { throw 'Supply the Madinah adhan as an Ogg Vorbis file with -AdhanFile.' }
$AdhanFile = (Resolve-Path -LiteralPath $AdhanFile).Path
$adhanStage = Join-Path $stage $adhanAsset
New-Item -Path (Split-Path -Parent $adhanStage) -ItemType Directory -Force | Out-Null
Copy-Item -LiteralPath $AdhanFile -Destination $adhanStage
} elseif ($AdhanFile) { throw 'Do not supply a recording for the public review build.' }

function Invoke-BuildProgram([string]$Program, [string[]]$Arguments) {
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "Android build tool failed: $([IO.Path]::GetFileName($Program)) ($LASTEXITCODE)" }
}

$aapt = Join-Path $buildTools.FullName 'aapt2.exe'
$compiledRes = Join-Path $stage 'compiled-res.zip'
$raw = Join-Path $stage 'raw.apk'
$aligned = Join-Path $stage 'aligned.apk'
$signed = Join-Path $stage 'signed.apk'
$classesJar = Join-Path $stage 'classes.jar'
Invoke-BuildProgram $aapt @('compile', '--dir', (Join-Path $source 'res'), '-o', $compiledRes)
$packageArgs = @()
if ($TaskyPreview) { $packageArgs = @('--rename-manifest-package','app.baytna.taskypreview') }
if ($TaskyWird) { $packageArgs = @('--rename-manifest-package','app.baytna.taskywird') }
if ($TestOnly) { $packageArgs = @('--rename-manifest-package','app.baytna.taskywird.test') }
Invoke-BuildProgram $aapt (@('link', '-I', $androidJar) + $packageArgs + @('--manifest', (Join-Path $source 'AndroidManifest.xml'), '--java', $javaSources,
    '--min-sdk-version', '24', '--target-sdk-version', '36', '--version-code', "$VersionCode", '--version-name', $VersionName,
    '-o', $raw, $compiledRes))

# The built-in model's engine (LiteRT-LM and what it needs at runtime), fetched once by Gradle into .baytna-private.
$engineLibs = Join-Path $private 'android-engine-libs'
if (!(Test-Path -LiteralPath (Join-Path $engineLibs 'litertlm-android-0.20.1.aar'))) {
    if ($ExistingOnly) { throw 'Offline build requires the cached engine.' }
    $gradle = Join-Path $repo 'mobile\android\gradlew.bat'
    if ($BuildHome -or !(Test-Path -LiteralPath $gradle)) { $gradle = (Get-Command gradle.bat -ErrorAction Stop).Source }
    if (!(Test-Path -LiteralPath $gradle)) { throw 'Fetch the LiteRT-LM engine first: gradle -p android/engine fetch -Pout=<.baytna-private/android-engine-libs>.' }
    $env:JAVA_HOME = $JavaHome
    & $gradle -p (Join-Path $source 'engine') fetch "-Pout=$engineLibs" -q
    if ($LASTEXITCODE -ne 0) { throw 'Could not fetch the LiteRT-LM engine.' }
}
$depJars = Join-Path $stage 'deps'
$nativeLibs = Join-Path $stage 'lib\arm64-v8a'
$javaResources = Join-Path $stage 'java-resources'
foreach ($folder in @($depJars, $nativeLibs, $javaResources)) { New-Item -Path $folder -ItemType Directory -Force | Out-Null }
Add-Type -AssemblyName System.IO.Compression.FileSystem
function Copy-ZipEntry($Entry, [string]$Target) {
    New-Item -Path (Split-Path -Parent $Target) -ItemType Directory -Force | Out-Null
    [IO.Compression.ZipFileExtensions]::ExtractToFile($Entry, $Target, $true)
}
foreach ($library in Get-ChildItem -LiteralPath $engineLibs -File) {
    $zip = [IO.Compression.ZipFile]::OpenRead($library.FullName)
    try {
        if ($library.Extension -eq '.aar') {
            foreach ($entry in $zip.Entries) {
                if ($entry.FullName -eq 'classes.jar') { Copy-ZipEntry $entry (Join-Path $depJars "$($library.BaseName).jar") }
                elseif ($entry.FullName -match '^libs/([^/]+\.jar)$') { Copy-ZipEntry $entry (Join-Path $depJars "$($library.BaseName)-$($Matches[1])") }
                elseif ($entry.FullName -match '^jni/arm64-v8a/([^/]+\.so)$') { Copy-ZipEntry $entry (Join-Path $nativeLibs $Matches[1]) }
            }
        } else {
            Copy-Item -LiteralPath $library.FullName -Destination (Join-Path $depJars $library.Name)
        }
    } finally { $zip.Dispose() }
}
# d8 keeps only classes: carry the service registrations and Kotlin built-ins the libraries read as resources.
foreach ($jar in Get-ChildItem -LiteralPath $depJars -File -Filter '*.jar') {
    $zip = [IO.Compression.ZipFile]::OpenRead($jar.FullName)
    try {
        foreach ($entry in $zip.Entries) {
            if ($entry.Name -and ($entry.FullName -like 'META-INF/services/*' -or $entry.FullName -match '^kotlin/.+\.kotlin_builtins$')) {
                Copy-ZipEntry $entry (Join-Path $javaResources $entry.FullName.Replace('/', '\'))
            }
        }
    } finally { $zip.Dispose() }
}
$engineJars = @(Get-ChildItem -LiteralPath $depJars -File -Filter '*.jar' | ForEach-Object FullName)
# The engine ships Java 25 class files; javac 17 reads them for signatures only once their version says 61.
# These relabelled copies are for compiling against; the APK gets the untouched jars through d8.
$compileJars = Join-Path $stage 'compile-deps'
New-Item -Path $compileJars -ItemType Directory -Force | Out-Null
$compileClasspath = foreach ($jar in $engineJars) {
    $copy = Join-Path $compileJars ([IO.Path]::GetFileName($jar))
    # Rebuild the compile-only archive. In-place updates can corrupt the
    # central directory of AndroidX JARs on recent PowerShell runtimes.
    $zip = [IO.Compression.ZipFile]::OpenRead($jar)
    $outputZip = [IO.Compression.ZipFile]::Open($copy, 'Create')
    try {
        foreach ($entry in @($zip.Entries | Where-Object { $_.FullName.EndsWith('.class') })) {
            $stream = $entry.Open()
            $outputStream = $outputZip.CreateEntry($entry.FullName).Open()
            try {
                $head = New-Object byte[] 8
                $pos = 0
                while ($pos -lt 8) {
                    $n = $stream.Read($head, $pos, (8 - $pos))
                    if (!$n) { throw 'Truncated class header' }
                    $pos += $n
                }
                if ($head[7] -gt 61) { $head[6] = 0; $head[7] = 61 }
                $outputStream.Write($head, 0, 8)
                $stream.CopyTo($outputStream)
            } finally { $outputStream.Dispose(); $stream.Dispose() }
        }
    } finally { $outputZip.Dispose(); $zip.Dispose() }
    $copy
}
$javaClasspath = (@($androidJar) + @($compileClasspath)) -join [IO.Path]::PathSeparator

$javaFiles = @(Get-ChildItem -LiteralPath (Join-Path $source 'src'), $javaSources -File -Recurse -Filter '*.java' | ForEach-Object FullName)
Invoke-BuildProgram (Join-Path $bin 'javac.exe') (@('--release', '8', '-encoding', 'UTF-8', '-classpath', $javaClasspath, '-d', $classes) + $javaFiles)
Invoke-BuildProgram (Join-Path $bin 'jar.exe') @('--create', '--file', $classesJar, '-C', $classes, '.')
# Many inputs: pass them in an argument file, past Windows' command-line limit.
$d8Arguments = Join-Path $stage 'd8-arguments.txt'
(@('--lib', $androidJar, '--min-api', '24', '--release', '--output', $dex, $classesJar) + $engineJars) |
    Set-Content -LiteralPath $d8Arguments -Encoding ascii
Invoke-BuildProgram (Join-Path $buildTools.FullName 'd8.bat') @("@$d8Arguments")
$dexFiles = @(Get-ChildItem -LiteralPath $dex -File -Filter 'classes*.dex' | ForEach-Object Name)
# The Windows AAPT asset writer stores backslashes. Android lookup requires slash-delimited ZIP names.
Invoke-BuildProgram (Join-Path $bin 'jar.exe') (@('--update', '--file', $raw, '-C', $stage, 'assets/web', '-C', $stage, 'lib') + @($dexFiles | ForEach-Object { @('-C', $dex, $_) }))
$resourceFiles = @(Get-ChildItem -LiteralPath $javaResources -File -Recurse)
if ($resourceFiles) { Invoke-BuildProgram (Join-Path $bin 'jar.exe') @('--update', '--file', $raw, '-C', $javaResources, '.') }
# Android streams the adhan from a file descriptor, so store it without ZIP compression.
if (!$NoBundledAdhan) { Invoke-BuildProgram (Join-Path $bin 'jar.exe') @('--update', '--file', $raw, '--no-compress', '-C', $stage, $adhanAsset) }
Invoke-BuildProgram (Join-Path $buildTools.FullName 'zipalign.exe') @('-f', '4', $raw, $aligned)

$keystore = Join-Path $private 'baytna-public-android-signing.p12'
$credential = Join-Path $private 'baytna-public-android-signing.dpapi'
if ($TaskyPreview) {
    $keystore = Join-Path $private 'tasky-preview56-signing.p12'
    $credential = Join-Path $private 'tasky-preview56-signing.dpapi'
    if (!(Test-Path -LiteralPath $keystore)) { throw 'Restore the Tasky preview signing identity first.' }
}
if ($TaskyWird) {
    $keystore = Join-Path $private 'tasky-wird-signing.p12'
    $credential = Join-Path $private 'tasky-wird-signing.dpapi'
    if ($TestOnly) {
        $keystore = Join-Path $stage 'test-only.p12'
        $credential = Join-Path $stage 'test-only.dpapi'
    } elseif (!$Unsigned -and !(Test-Path -LiteralPath $keystore)) {
        throw 'Missing 8.2 update signing identity. Use -TestOnly to build a separate test app.'
    }
}
$signer = Join-Path $buildTools.FullName 'apksigner.bat'
if ($Unsigned) {
    Copy-Item -LiteralPath $aligned -Destination (Join-Path $private 'Tasky-unsigned.apk') -Force
    Write-Output 'Unsigned input for isolated signing only.'
    return
}
$hasKey = Test-Path -LiteralPath $keystore -PathType Leaf
$hasCredential = Test-Path -LiteralPath $credential -PathType Leaf
if ($ExistingOnly -and (!$hasKey -or !$hasCredential)) { throw 'Offline build requires an existing signing identity.' }
if ($hasKey -ne $hasCredential) { throw 'The existing public signing identity is incomplete. Restore the matching key and credential.' }
if ($hasKey) {
    $secret = (Get-Content -LiteralPath $credential -Raw).Trim() | ConvertTo-SecureString
    $env:BAYTNA_PUBLIC_ANDROID_STORE_PASS = [System.Net.NetworkCredential]::new('', $secret).Password
} else {
    $env:BAYTNA_PUBLIC_ANDROID_STORE_PASS = [Guid]::NewGuid().ToString('N') + [Guid]::NewGuid().ToString('N')
    $secret = $env:BAYTNA_PUBLIC_ANDROID_STORE_PASS | ConvertTo-SecureString -AsPlainText -Force
}

try {
    if (!$hasKey) {
        $newKey = Join-Path $stage 'new-public-signer.p12'
        Invoke-BuildProgram (Join-Path $bin 'keytool.exe') @('-genkeypair', '-alias', 'baytna-life', '-keyalg', 'RSA', '-keysize', '3072',
            '-validity', '10000', '-storetype', 'PKCS12', '-keystore', $newKey,
            '-storepass:env', 'BAYTNA_PUBLIC_ANDROID_STORE_PASS', '-keypass:env', 'BAYTNA_PUBLIC_ANDROID_STORE_PASS',
            '-dname', 'CN=Baytna Public Android')
        $secret | ConvertFrom-SecureString | Set-Content -LiteralPath $credential -Encoding ascii
        Move-Item -LiteralPath $newKey -Destination $keystore
    }
    Invoke-BuildProgram $signer @('sign', '--ks', $keystore, '--ks-key-alias', 'baytna-life', '--ks-pass', 'env:BAYTNA_PUBLIC_ANDROID_STORE_PASS',
        '--key-pass', 'env:BAYTNA_PUBLIC_ANDROID_STORE_PASS', '--v4-signing-enabled', 'false', '--out', $signed, $aligned)
    Invoke-BuildProgram $signer @('verify', '--verbose', '--print-certs', $signed)
} finally {
    Remove-Item Env:BAYTNA_PUBLIC_ANDROID_STORE_PASS -ErrorAction SilentlyContinue
    $secret.Dispose()
}

$artifact = Join-Path $private "Baytna-Public-Android-$VersionName.apk"
if ($TaskyPreview) { $artifact = Join-Path $private "Tasky-Preview-$VersionName.apk" }
if ($TaskyWird) { $artifact = Join-Path $private "Tasky-Wird-$VersionName.apk" }
if ($TestOnly) { $artifact = Join-Path $private "Tasky-TEST-$VersionName.apk" }
if ($TaskyWird -and !$TestOnly) {
    $certificate = & $signer verify --print-certs $signed
    if ($LASTEXITCODE -ne 0 -or !($certificate -match 'certificate SHA-256 digest: 9c02b3df625e70e2580e764eb1ee792f48605c5f85e943c3007eaa4f18fd2ead$')) {
        throw 'The signing certificate does not match Tasky Wird 8.2.0.'
    }
}
$archive = [IO.Compression.ZipFile]::OpenRead($signed)
try {
    $members = @($archive.Entries | Where-Object { $_.FullName.StartsWith('assets/web/') -and $_.Name })
    $files = @(Get-ChildItem -LiteralPath $Dist -Recurse -File)
    if ($members.Count -ne $files.Count -or !($archive.GetEntry('classes.dex'))) { throw 'Unexpected Android package contents.' }
    foreach ($file in $files) {
        $relative = $file.FullName.Substring($Dist.Length + 1).Replace('\', '/')
        $member = $archive.GetEntry("assets/web/$relative")
        if (!$member) { throw "Missing Android asset: $relative" }
        $stream = $member.Open()
        try { $embedded = (Get-FileHash -InputStream $stream -Algorithm SHA256).Hash } finally { $stream.Dispose() }
        if ($embedded -ne (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash) { throw "Android asset mismatch: $relative" }
    }
    $sounds = @($archive.Entries | Where-Object { $_.FullName.StartsWith('assets/alarm-sounds/') -and $_.Name })
    if ($NoBundledAdhan) {
        if ($sounds.Count -ne 0 -or $archive.GetEntry('assets/web/licenses/madinah-adhan.txt')) { throw 'Found personal recording or notice in the public review build.' }
    } else {
    $member = $archive.GetEntry($adhanAsset)
    if ($sounds.Count -ne 1 -or !$member -or $member.Length -ne $member.CompressedLength) { throw 'The Madinah adhan must be the only alarm recording and be stored without ZIP compression.' }
    $stream = $member.Open()
    try { $embedded = (Get-FileHash -InputStream $stream -Algorithm SHA256).Hash } finally { $stream.Dispose() }
    if ($embedded -ne (Get-FileHash -LiteralPath $AdhanFile -Algorithm SHA256).Hash) { throw 'Packaged Madinah adhan differs from the source recording.' }
    }
} finally { $archive.Dispose() }
Write-Output "PASS bytes and paths of all $($files.Count) web assets."
if ($NoBundledAdhan) { Write-Output 'PASS no bundled prayer recording or personal-use notice.' }
else { Write-Output 'PASS single Madinah adhan recording, source bytes and streaming storage.' }
if ($ExistingOnly) {
    Move-Item -LiteralPath $signed -Destination $artifact
} else {
    Move-Item -LiteralPath $signed -Destination $artifact -Force
}
$aaptClassic = Join-Path $buildTools.FullName 'aapt.exe'
& $aaptClassic dump badging $artifact | Select-String '^package:|^sdkVersion:|^targetSdkVersion:|^uses-permission:|^launchable-activity:' | ForEach-Object Line
if ($LASTEXITCODE -ne 0) { throw 'Could not inspect the APK manifest.' }
[pscustomobject]@{
    Path = $artifact
    Bytes = (Get-Item -LiteralPath $artifact).Length
    SHA256 = (Get-FileHash -LiteralPath $artifact -Algorithm SHA256).Hash
}
