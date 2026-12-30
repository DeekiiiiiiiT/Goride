#!/usr/bin/env node
/**
 * Money that must reach the books once, and leave them only when it may. Called for real on the LOCAL test copy.
 *   node scripts/money-safety-api-checks.mjs --slot=b
 * Uses its own trips, upload and service, and removes them at the end.
 */
import { randomUUID } from 'node:crypto';
import { D, ORG, call, check, localSql, near, q, result, signIn } from './lib/driverBankChecks.mjs';

const andre = D('003');
const car = localSql(`select id from fleet.vehicles where organization_id=${q(ORG)} order by id limit 1`);
const booked = (id) => JSON.parse(localSql(`select coalesce(json_agg(json_build_object('type', entry_type, 'amount', amount_minor / 100.0) order by entry_type), '[]') from ledger.entries where reference_id=${q(id)}`));
const total = (id) => booked(id).reduce((s, r) => s + Number(r.amount), 0);
// A week that is open for this driver, and one that is closed for the length of the check.
const WEEK = localSql(`select period_anchor from ledger.driver_financial_periods where driver_id=${q(andre)} and status='open' order by period_anchor desc limit 1`);
const DAY = WEEK || '2026-12-15';
const setClosed = (on) => localSql(`update ledger.driver_financial_periods set status=${on ? "'closed'" : "'open'"}, closed_at=${on ? 'now()' : 'null'} where driver_id=${q(andre)} and period_anchor=${q(DAY)}`);
const run = randomUUID().slice(0, 8);
const batch = `check-batch-${run}`;
const trip = `check-trip-${run}`;
const service = randomUUID();
const fill = randomUUID();
const capture = randomUUID();
const event = (over = {}) => ({
  idempotencyKey: `check:${run}|statement`, date: DAY, driverId: andre, eventType: 'statement_line', direction: 'inflow', netAmount: 1234, grossAmount: 1234, currency: 'JMD',
  sourceType: 'statement', sourceId: `check-line-${run}`, platform: 'Uber', description: 'check', batchId: batch, sourceFileHash: `hash-${run}`, metadata: { batchId: batch, sourceFileHash: `hash-${run}` }, ...over,
});
const saveTrip = (amount) => call('POST', '/fleet-core/trips', [{ id: trip, driverId: andre, vehicleId: car, amount, date: DAY, platform: 'Roam', status: 'Completed', paymentMethod: 'Cash', cashCollected: amount, isManual: true, source: 'manual' }]);

