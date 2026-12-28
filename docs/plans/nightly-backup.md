# Nightly backup (database and files)

Written 28 Dec 2026. Status: **Phase 1 built and tested on fake data (28 Dec). Nothing is live.** The storage, its locks, both keys, and the Google accounts are set up. Owner chose: a copy outside Supabase, stored with Cloudflare.
This repo is public. Never write account names, keys, passwords, connection strings or real data in this file or in the code.

## What it is
Every night at **2:30 am Jamaica time (07:30 UTC)** a small Google Cloud job copies the live database, locks the copy with the owner's key, and stores it in a **separate Cloudflare account**. New photos and files are copied too. If a night fails or is missed, the owner gets an email.

Supabase's own daily backups stay on. They are the first choice for a quick recovery. This copy is for the cases they can't cover: Supabase is down or the account is lost, or the problem is older than 7 days.

**Most that can be lost:** one day of records. **Time to recover:** unknown until the practice restore measures it.

## Facts checked on 28 Dec 2026
| Fact | Value |
|---|---|
| Database | Postgres 17.6, 642 MB, us-east-1 |
| Supabase's backups | Daily, about 09:06 UTC, last 8 all completed. Restore to the minute is off |
| Skippable data | `net._http_response` 71 MB and `cron.job_run_details` 26 MB: logs only |
| Scheduled jobs | 82. The 07:00 UTC hour is one of the quietest; no daily job starts between 07:01 and 08:17 |
| Vault | 2 locked secrets. Their master key is **not** in any database copy |
| Files | `roam-private` and `roam-public` on R2. **Total size not known yet** |
| Google Cloud | Already runs `recon-worker` in us-east1 |

## Rules
1. **The job can lock a backup but never open one.** It holds only the public half of the key. Only the owner holds the private half, in the password manager and on one offline copy.
2. **The job has no right to change live data.** It has its own read-only database login and a read-only key for the live files. Limit found on 28 Dec: some existing database functions are open to every login, so whoever held this password could still call those. Closing them is its own job.
3. **Backups can't be deleted early.** Storage locks refuse deletes and overwrites, even from the job. Only the owner's Cloudflare sign-in can remove a lock.
4. **A backup counts only after it is checked.** An empty, broken or suddenly small copy is a failure, not a success.
5. **Silence is a failure.** The alert comes when a run fails and also when it never starts.
6. **No GitHub workflow touches this.** The repo is public. The code can be public; keys live only in Google Secret Manager.
7. **Real data is never restored onto the test copy slots.** A practice restore uses its own sealed container, which is deleted afterwards.
8. **Not finished until a restore has worked.**

## How a night runs
1. Google Cloud Scheduler starts the `db-backup` job. Only one run at a time; a second run exits.
2. Tell Sentry "started".
3. Name this copy with its date and time, so a second run in a day never overwrites the first.
4. Copy the database with `pg_dump` 17 (custom format, one connection), plus the list of roles without passwords.
   - Uses Supabase's session connection on port 5432. The direct one needs IPv6.
   - Keeps the **structure** of the two log tables above and skips their rows.
   - Includes sign-in accounts (`auth`), `vault`, `cron` and the migration logbook.
   - Gives up after 60 seconds if a table is locked, so it never holds up a migration for long.
5. Check it: every row in the file can be read back, the key tables are in it, and it is at least 70% of the last good size. The job queues, which `pg_dump` leaves out, are kept in a small file beside it.
6. Lock it with `age`, for two keys: the main one and the spare.
7. Upload the copy and a small unlocked note with date, size, checksum, Postgres version and table count. No names or records in the note.
8. Copy new files (see below).
9. Tell Sentry "ok", or "error" with a short reason. Errors never print the connection string.

Temporary faults retry once after 10 minutes. After that it is a failure and the owner is told.

## Where copies go and how long they stay
| Folder | What | Locked for | Deleted after |
|---|---|---|---|
| `daily/<date>/` | Database, every night | 30 days | 35 days |
| `monthly/<month>/` | Database, first good run of the month | 365 days | 400 days |
| `files/<month>/` | Every photo and file | 60 days | 75 days |

**Files work by month.** On the first night of a month every file is copied into a new folder; other nights add only what is new or changed. So there is always a recent full set, and a file deleted in the app also leaves the backups within about 75 days after its last copy.

**Deleted people.** A person who deletes their account stays in old database copies until those expire, up to 400 days. After any real restore, deletions made since that copy must be done again before the app reopens. Finance records may need keeping for longer; the accountant decides that, and it is a separate export, not this backup.

## What a copy does not contain
The owner keeps these in the password manager. Phase 0 makes the checklist, by name only.
- Supabase's Vault master key (saved once, and again if it ever changes)
- Server function secrets
- Google and Apple sign-in settings, and email settings
- Keys for Cloudflare, Google Cloud, Firebase, Resend, Sentry and WiPay
- Android and iPhone signing keys

The app code and server functions are in GitHub.

## Phases
### Phase 0: accounts and keys (owner, with Claude guiding one step at a time)
1. Create a second Cloudflare account with a **different email and password**, and two-step sign-in. Turn on R2; it asks for a card.
2. Make the bucket `roam-backups`, private, with the locks and delete times above.
3. Make the two backup keys on the owner's PC. Claude never sees the private halves.
4. Make three limited access keys: write to `roam-backups` only, and read-only for each live bucket.
5. Save the Vault master key and tick off the "does not contain" list.

