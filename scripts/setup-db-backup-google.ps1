# One-time Google Cloud setup for the nightly backup (docs/plans/nightly-backup.md). Safe to run again.
# Makes two limited accounts and four empty secrets. It stores no values and starts nothing.
param([Parameter(Mandatory)][string]$Project)
function Test-Exists { param([string[]]$Arguments) $ErrorActionPreference = 'SilentlyContinue'; gcloud @Arguments --project $Project --format 'value(name)' 2>$null | Out-Null; return $LASTEXITCODE -eq 0 }
function Invoke-Step { param([string[]]$Arguments) gcloud @Arguments --project $Project --quiet --format none; if ($LASTEXITCODE -ne 0) { throw "Stopped at: gcloud $($Arguments -join ' ')" } }

Invoke-Step services, enable, cloudscheduler.googleapis.com
$job = "db-backup@$Project.iam.gserviceaccount.com"
foreach ($account in @(@('db-backup', 'Nightly backup job'), @('db-backup-starter', 'Starts the nightly backup'))) {
  if (-not (Test-Exists iam, service-accounts, describe, "$($account[0])@$Project.iam.gserviceaccount.com")) {
    Invoke-Step iam, service-accounts, create, $account[0], '--display-name', $account[1]
    Start-Sleep 10 # A new account takes a moment before it can be given access.
  }
}
foreach ($secret in 'BACKUP_SETTINGS', 'BACKUP_STORAGE_KEY', 'BACKUP_PGPASSWORD', 'BACKUP_SENTRY_CRON_URL') {
  if (-not (Test-Exists secrets, describe, $secret)) { Invoke-Step secrets, create, $secret, '--replication-policy', automatic }
  Invoke-Step secrets, add-iam-policy-binding, $secret, '--member', "serviceAccount:$job", '--role', roles/secretmanager.secretAccessor
}
# The starter gets run.invoker on this one job, in deploy-db-backup.ps1 -Schedule, once the job exists.
Write-Host 'Google is ready.'