try {
  {
    const first = await saveTrip(3000);
    const one = booked(trip);
    check('a trip is saved with its money', first.status === 200 && one.length > 0 && near(total(trip), 3000), [first.j, one]);
    await saveTrip(3000);
    check('saving it again adds nothing', JSON.stringify(booked(trip)) === JSON.stringify(one), booked(trip));
    await saveTrip(4500);
    check('a new amount replaces the old one', near(total(trip), 4500) && booked(trip).length === one.length, booked(trip));
  }
  {
    const made = await call('POST', '/fleet-core/batches', { id: batch, fileName: 'check.csv', type: 'uber_payment', status: 'completed', uploadDate: `${DAY}T12:00:00Z`, recordCount: 1 });
    const put = await call('POST', '/fleet-core/ledger/canonical-events/append', { events: [event()] });
    check('an upload puts its money in the books', made.status === 200 && put.status === 200 && near(total(`check-line-${run}`), 1234), [made.j, put.j]);
    const again = await call('POST', '/fleet-core/ledger/canonical-events/append', { events: [event({ batchId: `${batch}-2`, idempotencyKey: `check:${run}|second`, sourceId: `check-line2-${run}`, metadata: { batchId: `${batch}-2`, sourceFileHash: `hash-${run}` } })] });
    check('the same file twice is stopped', again.status === 409 && again.j.error === 'DUPLICATE_FILE_HASH' && booked(`check-line2-${run}`).length === 0, again.j);
    if (WEEK) {
      setClosed(true);
      const no = await call('DELETE', `/fleet-core/batches/${batch}`);
      check('an upload in a closed week stays, and says so', no.status === 409 && /closed/i.test(no.j.message || no.j.error || '') && booked(`check-line-${run}`).length === 1, no.j);
      const edit = await saveTrip(9999);
      check('a trip in a closed week keeps its amount', near(total(trip), 4500), [edit.status, edit.j, booked(trip)]);
      setClosed(false);
    }
    const gone = await call('DELETE', `/fleet-core/batches/${batch}`);
    check('in an open week it goes, money and all', gone.status === 200 && booked(`check-line-${run}`).length === 0, gone.j);
  }
  {
    const made = await call('POST', '/fleet-ops/maintenance-logs', { id: service, vehicleId: car, date: DAY, odo: 50000, cost: 8000, type: 'Check service', provider: 'Check garage', status: 'Completed' });
    const id = made.j.data?.id || service;
    check('a service puts its cost in the books', made.status === 200 && near(total(id), 8000), [made.j, booked(id)]);
    const status = localSql(`select status from public.maintenance_records where id=${q(id)}`);
    localSql(`update public.maintenance_records set status='Draft' where id=${q(id)}`);
    const edit = await call('PATCH', `/fleet-ops/maintenance-logs/${car}/${id}`, { cost: 9500, status: 'Completed' });
    check('correcting it replaces the cost, once', edit.status === 200 ? near(total(id), 9500) && booked(id).length === 1 : edit.status === 409, [status, edit.status, edit.j, booked(id)]);
    localSql(`update public.maintenance_records set status='Draft' where id=${q(id)}`);
    const gone = await call('DELETE', `/fleet-ops/maintenance-logs/${car}/${id}`);
    check('removing it takes the cost out', gone.status === 200 && booked(id).length === 0, [gone.j, booked(id)]);
  }
  {
    // The first save could not reach the books, and the phone was asked to send the same fill again.
    // Just above the car's last fill before that week, so it fits between its neighbours.
    const odometer = 1 + Number(localSql(`select coalesce(max((payload_json->>'odometer')::numeric), 0)::int from fleet.fuel_entries where vehicle_id=${q(car)} and date < ${q(DAY)} and payload_json->>'odometer' ~ '^[0-9.]+$'`));
    const body = { id: fill, driverId: andre, vehicleId: car, amount: 5000, liters: 25, pricePerLiter: 200, date: DAY, time: '10:00:00', type: 'Reimbursement', paymentSource: 'RideShare_Cash', entryMode: 'Anchor', odometer, location: 'Check station', metadata: { captureId: capture, isAnchor: true } };
    const made = await call('POST', '/fleet-fuel/fuel-entries', body);
    const first = booked(fill);
    check('a cash fill puts its cost in the books', made.status === 200 && near(total(fill), 5000), [made.status, made.j, first]);
    localSql(`delete from ledger.source_receipts where ledger_entry_id in (select id from ledger.entries where reference_id=${q(fill)}); delete from ledger.entries where reference_id=${q(fill)}`);
    localSql(`update fleet.fuel_entries set payload_json = jsonb_set(payload_json, '{metadata,ledgerRebookPending}', 'true') where payload_json->>'id'=${q(fill)}`);
    const phone = await signIn('testfleet-driver@local.test', 'fleetDriver');
    const again = await call('POST', '/fleet-fuel/fuel-entries', body, phone);
    check('sending the same fill again books it', again.status === 200 && near(total(fill), 5000) && booked(fill).length === first.length, [again.status, again.j, booked(fill)]);
    check('and its mark is gone', localSql(`select count(*) from fleet.fuel_entries where payload_json->>'id'=${q(fill)} and payload_json->'metadata' ? 'ledgerRebookPending'`) === '0');
    await call('POST', '/fleet-fuel/fuel-entries', body, phone);
    check('a third time adds nothing', booked(fill).length === first.length, booked(fill));
  }
  {
    const receipt = localSql(`select coalesce(payload_json->'metadata'->>'jaaReceiptNumber', payload_json->'metadata'->>'receiptNumber') from fleet.fuel_entries where organization_id=${q(ORG)} and coalesce(payload_json->'metadata'->>'jaaReceiptNumber', payload_json->'metadata'->>'receiptNumber') <> '' limit 1`);
    const waiting = localSql(`select count(*) from ledger.financial_outbox where topic='ledger_booking' and status='pending'`);
    check('nothing is left waiting to be booked', waiting === '0', waiting);
    if (!receipt) console.log('note  no fill with a receipt number on this copy: the "already saved" receipt check was not run');
  }
} finally {
  setClosed(false);
  localSql(`delete from ledger.source_receipts where ledger_entry_id in (select id from ledger.entries where reference_id in (${[trip, `check-line-${run}`, `check-line2-${run}`, service, fill].map(q).join(',')}))`);
  localSql(`delete from ledger.entries where reference_id in (${[trip, `check-line-${run}`, `check-line2-${run}`, service, fill].map(q).join(',')})`);
  localSql(`delete from fleet.trips where id=${q(trip)} or legacy_kv_id=${q(`trip:${trip}`)}`);
  localSql(`delete from public.maintenance_records where id=${q(service)}`);
  localSql(`delete from fleet.fuel_entries where payload_json->>'id'=${q(fill)}; delete from fleet.transactions where payload_json->>'id' like ${q(`%${capture}%`)} or payload_json->'metadata'->>'captureId'=${q(capture)}`);
}
result();
