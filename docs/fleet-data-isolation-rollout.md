# Fleet Data Isolation - Gradual Rollout Guide

## Phase 7: Deployment and Gradual Rollout

This document describes how to safely deploy and gradually enable the Fleet Data Isolation features.

Only the platform owner and platform support can change feature switches, after a two-step sign-in. A change can take up to 30 seconds to reach every server.

## Pre-Deployment Checklist

- [ ] All code changes from Phases 0-6 are deployed
- [ ] Database migration `20260614120000_organizations.sql` has been applied
- [ ] Feature flags are off or not saved yet (see Step 7.1)
- [ ] Monitoring dashboards are configured
- [ ] Rollback procedures are documented and tested

## Step 7.1: Deploy with All Feature Flags OFF

After deploying the code changes, verify that all feature flags are disabled:

```bash
# Call the feature flags API to check status
curl -X GET "https://your-api-url/make-server-37f42386/admin/feature-flags" \
  -H "Authorization: Bearer YOUR_ADMIN_JWT"
```

Expected response:
```json
{
  "flags": {
    "strict_auth": { "enabled": false },
    "strict_org_filter": { "enabled": false },
    "product_line_filter": { "enabled": false }
  }
}
```

If a flag is missing from the answer, nothing needs doing: a flag that was never saved counts as off (`strict_auth` counts as on). To save one as off, set it by name:
```bash
curl -X POST "https://your-api-url/make-server-37f42386/admin/feature-flags/strict_org_filter" \
  -H "Authorization: Bearer YOUR_ADMIN_JWT" \
  -H "Content-Type: application/json" \
  -d '{"enabled": false}'
```

Don't use `/admin/feature-flags/initialize`: that address never runs, because `/admin/feature-flags/:name` answers first.

## Step 7.2: Enable Logging and Monitor

Monitor the logs for 24-48 hours to establish baseline:

### Key Log Patterns to Watch

1. **Filter statistics** (look for `[filterByOrg]` logs):
   - Input vs output record counts
   - Number of records removed by reason
   - Endpoints being called

2. **Auth passthrough** (look for `[RBAC] Auth passthrough`):
   - Frequency of anon key usage
   - Which endpoints are being accessed with anon key

3. **Organization context** (look for `orgId=null`):
   - Requests without organization context
   - Which users/endpoints have missing org data

### Baseline Metrics to Capture

- Total requests per endpoint per hour
- Filter removal rates per endpoint
- Auth passthrough frequency
- Error rates

## Step 7.3: Run Organization Backfill

Before enabling strict filtering, ensure all fleet owners have organizations:

```bash
# Dry run first
curl -X POST "https://your-api-url/make-server-37f42386/admin/organizations/backfill" \
  -H "Authorization: Bearer YOUR_ADMIN_JWT" \
  -H "Content-Type: application/json" \
  -d '{"dryRun": true}'

# Review results, then run for real
curl -X POST "https://your-api-url/make-server-37f42386/admin/organizations/backfill" \
  -H "Authorization: Bearer YOUR_ADMIN_JWT" \
  -H "Content-Type: application/json" \
  -d '{"dryRun": false}'
```

## Step 7.4: Enable strict_org_filter for Single Test Fleet

Choose a test fleet owner who has agreed to test the changes.

```bash
# Off for everyone, on for the organizations listed
curl -X POST "https://your-api-url/make-server-37f42386/admin/feature-flags/strict_org_filter" \
  -H "Authorization: Bearer YOUR_ADMIN_JWT" \
  -H "Content-Type: application/json" \
  -d '{"enabled": false, "enabledForOrgs": ["TEST_ORG_UUID"]}'
```

The list replaces the saved one, so send every organization that should stay on. To undo, send `"enabledForOrgs": []`.

### Test Checklist for Test Fleet

- [ ] Fleet owner can see their drivers
- [ ] Fleet owner cannot see other fleet's drivers
- [ ] Trips load correctly and are scoped
- [ ] Ledger data is correctly filtered
- [ ] No errors in driver detail view
- [ ] No errors in trip detail view
- [ ] Search functionality works
- [ ] Exports work correctly

## Step 7.5: Enable strict_org_filter Globally

