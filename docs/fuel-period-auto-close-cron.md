# Fuel period auto-close cron

Daily job locks eligible Consumption Reconciliation weeks. Uses the same server finalize job as the UI (inherits NEW-7 partial-fail honesty). Preferences are **per organization** (`preferences:org:{orgId}` with fallback to `preferences:general`).

## Endpoint

`POST /fleet-fuel/fuel/periods/auto-close?orgId=all`

(Live workflow posts this path — not the retired shim.)

Headers:
- `X-Fleet-Cron-Secret: <FLEET_CRON_SECRET>` (or `CRON_SECRET`)

Related:
- `POST /fleet-fuel/fuel/periods/:id/build-snapshots` — full week engine (scenario shares + settledEntries); set `FUEL_BUILD_SNAPSHOTS_ENGINE=entries` for legacy entry-only assembler.

## Schedule

GitHub Actions: [`.github/workflows/fuel-period-auto-close-cron.yml`](../.github/workflows/fuel-period-auto-close-cron.yml) — daily 14:00 UTC (~09:00 Jamaica). Also `workflow_dispatch` for dry runs.

> Second approval (the J$50,000 rule) was removed on 26 Dec 2026: a costly week closes like any other. The separate approval for paying drivers is unchanged.

## Eligibility matrix

| Gate | Skip result |
|---|---|
| Unexplained ≤ epsilon **or** `leakage_reviewed_at` set | `skip_leakage` |
| Sum of `counts.*.actionable` is 0 | `skip_actionables` |
| No existing autoclose job for this period version | `skip_existing_*` |
| Snapshot build fails / no settleable entries | `skip_build_failed` / `skip_missing_snapshots` |

Zero-spend weeks may lock with an empty snapshot set. Money weeks call `buildFuelPeriodSnapshots` (full engine) when KV snaps are absent.

## Response shape

Includes `enqueued`, `skipped`, `skipByReason`, and per-period `details`.

## Notifications

Per-period `auto_close` audit + `alert:fuel-autoclose:…`, plus daily digest `alert:fuel-autoclose-digest:YYYY-MM-DD`.

## E2E

- Fleet wizard: `e2e/fuel-recon-wizard.spec.ts` — `E2E_FLEET_EMAIL` / `E2E_FLEET_PASSWORD` (+ optional `E2E_FUEL_WEEK`, `E2E_FUEL_ALLOW_FINALIZE=1`)
- Customer / partner critical paths: `rush-*-ui-critical.spec.ts`

## Certification & go-live

- Staging F1–F8: [fuel-period-auto-close-certification.md](./fuel-period-auto-close-certification.md)
- Production Wave G: [fuel-period-wave-g-monitoring.md](./fuel-period-wave-g-monitoring.md)
- Share math: Deno `_shared/fuelCore.ts` → `@roam/fuel-core` `assembleWeekSnapshotsFromRawEntries`
