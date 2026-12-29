# Helps the owner save Supabase's Vault master key (docs/plans/nightly-backup.md, "What a copy does not contain").
# The owner runs this in their own window. The key is only copied to the clipboard: never shown, never written to disk.
# It is then pasted back from the password manager, which proves the saved one is right.
param([Parameter(Mandatory)][string]$Project, [string]$Supabase = "$PSScriptRoot\..\..\node_modules\.bin\supabase.CMD")
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms

function Copy-Private([string]$Text) {
  # Windows sometimes drops the first copy, so look, and copy again until it is really there.
  for ($try = 1; $try -le 10; $try++) {
    $data = New-Object System.Windows.Forms.DataObject
    $data.SetData([System.Windows.Forms.DataFormats]::UnicodeText, $Text)
    # Keep it out of Windows clipboard history and cloud clipboard.
    foreach ($format in 'ExcludeClipboardContentFromMonitorProcessing', 'CanIncludeInClipboardHistory', 'CanUploadToCloudClipboard') {
      $data.SetData($format, (New-Object System.IO.MemoryStream(, [byte[]](0, 0, 0, 0))))
    }
    [System.Windows.Forms.Clipboard]::SetDataObject($data, $true, 5, 100)
    Start-Sleep -Milliseconds 300
    if ([System.Windows.Forms.Clipboard]::GetText() -ceq $Text) { return }
  }
  throw 'Windows would not copy the key. Nothing was saved. Tell Claude: no copy.'
}

Write-Host 'Getting the key from Supabase...'
$ErrorActionPreference = 'Continue'
$answer = (& $Supabase encryption get-root-key --project-ref $Project 2>$null) -join "`n"
$ErrorActionPreference = 'Stop'
$found = [regex]::Matches($answer, '(?<![0-9A-Za-z])[0-9a-fA-F]{64}(?![0-9A-Za-z])')
$answer = $null
if ($found.Count -ne 1) { throw 'Supabase did not give a key. Nothing was copied. Tell Claude: no key.' }
$key = $found[0].Value
try {
  Copy-Private $key
  Write-Host "`nThe key is copied. Do not copy anything else until it is saved." -ForegroundColor Cyan
  Write-Host '1. In your password manager, make a new entry called: Roam Supabase master key'
  Write-Host '2. Paste the key as its password, and save.'
  while ((Read-Host 'Press Enter when it is saved, or type C and Enter to copy it again') -eq 'c') { Copy-Private $key }
  [System.Windows.Forms.Clipboard]::Clear()
  while ($true) {
    $typed = Read-Host "`nNow copy that key from your password manager, paste it here (nothing or only stars will show), and press Enter" -AsSecureString
    if ((New-Object System.Net.NetworkCredential('', $typed)).Password.Trim() -ceq $key) { break }
    Write-Host 'That is not the same key. Copy it from the new entry and try again.' -ForegroundColor Yellow
  }
  Write-Host "`nDone. The key is saved correctly. Tell Claude: master key done." -ForegroundColor Green
} finally {
  [System.Windows.Forms.Clipboard]::Clear()
  $key = $null
}