Once testing is successful:

```bash
curl -X POST "https://your-api-url/make-server-37f42386/admin/feature-flags/strict_org_filter" \
  -H "Authorization: Bearer YOUR_ADMIN_JWT" \
  -H "Content-Type: application/json" \
  -d '{"enabled": true}'
```

### Monitor for 24 hours

Watch for:
- Increased error rates
- Support tickets about missing data
- Empty driver lists for legitimate fleet owners

### Rollback if needed

```bash
curl -X POST "https://your-api-url/make-server-37f42386/admin/feature-flags/strict_org_filter" \
  -H "Authorization: Bearer YOUR_ADMIN_JWT" \
  -H "Content-Type: application/json" \
  -d '{"enabled": false}'
```

## Step 7.6: Enable strict_auth Globally

**Wave 1C (edge audit remediation):** `strict_auth` now defaults **ON** when the flag is missing or the flag store errors. Money/admin controllers also pass `requireAuth({ strict: true })` so they reject anon keys regardless of the global flag.

If a legacy KV row still has `enabled: false`, flip it on:

```bash
curl -X POST "https://your-api-url/make-server-37f42386/admin/feature-flags/strict_auth" \
  -H "Authorization: Bearer YOUR_ADMIN_JWT" \
  -H "Content-Type: application/json" \
  -d '{"enabled": true}'
```

Also set `AUDIT_HMAC_SECRET` on the Fleet edge function (required for tamper-evident audit hashes).

### Expected Behavior

- Requests with anon key will get 401 errors
- All logged-in users should be unaffected
- Monitor for increased 401 error rates

### If Fleet breaks

Turning `strict_auth` off changes nothing: the server always asks for a real sign-in and no longer reads this flag. Put the previous version of the server code back instead.

## Step 7.7: Enable product_line_filter

Once auth and org filtering are stable:

```bash
curl -X POST "https://your-api-url/make-server-37f42386/admin/feature-flags/product_line_filter" \
  -H "Authorization: Bearer YOUR_ADMIN_JWT" \
  -H "Content-Type: application/json" \
  -d '{"enabled": true}'
```

### Verification

- Roam Fleet users see only fleet data
- Roam Enterprise users see only enterprise data
- No cross-product data visibility

## Emergency Rollback

There is no address that turns everything off at once. Turn off only the switch that is causing trouble, by name:

```bash
# strict_org_filter or product_line_filter
curl -X POST "https://your-api-url/make-server-37f42386/admin/feature-flags/strict_org_filter" \
  -H "Authorization: Bearer YOUR_ADMIN_JWT" \
  -H "Content-Type: application/json" \
  -d '{"enabled": false, "enabledForOrgs": []}'
```

Then check it with `GET /admin/feature-flags`.

- Leave `strict_org_isolation` on: it keeps companies' data apart. While it is on, `strict_org_filter` only affects trip search, trip export and trip totals.
- If that doesn't fix it, put the previous version of the server code back.

## Success Criteria

The rollout is successful when:

1. ✅ Keron's fleet portal shows ONLY Keron (no other drivers)
2. ✅ Independent drivers (Patrick, SHAMAR) appear ONLY in Platform Admin
3. ✅ "Unknown Driver" synthetic entries no longer appear
4. ✅ Roam Enterprise customers see zero Roam Fleet data
5. ✅ New fleet signups are isolated from day one
6. ✅ Zero production incidents during rollout
7. ✅ All feature flags can be removed (strict mode is default)

## Timeline Recommendation

| Phase | Duration | Action |
|-------|----------|--------|
| Day 1 | Deploy | Deploy code, check flags are off |
| Days 2-3 | Monitor | Establish baseline metrics |
| Day 4 | Backfill | Run organization backfill |
| Day 5 | Test | Enable for single test fleet |
| Day 6 | Verify | Get feedback from test fleet |
| Day 7 | Global org | Enable strict_org_filter globally |
| Days 8-9 | Monitor | Watch for issues |
| Day 10 | Strict auth | Enable strict_auth globally |
| Days 11-12 | Monitor | Watch for issues |
| Day 13 | Product line | Enable product_line_filter |
| Days 14-15 | Final verify | Complete verification |