**Done when:** the owner has opened a small locked test file with the main key and again with the spare.

### Phase 1: build it on fake data (Claude)
- `scripts/db-backup/` (the job and its tests), `Dockerfile.db-backup`, `cloudbuild.db-backup.yaml` and `scripts/deploy-db-backup.ps1`, following the `recon-worker` pattern but as a Cloud Run **job**.
- One migration for the read-only login `roam_backup`: it can read every table past the row rules and write nothing. The migration has no password. `save-secret.mjs password` makes one that nobody sees: Google gets the password, the database only its check value.
- Run against a test copy slot, with a local pretend bucket.

**Done when:** scenarios 1 to 12 pass, and `/code-review` is clean.

### Phase 2: live database backup
1. Migration file onto main in its own small PR, then run on live.
2. Put the keys in Google Secret Manager under a service account used by this job only (`setup-db-backup-google.ps1`, then `save-secret.mjs`). Four secrets, to stay inside the six Google keeps free.
3. Run it once by hand at a quiet time. Watch database memory and disk during the run.
4. Turn on the schedule and the Sentry alert.

**Done when:** three nights in a row are good, and one deliberate failure and one deliberate missed run both reached the owner's email.

### Phase 3: practice restore
On the owner's PC, in a sealed container with **no internet**, so restored jobs can't send, charge or message anyone.
1. The owner unlocks a real copy with the private key.
2. Restore it with every scheduled job switched off.
3. Compare with live: accounts, security rules, scheduled jobs and row counts of the main money tables. Differences must be explained by the time between them.
4. Check one driver-week's total, and that one user still can't read another company's data.
5. Write down how long it took, then delete the container and the unlocked file.

**Done when:** all checks pass and `docs/runbooks/restore.md` has the exact steps. Repeat every 3 months, and after any Postgres upgrade.

### Phase 4: files
1. Measure both live buckets, then confirm the monthly cost with the owner **before** the first full copy.
2. Turn on the nightly file step.
3. Restore 10 files, including one private receipt, and compare them with the originals.

**Done when:** the 10 files match and three nights are good.

## If it is ever needed for real
1. Stop the apps from writing.
2. If Supabase works and the problem is under 7 days old, use Supabase's own daily backup.
3. Otherwise: new Supabase project → restore our copy with jobs off → put back the Vault key and secrets → redeploy server functions → point the apps to it → redo account deletions → turn jobs on.
4. If photos are lost too, copy them back from `files/`.

Having our own server address (a later step in the main plan) makes step 3 far easier for installed phone apps.

## Cost
| Item | Monthly |
|---|---|
| Google Cloud job | Expected US$0: a 10-minute nightly run is well inside the free allowance |
| Database copies | Expected US$0 to US$1 |
| File copies | Unknown until Phase 4 measures them. First 10 GB free, then US$0.0185 per GB from 1 Jan 2027. Up to 3 monthly sets can exist at once |
| Sentry alert | US$0: the plan includes one job monitor and none is in use (checked 28 Dec) |

## Scenarios
| # | What | Must happen | Where |
|---|---|---|---|
| 1 | Normal night | Copy, note and "ok" | Test copy |
| 2 | Run twice in a day | Two separate copies, nothing overwritten | Test copy |
| 3 | Two runs at once | The second exits | Test copy |
| 4 | Wrong database password | "error", no password in the logs | Test copy |
| 5 | Connection drops halfway | Retries, never uploads half a copy | Test copy |
| 6 | A table is locked by a migration | Gives up after 60 seconds, retries | Test copy |
| 7 | Copy is far smaller than the last | Counts as a failure | Test copy |
| 8 | Upload fails | "error", next night unaffected | Test copy |
| 9 | The backup login tries to change data | Refused | Test copy |
| 10 | A new schema or table is added later | It is in the next copy without a code change | Test copy |
| 11 | Unlock with main key, spare key, wrong key | Works, works, refused | Test copy |
| 12 | Restore into an empty container | Accounts, rules, jobs and counts match | Test copy |
| 13 | The job's key tries to delete or overwrite a locked copy | Refused | Backup account |
| 14 | A run fails | Email arrives | Live |
| 15 | A run never starts | Email arrives | Live |
| 16 | Database load during a run | No slow sign-in or stuck jobs | Live |
| 17 | Real copy restored | Phase 3 checks pass | Sealed container |
| 18 | File added, changed, deleted | Added; both versions kept; gone after it expires | Test, then live |

## To prove during the build
- That the login also works on live. On the test copy it reads everything, including `auth` and `vault`.
- That the job can open Supabase's session connection from Google Cloud.
- How long the dump takes on live, and whether 2 GB of memory is enough. On the test copy a whole run took about 8 seconds.
- That a copy goes back into a **new Supabase project**, where we have fewer rights than in our own container. The tested restore uses a container. Prove this in Phase 3, before relying on the "for real" steps below.
- The longest a Cloud Run job may run, before the first full file copy.

## Undo
Turn off the schedule, delete the job, and remove the `roam_backup` login. The apps don't depend on any of it. Copies already made stay until they expire.

## Left out on purpose
- **Restore to the minute** (about US$100 a month): look again when losing a day would cost more than that.
- **Turning off or changing Supabase's own backups.**
- **The rest of the provider list** (emails, domain, sign-in, server address, alarm, maps): separate jobs after this one.
