# Builds RockfortHMS.apk with the Android SDK and the JDK that ships with Android Studio.
$ErrorActionPreference = "Stop"
$here = $PSScriptRoot
$sdk = "$env:LOCALAPPDATA\Android\Sdk"
$tools = "$sdk\build-tools\36.0.0"
$androidJar = "$sdk\platforms\android-36\android.jar"
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
$jdk = "$env:JAVA_HOME\bin"
$out = "$here\build"

function Invoke-Step($exe) { & $exe @args; if ($LASTEXITCODE -ne 0) { throw "$exe failed" } }

if (Test-Path $out) { Remove-Item -Recurse -Force $out }
New-Item -ItemType Directory -Force "$out\classes", "$out\dex", "$here\signing" | Out-Null

Invoke-Step "$tools\aapt2.exe" compile --dir "$here\res" -o "$out\res.zip"
Invoke-Step "$tools\aapt2.exe" link -I $androidJar --manifest "$here\AndroidManifest.xml" --min-sdk-version 26 --target-sdk-version 36 -o "$out\base.apk" "$out\res.zip"
Invoke-Step "$jdk\javac.exe" -nowarn -source 11 -target 11 -classpath $androidJar -d "$out\classes" "$here\src\com\rockfort\hms\MainActivity.java"
$classes = (Get-ChildItem -Recurse "$out\classes" -Filter *.class).FullName
Invoke-Step "$tools\d8.bat" --release --lib $androidJar --min-api 26 --output "$out\dex" @classes
Push-Location "$out\dex"
Invoke-Step "$tools\aapt.exe" add "$out\base.apk" classes.dex
Pop-Location
Invoke-Step "$tools\zipalign.exe" -f -p 4 "$out\base.apk" "$out\aligned.apk"

# The signing key is made once. Keep the signing folder safe: updates must use the same key.
$key = "$here\signing\rockfort.jks"
$passFile = "$here\signing\password.txt"
if (-not (Test-Path $key)) {
    $pass = [guid]::NewGuid().ToString("N")
    Set-Content -Path $passFile -Value $pass -Encoding ascii -NoNewline
    Invoke-Step "$jdk\keytool.exe" -genkeypair -keystore $key -alias rockfort -keyalg RSA -keysize 2048 -validity 10000 -storepass (Get-Content $passFile) -keypass (Get-Content $passFile) -dname "CN=Rockfort HMS"
}
Invoke-Step "$tools\apksigner.bat" sign --ks $key --ks-key-alias rockfort --ks-pass "file:$passFile" --out "$here\RockfortHMS.apk" "$out\aligned.apk"
Invoke-Step "$tools\apksigner.bat" verify "$here\RockfortHMS.apk"
Write-Host "Built $here\RockfortHMS.apk"
