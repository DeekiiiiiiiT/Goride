<#
  iPhone signing helper for the cloud build (.github/workflows/ios-testflight.yml).
  The owner runs this on their own PC. Nothing secret is ever printed.
  Everything private stays in %USERPROFILE%\.roam-ios and in the repo's GitHub secrets.

  Step 1   powershell -ExecutionPolicy Bypass -File scripts\ios\make-ios-certificate.ps1 -Step request
           Makes a private key + a request file (roam-ios.certSigningRequest) and opens the folder.
           Upload that file at developer.apple.com → Certificates → + → Apple Distribution, then Download.

  Step 2   ... -Step certificate
           Finds the downloaded distribution.cer, packs it with the key and saves it to GitHub
           as IOS_DIST_P12_BASE64 + IOS_DIST_P12_PASSWORD (random password, never shown).

  Step 3   ... -Step apikey   (finds AuthKey_<KeyId>.p8 in Downloads, asks for the Issuer ID)
           Finds the downloaded AuthKey_<KeyId>.p8 and saves ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8.
#>
param(
  [Parameter(Mandatory = $true)][ValidateSet('request', 'certificate', 'apikey')][string]$Step,
  [string]$KeyId,
  [string]$IssuerId,
  [string]$Repo = 'DeekiiiiiiiT/Goride'
)
$ErrorActionPreference = 'Stop'
$dir = Join-Path $env:USERPROFILE '.roam-ios'
$downloads = Join-Path $env:USERPROFILE 'Downloads'
New-Item -ItemType Directory -Force $dir | Out-Null

function Find-OpenSsl {
  foreach ($p in @("$env:ProgramFiles\Git\mingw64\bin\openssl.exe", "$env:ProgramFiles\Git\usr\bin\openssl.exe")) {
    if (Test-Path $p) { return $p }
  }
  $cmd = Get-Command openssl -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  throw 'openssl not found (it comes with Git for Windows).'
}

function Save-Secret([string]$name, [string]$value) {
  if ([string]::IsNullOrWhiteSpace($value)) { throw "Nothing to save for $name" }
  & gh secret set $name --repo $Repo --body $value | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Could not save $name to GitHub (is gh signed in?)" }
  Write-Host "Saved $name to GitHub" -ForegroundColor Green
}

$openssl = Find-OpenSsl
$key = Join-Path $dir 'roam-ios-distribution.key'
$csr = Join-Path $dir 'roam-ios.certSigningRequest'

switch ($Step) {
  'request' {
    if (-not (Test-Path $key)) {
      & $openssl genrsa -out $key 2048
      if ($LASTEXITCODE -ne 0) { throw 'Could not make the private key' }
    }
    & $openssl req -new -key $key -out $csr -subj '/CN=Roam iOS Distribution/C=JM'
    if ($LASTEXITCODE -ne 0) { throw 'Could not make the request file' }
    Write-Host ''
    Write-Host 'Done. Upload this file to Apple:' -ForegroundColor Green
    Write-Host "  $csr"
    Start-Process explorer.exe $dir
  }

  'certificate' {
    if (-not (Test-Path $key)) { throw 'Run -Step request first.' }
    $cer = Get-ChildItem -Path @($downloads, $dir) -Filter '*.cer' -ErrorAction SilentlyContinue |
      Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if (-not $cer) { throw "No .cer file found in $downloads. Download it from Apple first." }
    Write-Host "Using $($cer.FullName)"
    $pem = Join-Path $dir 'roam-ios-distribution.pem'
    $p12 = Join-Path $dir 'roam-ios-distribution.p12'
    & $openssl x509 -inform DER -in $cer.FullName -out $pem
    if ($LASTEXITCODE -ne 0) { & $openssl x509 -in $cer.FullName -out $pem }
    if ($LASTEXITCODE -ne 0) { throw 'That .cer file could not be read.' }
    # The certificate must belong to our key, or signing fails later.
    $a = (& $openssl x509 -in $pem -noout -pubkey) -join ''
    $b = (& $openssl pkey -in $key -pubout) -join ''
    if ($a -ne $b) { throw 'That certificate was not made from this PC''s request file. Upload roam-ios.certSigningRequest again.' }

    $bytes = New-Object byte[] 24
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    $env:ROAM_P12_PW = [Convert]::ToBase64String($bytes) -replace '[+/=]', 'x'
    try {
      # 3DES + SHA1: the format the Mac keychain on the build machine can always open.
      & $openssl pkcs12 -export -inkey $key -in $pem -out $p12 -name 'Roam iOS Distribution' `
        -keypbe PBE-SHA1-3DES -certpbe PBE-SHA1-3DES -macalg sha1 -passout env:ROAM_P12_PW
      if ($LASTEXITCODE -ne 0) { throw 'Could not pack the certificate' }
      Save-Secret 'IOS_DIST_P12_BASE64' ([Convert]::ToBase64String([IO.File]::ReadAllBytes($p12)))
      Save-Secret 'IOS_DIST_P12_PASSWORD' $env:ROAM_P12_PW
    } finally {
      Remove-Item Env:ROAM_P12_PW -ErrorAction SilentlyContinue
    }
    Write-Host 'Certificate is ready for the cloud build.' -ForegroundColor Green
  }

  'apikey' {
    # The Key ID is in the downloaded file's name (AuthKey_<KeyId>.p8), so it need not be typed.
    $filter = if ($KeyId) { "AuthKey_$KeyId.p8" } else { 'AuthKey_*.p8' }
    $p8 = Get-ChildItem -Path @($downloads, $dir) -Filter $filter -ErrorAction SilentlyContinue |
      Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if (-not $p8) { throw "No AuthKey_....p8 file found in $downloads. Download the key from App Store Connect first." }
    if (-not $KeyId) { $KeyId = $p8.BaseName -replace '^AuthKey_', '' }
    Write-Host "Using key file $($p8.Name)"
    if (-not $IssuerId) {
      $IssuerId = Read-Host 'Paste the Issuer ID from the App Store Connect keys page, then press Enter'
    }
    # Pasting often brings extra spaces or words along; keep just the ID itself.
    $m = [regex]::Match($IssuerId, '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}')
    if (-not $m.Success) { throw 'That does not look like an Issuer ID (it has 36 letters, numbers and dashes).' }
    $IssuerId = $m.Value
    Save-Secret 'ASC_KEY_ID' $KeyId.Trim()
    Save-Secret 'ASC_ISSUER_ID' $IssuerId.Trim()
    Save-Secret 'ASC_KEY_P8' ([IO.File]::ReadAllText($p8.FullName))
    Move-Item $p8.FullName (Join-Path $dir $p8.Name) -Force
    Write-Host "API key is ready for the cloud build. The .p8 file was moved to $dir" -ForegroundColor Green
  }
}
