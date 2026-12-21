# T-Tag pull: built server contract (for Fleet screens)

This is the built contract for plan sections 6–8. Screen layout/behaviour stays in `docs/plans/ttag-pull.md`.

## Customer routes (fleet-toll, user session)

Base: `${API_ENDPOINTS.toll}` (which already ends in `/fleet-toll`).

| Method | Path | Who | Body / result |
|---|---|---|---|
| POST | `/toll/ttag/pull/start` | owner, manager | `{ extensionVersion }` → `{ ok, runId, ticket, expiresAt, pageCap, pagesRead, tags: [{ tagId, tagNumber, vehicleId, days: ["YYYY-MM-DD"] }] }` |
| GET | `/toll/ttag/pull/status` | owner, manager, accountant, viewer | `{ ok, enabled, hasTags, tags: [{ id, tagNumber, tagName, providerBalance, providerBalanceDate, pulledUpTo }], fleetPulledUpTo, lastWeekReady, lastWeekStart, lastWeekEnd, weeklyOpenDay, weeklyOpenTime, nextAllowedAt, running, lastRun, rebatesNew, rebatesDuplicate, rebatesMinor, buttonState: { canPull, hidden, disabledReason, nextAllowedAt, running } }` |
| POST | `/toll/ttag/pull/:runId/stop` | owner, manager | no body → `{ ok, replay, summary }` |

`buttonState.disabledReason` is one of `paused`, `no_tags`, `running`, `limit`, `not_allowed` (or `null`).

Errors use `{ code, message, fieldErrors?, … }`. Important statuses:

- `409 TTAG_PULL_RUNNING` — `running` carries `{ runId, startedAt, startedBy }`.
- `429 TTAG_PULL_LIMIT` — `reason` is `gap | day | week | month | global_hour | global_running`; `nextAllowedAt` is ISO or null.
- `409 TTAG_PULL_PAUSED`, `409 TTAG_NO_TAGS`, `403 FORBIDDEN`.
- `426 TTAG_EXTENSION_TOO_OLD` — `minExtensionVersion`.

## Extension-only routes (fleet-toll, ticket header — no user session)

Header: `X-TTag-Pull-Ticket: <ticket from start>`.

| Method | Path | Body / result |
|---|---|---|
| GET | `/toll/ttag/pull/state` | `{ ok, runId, active, status, stopReason, pagesRead, pageCap, ticketExpiresAt }` |
| POST | `/toll/ttag/pull/page` | `{ pageKey }` → `{ ok, duplicate, pagesRead, pageCap, stop?, stopReason? }`; call immediately after each T-Tag page is read; pageKey is idempotent per run |
| POST | `/toll/ttag/pull/rows` | day: `{ kind: "day", tagNumber, day, rows: [{ plazaName, laneId, occurredAt, amountMinor }] }`; block: `{ kind: "block", tagNumber, balanceMinor, balanceAt, topups: [{ occurredAt, amountMinor, status, transactionId? }], rebates: [{ occurredAt, amountMinor, plazaName }] }` |
| POST | `/toll/ttag/pull/finish` | `{ status: "done" \| "stopped" \| "failed", reason, accountTags: [{ tagNumber, name? }] \| null }` → `{ ok, replay, summary }` |

`amountMinor` and `balanceMinor` are whole cents. `occurredAt`/`balanceAt` are ISO times with an offset. At most 200 rows per Save rows call. `Failure` top-ups are skipped; a positive passage amount is always a toll because the page kind is explicit. Block rebates are 1..100000 minor (never in the future) and never top-ups: `rebatesNew` / `rebatesDuplicate` are returned, and `rebatesMinor` is the new rebate value. `pages_read` is updated by the page-progress route, not by Save rows.

The extension page contract (START/PING/CANCEL and progress events) is in [the extension README](../../apps/ttag-extension/README.md).

## Fleet Admin routes (fleet-core, product admin session)

Base: `${API_ENDPOINTS.admin}` (`/fleet-core`).

| Method | Path | Who | Body / result |
|---|---|---|---|
| GET | `/fleet-admin/ttag-pull` | Fleet Admin read roles | settings object plus `canEdit` |
| PUT | `/fleet-admin/ttag-pull` | platform owner, fleet_admin, superadmin | full settings object → saved settings |
| GET | `/fleet-admin/ttag-pull/log?limit=25&beforeAt=…&beforeId=…` | Fleet Admin read roles | `{ items, nextCursor, total }`; `total` is how many of the last 100 runs exist; limit 1–100, both cursor fields together |

Settings fields: `enabled`, `weeklyOpenDay` (1=Monday … 7=Sunday), `weeklyOpenTime` (`HH:MM`), `minGapMinutes`, `maxPerDay`, `maxPerWeek`, `maxPerMonth`, `maxPagesPerPull`, `maxStartsPerHour`, `maxRunning`, `minExtensionVersion`. Save enforces per-day ≤ per-week ≤ per-month and writes a `toll_platform_ttag_pull_save` audit entry.

`summary` fields: `runId`, `status`, `stopReason`, `pagesRead`, `tollsNew`, `topupsNew`, `rebatesNew`, `rebatesDuplicate`, `rebatesMinor`, `duplicates`, `lateTolls`, `lateWeeks`, `quotaRefunded`, `tags: [{ tagId, tagNumber, tagLast4, tagName, providerBalance, providerBalanceDate, tollsNew, topupsNew, rebatesNew, rebatesDuplicate, rebatesMinor, duplicates, onAccount }]`, `unfinishedDays`, `accountOnly`, `inRoamMissing`, `problems`.

Week recon `GET /recon/runs/:line/:weekKey/tag-account` also returns `rebatesMinor` beside `topUpsMinor` / `tagUsageMinor`; the expected closing and opening-from-statement include it. The toll desk adds `rebatesMinor` beside `fleetMinor` (and `fleetAfterRebatesMinor` = fleet tolls − rebates). These are fleet amounts only; driver amounts and settlement rows are unchanged.
