import { Inject, Injectable } from '@nestjs/common';
import { Pool, type PoolClient } from 'pg';
import { PG_POOL } from '../../database/migration.service';
import type {
  CreateEconomicCalendarSyncRunInput,
  CreateEconomicEventInput,
  CreateEconomicEventRevisionInput,
  EconomicCalendarSyncRun,
  EconomicCalendarSyncStatus,
  EconomicEvent,
  EconomicEventImpact,
  EconomicEventRevision,
  EconomicEventRevisionType,
  EconomicEventStatus,
  ListEconomicEventsFilters,
  UpdateEconomicCalendarSyncRunInput,
} from './types/economic-calendar.types';

export type Queryable = Pick<Pool, 'query'>;

const EVENT_COLUMNS = `
  id,
  external_id AS "externalId",
  provider,
  event_name AS "eventName",
  country_code AS "countryCode",
  currency,
  category,
  impact,
  event_datetime_utc AS "eventDatetimeUtc",
  event_timezone AS "eventTimezone",
  event_local_datetime AS "eventLocalDatetime",
  actual_value::text AS "actualValue",
  forecast_value::text AS "forecastValue",
  previous_value::text AS "previousValue",
  revised_previous_value::text AS "revisedPreviousValue",
  actual_value_text AS "actualValueText",
  forecast_value_text AS "forecastValueText",
  previous_value_text AS "previousValueText",
  revised_previous_value_text AS "revisedPreviousValueText",
  unit,
  status,
  source_url AS "sourceUrl",
  raw_data AS "rawData",
  source_published_at AS "sourcePublishedAt",
  provider_updated_at AS "providerUpdatedAt",
  first_seen_at AS "firstSeenAt",
  last_seen_at AS "lastSeenAt",
  last_synced_at AS "lastSyncedAt",
  created_at AS "createdAt",
  updated_at AS "updatedAt"
`;

const REVISION_COLUMNS = `
  id,
  event_id AS "eventId",
  provider,
  external_id AS "externalId",
  revision_type AS "revisionType",
  changed_fields AS "changedFields",
  previous_snapshot AS "previousSnapshot",
  new_snapshot AS "newSnapshot",
  source_updated_at AS "sourceUpdatedAt",
  detected_at AS "detectedAt",
  sync_run_id AS "syncRunId",
  raw_data AS "rawData"
`;

const SYNC_RUN_COLUMNS = `
  id,
  provider,
  trigger_type AS "triggerType",
  status,
  started_at AS "startedAt",
  completed_at AS "completedAt",
  duration_ms AS "durationMs",
  fetched_count AS "fetchedCount",
  inserted_count AS "insertedCount",
  updated_count AS "updatedCount",
  unchanged_count AS "unchangedCount",
  failed_count AS "failedCount",
  error_message AS "errorMessage",
  metadata,
  created_at AS "createdAt"
`;

function iso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return new Date(String(value)).toISOString();
}

function isoOrNull(value: unknown): string | null {
  return value == null ? null : iso(value);
}

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

