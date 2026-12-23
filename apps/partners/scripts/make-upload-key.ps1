# Makes the Plug Partners upload key for the Play Store. The owner runs it once and types the password here;
# it is never shown, never sent anywhere, and never put on the command line. Nothing that exists is replaced.
#   -TestRun: a throwaway key in a temporary folder, removed again.
param([switch]$TestRun)
$ErrorActionPreference = 'Stop'
$alias = 'roam-plug-partners'
$key = Join-Path $env:USERPROFILE 'roam-plug-partners-upload-key.jks'
$places = @((Join-Path $PSScriptRoot '..\android'), 'C:\Roam\Goride\apps\partners\android') | Where-Object { Test-Path $_ } | ForEach-Object { (Resolve-Path $_).Path } | Select-Object -Unique
$temp = $null
if ($TestRun) {
  $temp = Join-Path ([IO.Path]::GetTempPath()) ('plug-partners-key-test-' + [Guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory $temp | Out-Null
  $key = Join-Path $temp 'test.jks'; $places = @($temp)
}
function Read-Secret([string]$ask) {
  $s = Read-Host $ask -AsSecureString
  $p = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)
  try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($p) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($p) }
}
$keytool = @($env:JAVA_HOME, (Join-Path $env:ProgramFiles 'Android\Android Studio\jbr'), (Join-Path $env:LOCALAPPDATA 'Programs\Android\Android Studio\jbr')) |
  Where-Object { $_ } | ForEach-Object { Join-Path $_ 'bin\keytool.exe' } | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $keytool) { Write-Host 'Android Studio was not found on this PC. Nothing was made.' -ForegroundColor Red; exit 1 }
if (Test-Path $key) { Write-Host "The key is already there: $key. Nothing was changed." -ForegroundColor Yellow; exit 1 }
$there = $places | Where-Object { Test-Path (Join-Path $_ 'keystore.properties') }
if ($there) { Write-Host "Settings for a key are already in $there. Nothing was changed." -ForegroundColor Yellow; exit 1 }

if ($TestRun) { $pw = 'Te\st:=#!' + [Guid]::NewGuid().ToString('N') } else {
  Write-Host ''
  Write-Host 'Choose a password for the Plug Partners key. Save it in your password manager.'
  Write-Host 'At least 12 letters, numbers or signs, no spaces. You will not see it as you type.'
  while ($true) {
    $pw = Read-Secret 'Password'
    if ($pw -notmatch '^[\x21-\x7E]{12,64}$') { Write-Host 'Use 12 to 64 plain letters, numbers or signs, no spaces. Try again.' -ForegroundColor Yellow; continue }
    if ((Read-Secret 'Same password again') -cne $pw) { Write-Host 'Those two were different. Try again.' -ForegroundColor Yellow; continue }
    break
  }
}
$ok = $false
try {
  $env:ROAM_KEY_PASS = $pw
  & $keytool -genkeypair -keystore $key -storetype PKCS12 -alias $alias -keyalg RSA -keysize 2048 -validity 10000 -dname 'CN=Roam Plug Partners, O=Roam Enterprise, C=JM' '-storepass:env' ROAM_KEY_PASS '-keypass:env' ROAM_KEY_PASS
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path $key)) { throw 'The key was not made.' }
  $safe = $pw.Replace('\', '\\'); $file = $key.Replace('\', '\\').Replace(':', '\:')
  $text = "storeFile=$file`nkeyAlias=$alias`nstorePassword=$safe`nkeyPassword=$safe`n"
  foreach ($p in $places) { [IO.File]::WriteAllText((Join-Path $p 'keystore.properties'), $text, (New-Object Text.ASCIIEncoding)) }
  $out = & $keytool -list -keystore $key -alias $alias '-storepass:env' ROAM_KEY_PASS
  if ($LASTEXITCODE -ne 0) { throw 'The key was made but could not be opened again.' }
  $ok = $true
} catch { Write-Host $_.Exception.Message -ForegroundColor Red } finally { Remove-Item Env:ROAM_KEY_PASS -ErrorAction SilentlyContinue; if (-not $TestRun) { $pw = $null } }
if ($TestRun) {
  # Read back the way the Android build reads it.
  $got = @{}; Get-Content (Join-Path $temp 'keystore.properties') | ForEach-Object { $k, $v = $_ -split '=', 2; $got[$k] = $v.Replace('\:', ':').Replace('\\', '\') }
  Write-Host "made and opened: $ok; password reads back: $($got.storePassword -ceq $pw); path reads back: $($got.storeFile -eq $key)"
  Remove-Item -LiteralPath $temp -Recurse -Force
}
if (-not $ok) { exit 1 }
if (-not $TestRun) {
  Write-Host ''
  Write-Host 'Done. The key works.' -ForegroundColor Green
  Write-Host "Key file: $key"
  Write-Host 'Now copy that file somewhere safe outside this PC (a USB stick or your private drive).'
}
