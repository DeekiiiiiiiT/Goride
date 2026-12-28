# Restore the database from our own backup

For when Supabase's own daily backup can't help (Supabase is down, the account is lost, or the problem is older than 7 days). Background: `docs/plans/nightly-backup.md`. This repo is public: write no keys, passwords or real data here.

## Practice restore (every 3 months, and after a Postgres upgrade)
Needs Docker Desktop, a signed-in `gcloud`, and the image `roam-db-backup:test` (`docker build -f Dockerfile.db-backup -t roam-db-backup:test .`).

1. `gcloud run jobs execute db-backup --region us-east1 --project <id> --wait` makes a fresh copy, so live has little time to move on. Do it at a quiet time.
2. `node scripts/db-backup/practice-restore.mjs fetch --project=<id>` gets that copy, still locked, and counts live.
3. The owner runs `node scripts/db-backup/practice-restore.mjs open` in their own terminal and pastes the MAIN key (SPARE every other time). The copy is restored into a sealed database: no internet, scheduled jobs off.
4. `node scripts/db-backup/practice-restore.mjs compare` lists what differs. Only changes made since the copy are allowed.
5. On the copy, sign in as each account and count the trips it can see: only the company's owner and platform staff may see any.
6. `node scripts/db-backup/practice-restore.mjs clean` deletes the database and every file. Always finish with this.

## Results
| Date | Key | Restore time | Errors | Result |
|---|---|---|---|---|
| 28 Dec 2026 | MAIN | Under 2 minutes | 0 | 908 tables, same rows. 102 money and account tables, same contents. 46 accounts, 717 rules, 87 jobs match. One driver's week matches. 45 of 46 accounts see no trips; the other is platform staff |

## For real
Follow "If it is ever needed for real" in the plan. **Not proven yet:** putting a copy into a brand-new Supabase project, where we have fewer rights than in our own container. The copy also has no photos, no Vault master key, and no function secrets.
