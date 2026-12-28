# Checks the two backup keys the owner has saved, and keeps only their public halves for the job.
# Nothing pasted here is shown, copied or written to disk. It makes no new keys and never touches the clipboard.
param([string]$Image = 'roam-db-backup:test', [string]$PublicFile = "$HOME\roam-backup-public-keys.txt")
$ErrorActionPreference = 'Stop'

docker image inspect $Image --format '{{.Id}}' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Docker Desktop is not running, or the backup image is missing.' }

# Locks a small test text with the key's public half, opens it with the private one, and gives back the public half.
$check = 'grep -o "AGE-SECRET-KEY-1[A-Z0-9]*" > /dev/shm/k; p=$(age-keygen -y /dev/shm/k 2>/dev/null) || exit 0; [ $(printf roam-ok | age -r $p | age -d -i /dev/shm/k) = roam-ok ] && echo $p'

$publics = @()
foreach ($name in 'MAIN', 'SPARE') {
  while ($true) {
    $typed = Read-Host "`nCopy the $name key from your password manager, paste it here, and press Enter" -AsSecureString
    [string]$public = (New-Object System.Net.NetworkCredential('', $typed)).Password | docker run -i --rm --network none $Image sh -c $check.Replace('"', '\"')
    if ($public -notmatch '^age1[a-z0-9]{58}$') { Write-Host 'That is not a whole key. Copy it again and retry.' -ForegroundColor Yellow }
    elseif ($publics -contains $public) { Write-Host 'That is the MAIN key again. The SPARE must be a different key.' -ForegroundColor Yellow }
    else { break }
  }
  $publics += $public
  Write-Host "The $name key works." -ForegroundColor Green
}

$publics | Set-Content -Path $PublicFile -Encoding ascii
Write-Host "`nDone. Both keys work. Tell Claude: keys done." -ForegroundColor Green
