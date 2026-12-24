const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');

const { requireTestDatabaseUrl } = require('./db-test-config.cjs');
const { MigrationService } = require('../dist/database/migration.service.js');
const {
  EconomicCalendarRepository,
} = require('../dist/modules/economic-calendar/economic-calendar.repository.js');

const DATABASE_URL = requireTestDatabaseUrl();
const SCHEMA = `economic_calendar_test_${randomUUID().replace(/-/g, '_')}`;

let admin;
let pool;
let repo;

before(async () => {
  admin = new Pool({ connectionString: DATABASE_URL });
  await admin.query(`CREATE SCHEMA "${SCHEMA}"`);
  pool = new Pool({
    connectionString: DATABASE_URL,
    options: `-c search_path=${SCHEMA}`,
  });
  await new MigrationService(pool).run();
  repo = new EconomicCalendarRepository(pool);
});

after(async () => {
  await pool?.end().catch(() => undefined);
  await admin?.query(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`).catch(() => undefined);
  await admin?.end().catch(() => undefined);
});

function baseEvent(overrides = {}) {
  return {
    externalId: `ext-${randomUUID()}`,
    provider: 'finance_calendar',
    eventName: 'CPI YoY',
    countryCode: 'US',
    currency: 'USD',
    category: 'inflation',
    impact: 'HIGH',
    eventDatetimeUtc: '2026-06-10T12:30:00.000Z',
    eventTimezone: 'America/New_York',
    eventLocalDatetime: '2026-06-10 08:30:00',
    actualValue: '3.400000',
    forecastValue: '3.200000',
    previousValue: '3.100000',
    revisedPreviousValue: null,
    actualValueText: '3.4%',
    forecastValueText: '3.2%',
    previousValueText: '3.1%',
    revisedPreviousValueText: null,
    unit: '%',
    status: 'RELEASED',
    sourceUrl: 'https://example.test/cpi',
    rawData: { source: 'test', n: 1 },
    sourcePublishedAt: '2026-06-10T12:30:10.000Z',
    providerUpdatedAt: '2026-06-10T12:31:00.000Z',
    lastSyncedAt: '2026-06-10T12:32:00.000Z',
    ...overrides,
  };
}

test('migration 007 creates expected tables and key columns', async () => {
  const tables = await pool.query(
    `SELECT table_name
     FROM information_schema.tables
     WHERE table_schema = $1
       AND table_name IN ('economic_events','economic_calendar_sync_runs','economic_event_revisions')
     ORDER BY table_name`,
    [SCHEMA],
  );
  assert.deepEqual(
    tables.rows.map((r) => r.table_name),
    ['economic_calendar_sync_runs', 'economic_event_revisions', 'economic_events'],
  );

  const cols = await pool.query(
    `SELECT table_name, column_name, data_type, is_nullable
     FROM information_schema.columns
     WHERE table_schema = $1 AND table_name IN ('economic_events','economic_calendar_sync_runs','economic_event_revisions')`,
    [SCHEMA],
  );
  const has = (table, column) => cols.rows.some((r) => r.table_name === table && r.column_name === column);
  for (const c of ['external_id', 'provider', 'event_name', 'country_code', 'currency', 'impact', 'status', 'event_datetime_utc', 'event_local_datetime', 'actual_value', 'forecast_value', 'previous_value', 'revised_previous_value', 'actual_value_text', 'forecast_value_text', 'previous_value_text', 'unit', 'source_url', 'raw_data', 'last_seen_at', 'last_synced_at']) {
    assert.equal(has('economic_events', c), true, `missing economic_events.${c}`);
  }
  for (const c of ['provider', 'trigger_type', 'status', 'started_at', 'completed_at', 'fetched_count', 'inserted_count', 'updated_count', 'unchanged_count', 'failed_count', 'error_message', 'metadata']) {
    assert.equal(has('economic_calendar_sync_runs', c), true, `missing economic_calendar_sync_runs.${c}`);
  }
  for (const c of ['event_id', 'provider', 'external_id', 'revision_type', 'changed_fields', 'previous_snapshot', 'new_snapshot', 'source_updated_at', 'detected_at', 'sync_run_id', 'raw_data']) {
    assert.equal(has('economic_event_revisions', c), true, `missing economic_event_revisions.${c}`);
  }

  const actual = cols.rows.find((r) => r.table_name === 'economic_events' && r.column_name === 'actual_value');
  assert.equal(actual.data_type, 'numeric');
  assert.equal(actual.is_nullable, 'YES');
});

test('insert/read preserves required fields, NULLs and numeric/text values', async () => {
  const created = await repo.insertEvent(baseEvent());
  assert.match(created.id, /^[0-9a-f-]{36}$/i);
  assert.equal(created.eventName, 'CPI YoY');
  assert.equal(created.countryCode, 'US');
  assert.equal(created.currency, 'USD');
  assert.equal(created.impact, 'HIGH');
  assert.equal(created.status, 'RELEASED');
  assert.equal(created.actualValue, '3.400000');
  assert.equal(created.forecastValue, '3.200000');
  assert.equal(created.previousValue, '3.100000');
  assert.equal(created.revisedPreviousValue, null);
  assert.equal(created.actualValueText, '3.4%');
  assert.equal(created.unit, '%');
  assert.equal(created.eventDatetimeUtc, '2026-06-10T12:30:00.000Z');
  assert.equal(created.sourcePublishedAt, '2026-06-10T12:30:10.000Z');
  assert.deepEqual(created.rawData, { source: 'test', n: 1 });

  const nullable = await repo.insertEvent({
    eventName: 'Unknown Event',
    impact: 'UNKNOWN',
    status: 'SCHEDULED',
    eventDatetimeUtc: null,
    rawData: {},
  });
  assert.equal(nullable.externalId, null);
  assert.equal(nullable.provider, null);
  assert.equal(nullable.countryCode, null);
  assert.equal(nullable.currency, null);
  assert.equal(nullable.eventDatetimeUtc, null);
  assert.equal(nullable.actualValue, null);
  assert.equal(nullable.forecastValue, null);
  assert.equal(nullable.previousValue, null);
  assert.equal(nullable.actualValueText, null);
  assert.ok(nullable.firstSeenAt);
  assert.ok(nullable.lastSeenAt);
});

test('CHECK constraints reject invalid impact/status/country/currency', async () => {
  await assert.rejects(() => repo.insertEvent(baseEvent({ impact: 'URGENT' })), /economic_events_impact_check/);
  await assert.rejects(() => repo.insertEvent(baseEvent({ status: 'MAYBE' })), /economic_events_status_check/);
  await assert.rejects(() => repo.insertEvent(baseEvent({ countryCode: 'USA' })), /value too long|economic_events_country_code_check|economic_events_country_code_iso2/);
  await assert.rejects(() => repo.insertEvent(baseEvent({ currency: 'US' })), /economic_events_currency_check|economic_events_currency_iso3/);
});

test('unique (provider,external_id) applies only when both present and allows multiple NULLs', async () => {
  const ext = `dup-${randomUUID()}`;
  await repo.insertEvent(baseEvent({ externalId: ext, provider: 'finance_calendar' }));
  await assert.rejects(
    () => repo.insertEvent(baseEvent({ externalId: ext, provider: 'finance_calendar', eventName: 'CPI duplicate' })),
    /ux_economic_events_provider_external_id/,
  );
  const nullIdA = await repo.insertEvent(baseEvent({ externalId: null, provider: 'finance_calendar' }));
  const nullIdB = await repo.insertEvent(baseEvent({ externalId: null, provider: 'finance_calendar' }));
  const nullProvider = await repo.insertEvent(baseEvent({ externalId: `x-${randomUUID()}`, provider: null }));
  assert.notEqual(nullIdA.id, nullIdB.id);
  assert.notEqual(nullProvider.id, nullIdA.id);
});

test('findByProviderExternalId and revisions read/cascade', async () => {
  const created = await repo.insertEvent(baseEvent({ externalId: `rev-${randomUUID()}` }));
  const found = await repo.findByProviderExternalId(created.provider, created.externalId);
  assert.equal(found?.id, created.id);

  const rev = await repo.insertRevision({
    eventId: created.id,
    provider: created.provider,
    externalId: created.externalId,
    revisionType: 'ACTUAL_RELEASED',
    changedFields: ['actualValue', 'status'],
    previousSnapshot: { actualValue: null, status: 'SCHEDULED' },
    newSnapshot: { actualValue: '3.400000', status: 'RELEASED' },
    sourceUpdatedAt: '2026-06-10T12:31:00.000Z',
    detectedAt: '2026-06-10T12:32:00.000Z',
    syncRunId: null,
    rawData: { reason: 'test' },
  });
  assert.equal(rev.eventId, created.id);
  assert.deepEqual(rev.changedFields, ['actualValue', 'status']);

  const revs = await repo.findRevisionsByEventId(created.id);
  assert.equal(revs.length, 1);
  assert.equal(revs[0].id, rev.id);

  await pool.query('DELETE FROM economic_events WHERE id = $1', [created.id]);
  const afterDelete = await repo.findRevisionsByEventId(created.id);
  assert.equal(afterDelete.length, 0);
});

test('sync run insert/update and FK SET NULL on revision', async () => {
  const run = await repo.createSyncRun({
    provider: 'finance_calendar',
    triggerType: 'MANUAL',
    status: 'RUNNING',
    startedAt: '2026-06-10T12:00:00.000Z',
    metadata: { window: 'test' },
  });
  assert.equal(run.status, 'RUNNING');
  assert.equal(run.fetchedCount, 0);

  const updated = await repo.updateSyncRun(run.id, {
    status: 'SUCCESS',
    completedAt: '2026-06-10T13:00:00.000Z',
    durationMs: 1234,
    fetchedCount: 10,
    insertedCount: 2,
    updatedCount: 3,
    unchangedCount: 4,
    failedCount: 1,
    errorMessage: null,
    metadata: { window: 'test', done: true },
  });
  assert.equal(updated.status, 'SUCCESS');
  assert.equal(updated.durationMs, 1234);
  assert.equal(updated.fetchedCount, 10);
  assert.equal(updated.failedCount, 1);
  assert.deepEqual(updated.metadata, { window: 'test', done: true });

  const event = await repo.insertEvent(baseEvent({ externalId: `sync-${randomUUID()}` }));
  const rev = await repo.insertRevision({
    eventId: event.id,
    revisionType: 'CREATE',
    changedFields: [],
    previousSnapshot: {},
    newSnapshot: { id: event.id },
    syncRunId: run.id,
  });
  assert.equal(rev.syncRunId, run.id);
  await pool.query('DELETE FROM economic_calendar_sync_runs WHERE id = $1', [run.id]);
  const revAfter = (await repo.findRevisionsByEventId(event.id))[0];
  assert.equal(revAfter.syncRunId, null);
});

test('list supports filters/pagination/sort', async () => {
  const provider = `provider-${randomUUID().slice(0, 8)}`;
  await repo.insertEvent(baseEvent({ provider, externalId: `l1-${randomUUID()}`, eventName: 'A', countryCode: 'US', currency: 'USD', impact: 'HIGH', status: 'RELEASED', eventDatetimeUtc: '2026-06-10T10:00:00.000Z' }));
  await repo.insertEvent(baseEvent({ provider, externalId: `l2-${randomUUID()}`, eventName: 'B', countryCode: 'US', currency: 'USD', impact: 'LOW', status: 'SCHEDULED', eventDatetimeUtc: '2026-06-11T10:00:00.000Z' }));
  await repo.insertEvent(baseEvent({ provider, externalId: `l3-${randomUUID()}`, eventName: 'C', countryCode: 'DE', currency: 'EUR', impact: 'HIGH', status: 'RELEASED', eventDatetimeUtc: '2026-06-12T10:00:00.000Z' }));

  const usHigh = await repo.list({ provider, countryCode: 'US', impact: 'HIGH', page: 1, pageSize: 10, sort: 'event_datetime_asc' });
  assert.equal(usHigh.total, 1);
  assert.equal(usHigh.rows[0].eventName, 'A');

  const paged = await repo.list({ provider, sort: 'event_datetime_desc', page: 1, pageSize: 2 });
  assert.equal(paged.rows.length, 2);
  assert.equal(paged.total, 3);
  assert.equal(new Date(paged.rows[0].eventDatetimeUtc).getTime() >= new Date(paged.rows[1].eventDatetimeUtc).getTime(), true);
});

test('atomic createEventWithRevision commits and rolls back on failure', async () => {
  const ok = await repo.createEventWithRevision(
    baseEvent({ externalId: `atom-ok-${randomUUID()}`, eventName: 'Atomic OK' }),
    { revisionType: 'CREATE', changedFields: [], previousSnapshot: {}, newSnapshot: { ok: true } },
  );
  assert.ok(ok.event.id);
  assert.equal(ok.revision.eventId, ok.event.id);

  const externalId = `atom-fail-${randomUUID()}`;
  await assert.rejects(
    repo.createEventWithRevision(
      baseEvent({ externalId, eventName: 'Atomic Fail' }),
      { revisionType: 'NOT_A_TYPE', changedFields: [], previousSnapshot: {}, newSnapshot: {} },
    ),
  );
  const found = await repo.findByProviderExternalId('finance_calendar', externalId);
  assert.equal(found, null);
});