function toTimestamp(value: string | Date | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

function toLocalTimestamp(value: string | Date | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function toNullableText(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  return String(value);
}

function toCount(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function clampInt(value: number | undefined, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

function mapEvent(row: Record<string, unknown>): EconomicEvent {
  return {
    id: String(row.id),
    externalId: (row.externalId as string | null) ?? null,
    provider: (row.provider as string | null) ?? null,
    eventName: String(row.eventName),
    countryCode: (row.countryCode as string | null) ?? null,
    currency: (row.currency as string | null) ?? null,
    category: (row.category as string | null) ?? null,
    impact: row.impact as EconomicEventImpact,
    eventDatetimeUtc: isoOrNull(row.eventDatetimeUtc),
    eventTimezone: (row.eventTimezone as string | null) ?? null,
    eventLocalDatetime: (row.eventLocalDatetime as string | null) ?? null,
    actualValue: (row.actualValue as string | null) ?? null,
    forecastValue: (row.forecastValue as string | null) ?? null,
    previousValue: (row.previousValue as string | null) ?? null,
    revisedPreviousValue: (row.revisedPreviousValue as string | null) ?? null,
    actualValueText: (row.actualValueText as string | null) ?? null,
    forecastValueText: (row.forecastValueText as string | null) ?? null,
    previousValueText: (row.previousValueText as string | null) ?? null,
    revisedPreviousValueText: (row.revisedPreviousValueText as string | null) ?? null,
    unit: (row.unit as string | null) ?? null,
    status: row.status as EconomicEventStatus,
    sourceUrl: (row.sourceUrl as string | null) ?? null,
    rawData: asObject(row.rawData),
    sourcePublishedAt: isoOrNull(row.sourcePublishedAt),
    providerUpdatedAt: isoOrNull(row.providerUpdatedAt),
    firstSeenAt: iso(row.firstSeenAt),
    lastSeenAt: iso(row.lastSeenAt),
    lastSyncedAt: isoOrNull(row.lastSyncedAt),
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

function mapRevision(row: Record<string, unknown>): EconomicEventRevision {
  return {
    id: String(row.id),
    eventId: String(row.eventId),
    provider: (row.provider as string | null) ?? null,
    externalId: (row.externalId as string | null) ?? null,
    revisionType: row.revisionType as EconomicEventRevisionType,
    changedFields: asStringArray(row.changedFields),
    previousSnapshot: asObject(row.previousSnapshot),
    newSnapshot: asObject(row.newSnapshot),
    sourceUpdatedAt: isoOrNull(row.sourceUpdatedAt),
    detectedAt: iso(row.detectedAt),
    syncRunId: (row.syncRunId as string | null) ?? null,
    rawData: asObject(row.rawData),
  };
}

function mapSyncRun(row: Record<string, unknown>): EconomicCalendarSyncRun {
  return {
    id: String(row.id),
    provider: (row.provider as string | null) ?? null,
    triggerType: row.triggerType as EconomicCalendarSyncRun['triggerType'],
    status: row.status as EconomicCalendarSyncStatus,
    startedAt: iso(row.startedAt),
    completedAt: isoOrNull(row.completedAt),
    durationMs: row.durationMs == null ? null : toCount(row.durationMs),
    fetchedCount: toCount(row.fetchedCount),
    insertedCount: toCount(row.insertedCount),
    updatedCount: toCount(row.updatedCount),
    unchangedCount: toCount(row.unchangedCount),
    failedCount: toCount(row.failedCount),
    errorMessage: (row.errorMessage as string | null) ?? null,
    metadata: asObject(row.metadata),
    createdAt: iso(row.createdAt),
  };
}

@Injectable()
export class EconomicCalendarRepository {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  private db(executor?: Queryable): Queryable {
    return executor ?? this.pool;
  }

  async withTransaction<T>(run: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await run(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async insertEvent(
    input: CreateEconomicEventInput,
    executor?: Queryable,
  ): Promise<EconomicEvent> {
    const result = await this.db(executor).query(
      `INSERT INTO economic_events (
         external_id,
         provider,
         event_name,
         country_code,
         currency,
         category,
         impact,
         event_datetime_utc,
         event_timezone,
         event_local_datetime,
         actual_value,
         forecast_value,
         previous_value,
         revised_previous_value,
         actual_value_text,
         forecast_value_text,
         previous_value_text,
         revised_previous_value_text,
         unit,
         status,
         source_url,
         raw_data,
         source_published_at,
         provider_updated_at,
         last_synced_at
       ) VALUES (
         $1,$2,$3,$4,$5,$6,$7,$8::timestamptz,$9,$10::timestamp,$11::numeric,$12::numeric,$13::numeric,$14::numeric,
         $15,$16,$17,$18,$19,$20,$21,$22::jsonb,$23::timestamptz,$24::timestamptz,$25::timestamptz
       )
       RETURNING ${EVENT_COLUMNS}`,
      [
        toNullableText(input.externalId),
        toNullableText(input.provider),
        String(input.eventName),
        toNullableText(input.countryCode),
        toNullableText(input.currency),
        toNullableText(input.category),
        input.impact ?? 'UNKNOWN',
        toTimestamp(input.eventDatetimeUtc),
        toNullableText(input.eventTimezone),
        toLocalTimestamp(input.eventLocalDatetime),
        toNullableText(input.actualValue),
        toNullableText(input.forecastValue),
        toNullableText(input.previousValue),
        toNullableText(input.revisedPreviousValue),
        toNullableText(input.actualValueText),
        toNullableText(input.forecastValueText),
        toNullableText(input.previousValueText),
        toNullableText(input.revisedPreviousValueText),
        toNullableText(input.unit),
        input.status ?? 'SCHEDULED',
        toNullableText(input.sourceUrl),
        JSON.stringify(input.rawData ?? {}),
        toTimestamp(input.sourcePublishedAt),
        toTimestamp(input.providerUpdatedAt),
        toTimestamp(input.lastSyncedAt),
      ],
    );
    return mapEvent(result.rows[0] as Record<string, unknown>);
  }

  async findById(id: string, executor?: Queryable): Promise<EconomicEvent | null> {
    const result = await this.db(executor).query(
      `SELECT ${EVENT_COLUMNS} FROM economic_events WHERE id = $1`,
      [id],
    );
    const row = result.rows[0] as Record<string, unknown> | undefined;
    return row ? mapEvent(row) : null;
  }

  async findByProviderExternalId(
    provider: string,
    externalId: string,
    executor?: Queryable,
  ): Promise<EconomicEvent | null> {
    const result = await this.db(executor).query(
      `SELECT ${EVENT_COLUMNS}
       FROM economic_events
       WHERE provider = $1 AND external_id = $2`,
      [provider, externalId],
    );
    const row = result.rows[0] as Record<string, unknown> | undefined;
    return row ? mapEvent(row) : null;
  }

  async list(
    filters: ListEconomicEventsFilters = {},
    executor?: Queryable,
  ): Promise<{ rows: EconomicEvent[]; total: number }> {
    const where: string[] = [];
    const params: unknown[] = [];
    const add = (value: unknown) => {
      params.push(value);
      return `$${params.length}`;
    };

    if (filters.provider) where.push(`provider = ${add(filters.provider)}`);
    if (filters.countryCode) where.push(`country_code = ${add(filters.countryCode)}`);
    if (filters.currency) where.push(`currency = ${add(filters.currency)}`);
    if (filters.impact) where.push(`impact = ${add(filters.impact)}`);
    if (filters.status) where.push(`status = ${add(filters.status)}`);
    if (filters.category) where.push(`category = ${add(filters.category)}`);
    if (filters.from) where.push(`event_datetime_utc >= ${add(toTimestamp(filters.from))}::timestamptz`);
    if (filters.to) where.push(`event_datetime_utc <= ${add(toTimestamp(filters.to))}::timestamptz`);

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const order = filters.sort === 'event_datetime_asc' ? 'ASC' : 'DESC';
    const page = clampInt(filters.page, 1, 1, 100000);
    const pageSize = clampInt(filters.pageSize, 20, 1, 100);
    const offset = (page - 1) * pageSize;

    const db = this.db(executor);
    const count = await db.query(`SELECT COUNT(*)::int AS total FROM economic_events ${whereSql}`, params);
    const limitIdx = params.length + 1;
    const offsetIdx = params.length + 2;
    const list = await db.query(
      `SELECT ${EVENT_COLUMNS}
       FROM economic_events
       ${whereSql}
       ORDER BY event_datetime_utc ${order} NULLS LAST, created_at ${order}, id ${order}
       LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
      [...params, pageSize, offset],
    );

    return {
      rows: (list.rows as Record<string, unknown>[]).map(mapEvent),
      total: toCount((count.rows[0] as { total?: unknown } | undefined)?.total),
    };
  }

  async insertRevision(
    input: CreateEconomicEventRevisionInput,
    executor?: Queryable,
  ): Promise<EconomicEventRevision> {
    const result = await this.db(executor).query(
      `INSERT INTO economic_event_revisions (
         event_id,
         provider,
         external_id,
         revision_type,
         changed_fields,
         previous_snapshot,
         new_snapshot,
         source_updated_at,
         detected_at,
         sync_run_id,
         raw_data
       ) VALUES (
         $1,$2,$3,$4,$5::jsonb,$6::jsonb,$7::jsonb,$8::timestamptz,$9::timestamptz,$10,$11::jsonb
       )
       RETURNING ${REVISION_COLUMNS}`,
      [
        input.eventId,
        toNullableText(input.provider),
        toNullableText(input.externalId),
        input.revisionType,
        JSON.stringify(input.changedFields ?? []),
        JSON.stringify(input.previousSnapshot ?? {}),
        JSON.stringify(input.newSnapshot ?? {}),
        toTimestamp(input.sourceUpdatedAt),
        toTimestamp(input.detectedAt) ?? new Date().toISOString(),
        toNullableText(input.syncRunId),
        JSON.stringify(input.rawData ?? {}),
      ],
    );
    return mapRevision(result.rows[0] as Record<string, unknown>);
  }

  async findRevisionsByEventId(
    eventId: string,
    executor?: Queryable,
  ): Promise<EconomicEventRevision[]> {
    const result = await this.db(executor).query(
      `SELECT ${REVISION_COLUMNS}
       FROM economic_event_revisions
       WHERE event_id = $1
       ORDER BY detected_at DESC, id DESC`,
      [eventId],
    );
    return (result.rows as Record<string, unknown>[]).map(mapRevision);
  }

  async createSyncRun(
    input: CreateEconomicCalendarSyncRunInput,
    executor?: Queryable,
  ): Promise<EconomicCalendarSyncRun> {
    const result = await this.db(executor).query(
      `INSERT INTO economic_calendar_sync_runs (
         provider,
         trigger_type,
         status,
         started_at,
         metadata
       ) VALUES ($1,$2,$3,COALESCE($4::timestamptz, NOW()),$5::jsonb)
       RETURNING ${SYNC_RUN_COLUMNS}`,
      [
        toNullableText(input.provider),
        input.triggerType,
        input.status ?? 'RUNNING',
        toTimestamp(input.startedAt),
        JSON.stringify(input.metadata ?? {}),
      ],
    );
    return mapSyncRun(result.rows[0] as Record<string, unknown>);
  }

  async updateSyncRun(
    id: string,
    input: UpdateEconomicCalendarSyncRunInput,
    executor?: Queryable,
  ): Promise<EconomicCalendarSyncRun | null> {
    const result = await this.db(executor).query(
      `UPDATE economic_calendar_sync_runs SET
         status = $2,
         completed_at = $3::timestamptz,
         duration_ms = $4,
         fetched_count = $5,
         inserted_count = $6,
         updated_count = $7,
         unchanged_count = $8,
         failed_count = $9,
         error_message = $10,
         metadata = COALESCE($11::jsonb, metadata)
       WHERE id = $1
       RETURNING ${SYNC_RUN_COLUMNS}`,
      [
        id,
        input.status,
        toTimestamp(input.completedAt),
        input.durationMs ?? null,
        input.fetchedCount ?? 0,
        input.insertedCount ?? 0,
        input.updatedCount ?? 0,
        input.unchangedCount ?? 0,
        input.failedCount ?? 0,
        input.errorMessage ?? null,
        input.metadata ? JSON.stringify(input.metadata) : null,
      ],
    );
    const row = result.rows[0] as Record<string, unknown> | undefined;
    return row ? mapSyncRun(row) : null;
  }

  async createEventWithRevision(
    event: CreateEconomicEventInput,
    revision: Omit<CreateEconomicEventRevisionInput, 'eventId'>,
  ): Promise<{ event: EconomicEvent; revision: EconomicEventRevision }> {
    return this.withTransaction(async (client) => {
      const createdEvent = await this.insertEvent(event, client);
      const createdRevision = await this.insertRevision(
        {
          ...revision,
          eventId: createdEvent.id,
          provider: revision.provider ?? createdEvent.provider,
          externalId: revision.externalId ?? createdEvent.externalId,
        },
        client,
      );
      return { event: createdEvent, revision: createdRevision };
    });
  }
}
