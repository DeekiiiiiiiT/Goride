# Makes the two backup keys (docs/plans/nightly-backup.md, Phase 0). The owner runs this in their own window.
# A private key is only ever copied to the clipboard: never shown, never written to disk.
# -HaveMain carries on after a stop: it takes the MAIN key already saved and makes only the SPARE.
# Each one is then pasted back from the password manager and has to open a test file, which proves it was saved.
param([string]$Image = 'roam-db-backup:test', [string]$PublicFile = "$HOME\roam-backup-public-keys.txt", [switch]$HaveMain)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms

if (Test-Path $PublicFile) { throw "Keys were already made: $PublicFile exists. Nothing was changed." }
docker image inspect $Image --format '{{.Id}}' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Docker Desktop is not running, or the backup image is missing.' }

function Copy-Private([string]$Text) {
  $data = New-Object System.Windows.Forms.DataObject
  $data.SetData([System.Windows.Forms.DataFormats]::UnicodeText, $Text)
  # Keep it out of Windows clipboard history and cloud clipboard.
  foreach ($format in 'ExcludeClipboardContentFromMonitorProcessing', 'CanIncludeInClipboardHistory', 'CanUploadToCloudClipboard') {
    $data.SetData($format, (New-Object System.IO.MemoryStream(, [byte[]](0, 0, 0, 0))))
  }
  [System.Windows.Forms.Clipboard]::SetDataObject($data, $true)
}

function Test-Key([string]$Private, [string]$Public) {
  $opened = $Private | docker run -i --rm --network none $Image sh -c 'grep -o "AGE-SECRET-KEY-1[A-Z0-9]*" > /dev/shm/k; printf roam-ok | age -r "$0" | age -d -i /dev/shm/k 2>/dev/null' $Public
  return $opened -eq 'roam-ok'
}

function Get-Public([string]$Private) {
  return $Private | docker run -i --rm --network none $Image sh -c 'grep -o "AGE-SECRET-KEY-1[A-Z0-9]*" | age-keygen -y 2>/dev/null'
}

$publics = @()
$names = 'MAIN', 'SPARE'
while ($HaveMain -and -not $publics) {
  $typed = Read-Host 'Copy the MAIN key from your password manager, paste it here, and press Enter' -AsSecureString
  $pasted = (New-Object System.Net.NetworkCredential('', $typed)).Password
  $public = Get-Public $pasted
  if ($public -like 'age1*' -and (Test-Key $pasted $public)) {
    $publics += $public
    $names = @('SPARE')
    Write-Host 'The MAIN key works.' -ForegroundColor Green
  } else { Write-Host 'That is not a whole key. Try again.' -ForegroundColor Yellow }
  $pasted = $null
}
foreach ($name in $names) {
  $private = docker run --rm --network none $Image sh -c 'age-keygen 2>/dev/null' | Where-Object { $_ -like 'AGE-SECRET-KEY-1*' }
  $public = Get-Public $private
  if (-not $private -or $public -notlike 'age1*') { throw 'The key could not be made.' }
  try {
    Copy-Private $private
    Write-Host "`nA NEW key, $name, is copied. Do not copy anything else until it is saved." -ForegroundColor Cyan
    Write-Host "1. In your password manager, make a new entry called: Roam backup key - $name"
    Write-Host '2. Paste the key as its password, and save.'
    while ((Read-Host 'Press Enter when it is saved, or type C and Enter to copy it again') -eq 'c') { Copy-Private $private }
  } finally {
    [System.Windows.Forms.Clipboard]::Clear()
    $private = $null
  }
  while ($true) {
    $typed = Read-Host "Now copy the $name key from your password manager, paste it here (Ctrl+V or right-click; nothing will show), and press Enter" -AsSecureString
    $pasted = (New-Object System.Net.NetworkCredential('', $typed)).Password
    if ($publics -notcontains $public -and (Test-Key $pasted $public)) { break }
    Write-Host "That is not the $name key. Try again, or press Ctrl+C to stop and start over." -ForegroundColor Yellow
  }
  $pasted = $null
  Write-Host "The $name key is saved and works." -ForegroundColor Green
  $publics += $public
}

$publics | Set-Content -Path $PublicFile -Encoding ascii
Write-Host "`nDone. Both keys work. Tell Claude: keys done." -ForegroundColor Green
