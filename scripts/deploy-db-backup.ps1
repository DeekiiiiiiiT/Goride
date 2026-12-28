# Nightly backup job (docs/plans/nightly-backup.md). Run by hand; no GitHub workflow touches the backup.
#   .\scripts\deploy-db-backup.ps1              build and update the job (does not run it)
#   .\scripts\deploy-db-backup.ps1 -Schedule    also turn on the nightly run, 07:30 UTC (2:30 am Jamaica)
# Requires gcloud auth and GOOGLE_CLOUD_PROJECT.
param([switch]$Schedule)
$ErrorActionPreference = "Stop"
$Project = $env:GOOGLE_CLOUD_PROJECT
if (-not $Project) { throw "Set GOOGLE_CLOUD_PROJECT to the Google Cloud project id." }
$Region = "us-east1"

gcloud builds submit --project $Project --config cloudbuild.db-backup.yaml .
if ($LASTEXITCODE -ne 0) { throw "The build failed. The job was not changed." }

if ($Schedule) {
  # A separate account that can do one thing: start this job.
  $Starter = "db-backup-starter@$Project.iam.gserviceaccount.com"
  gcloud run jobs add-iam-policy-binding db-backup --project $Project --region $Region `
    --member "serviceAccount:$Starter" --role roles/run.invoker --quiet
  if ($LASTEXITCODE -ne 0) { throw "The timer was not given the right to start the job." }
  $Uri = "https://run.googleapis.com/v2/projects/$Project/locations/$Region/jobs/db-backup:run"
  gcloud scheduler jobs create http db-backup-nightly --project $Project --location $Region `
    --schedule "30 7 * * *" --time-zone "Etc/UTC" --uri $Uri --http-method POST --oauth-service-account-email $Starter
  if ($LASTEXITCODE -ne 0) { throw "The nightly schedule was not created." }
}
