export const ECONOMIC_EVENT_IMPACTS = ['LOW', 'MEDIUM', 'HIGH', 'UNKNOWN'] as const;
export type EconomicEventImpact = (typeof ECONOMIC_EVENT_IMPACTS)[number];

export const ECONOMIC_EVENT_STATUSES = ['SCHEDULED', 'RELEASED', 'CANCELLED', 'UNKNOWN'] as const;
export type EconomicEventStatus = (typeof ECONOMIC_EVENT_STATUSES)[number];

export const ECONOMIC_EVENT_REVISION_TYPES = [
  'CREATE',
  'INGESTED',
  'VALUE_UPDATE',
  'SCHEDULE_UPDATE',
  'STATUS_UPDATE',
  'IMPACT_UPDATE',
  'ACTUAL_RELEASED',
  'REVISION',
  'CANCELLED',
  'UNKNOWN',
] as const;
export type EconomicEventRevisionType = (typeof ECONOMIC_EVENT_REVISION_TYPES)[number];

export const ECONOMIC_CALENDAR_SYNC_TRIGGERS = ['STARTUP', 'SCHEDULED', 'MANUAL'] as const;
export type EconomicCalendarSyncTrigger = (typeof ECONOMIC_CALENDAR_SYNC_TRIGGERS)[number];

export const ECONOMIC_CALENDAR_SYNC_STATUSES = ['RUNNING', 'SUCCESS', 'PARTIAL', 'SKIPPED', 'FAILED'] as const;
export type EconomicCalendarSyncStatus = (typeof ECONOMIC_CALENDAR_SYNC_STATUSES)[number];

export type EconomicEvent = {
  id: string;
  externalId: string | null;
  provider: string | null;
  eventName: string;
  countryCode: string | null;
  currency: string | null;
  category: string | null;
  impact: EconomicEventImpact;
  eventDatetimeUtc: string | null;
  eventTimezone: string | null;
  eventLocalDatetime: string | null;
  actualValue: string | null;
  forecastValue: string | null;
  previousValue: string | null;
  revisedPreviousValue: string | null;
  actualValueText: string | null;
  forecastValueText: string | null;
  previousValueText: string | null;
  revisedPreviousValueText: string | null;
  unit: string | null;
  status: EconomicEventStatus;
  sourceUrl: string | null;
  rawData: Record<string, unknown>;
  sourcePublishedAt: string | null;
  providerUpdatedAt: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  lastSyncedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type EconomicEventRevision = {
  id: string;
  eventId: string;
  provider: string | null;
  externalId: string | null;
  revisionType: EconomicEventRevisionType;
  changedFields: string[];
  previousSnapshot: Record<string, unknown>;
  newSnapshot: Record<string, unknown>;
  sourceUpdatedAt: string | null;
  detectedAt: string;
  syncRunId: string | null;
  rawData: Record<string, unknown>;
};

export type EconomicCalendarSyncRun = {
  id: string;
  provider: string | null;
  triggerType: EconomicCalendarSyncTrigger;
  status: EconomicCalendarSyncStatus;
  startedAt: string;
  completedAt: string | null;
  durationMs: number | null;
  fetchedCount: number;
  insertedCount: number;
  updatedCount: number;
  unchangedCount: number;
  failedCount: number;
  errorMessage: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
};

export type CreateEconomicEventInput = {
  externalId?: string | null;
  provider?: string | null;
  eventName: string;
  countryCode?: string | null;
  currency?: string | null;
  category?: string | null;
  impact?: EconomicEventImpact;
  eventDatetimeUtc?: string | Date | null;
  eventTimezone?: string | null;
  eventLocalDatetime?: string | Date | null;
  actualValue?: string | null;
  forecastValue?: string | null;
  previousValue?: string | null;
  revisedPreviousValue?: string | null;
  actualValueText?: string | null;
  forecastValueText?: string | null;
  previousValueText?: string | null;
  revisedPreviousValueText?: string | null;
  unit?: string | null;
  status?: EconomicEventStatus;
  sourceUrl?: string | null;
  rawData?: Record<string, unknown>;
  sourcePublishedAt?: string | Date | null;
  providerUpdatedAt?: string | Date | null;
  lastSyncedAt?: string | Date | null;
};

export type CreateEconomicEventRevisionInput = {
  eventId: string;
  provider?: string | null;
  externalId?: string | null;
  revisionType: EconomicEventRevisionType;
  changedFields?: string[];
  previousSnapshot?: Record<string, unknown>;
  newSnapshot?: Record<string, unknown>;
  sourceUpdatedAt?: string | Date | null;
  detectedAt?: string | Date | null;
  syncRunId?: string | null;
  rawData?: Record<string, unknown>;
};

export type CreateEconomicCalendarSyncRunInput = {
  provider?: string | null;
  triggerType: EconomicCalendarSyncTrigger;
  status?: EconomicCalendarSyncStatus;
  startedAt?: string | Date | null;
  metadata?: Record<string, unknown>;
};

export type UpdateEconomicCalendarSyncRunInput = {
  status: EconomicCalendarSyncStatus;
  completedAt?: string | Date | null;
  durationMs?: number | null;
  fetchedCount?: number;
  insertedCount?: number;
  updatedCount?: number;
  unchangedCount?: number;
  failedCount?: number;
  errorMessage?: string | null;
  metadata?: Record<string, unknown>;
};

export type ListEconomicEventsFilters = {
  page?: number;
  pageSize?: number;
  provider?: string;
  countryCode?: string;
  currency?: string;
  impact?: EconomicEventImpact;
  status?: EconomicEventStatus;
  category?: string;
  from?: string | Date;
  to?: string | Date;
  sort?: 'event_datetime_desc' | 'event_datetime_asc';
};
