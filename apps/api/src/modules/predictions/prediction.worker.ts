import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { MigrationService } from '../../database/migration.service';
import { PREDICTION_SESSIONS, type PredictionSession } from './types/prediction.types';
import { resolveSessionWindow } from './prediction-session';
import { PredictionsService } from './predictions.service';
import type { PredictionSessionOutcome } from './types/market-prediction-api.types';

export type PredictionWorkerTrigger = 'STARTUP' | 'SCHEDULED';

export type PredictionWorkerOptions = {
  enabled?: boolean;
  pollIntervalSeconds?: number;
  startupDelaySeconds?: number;
  cutoffGraceSeconds?: number;
  catchupDays?: number;
  now?: () => Date;
};

export type PredictionWorkerBatchResult = {
  event: 'prediction.worker.batch';
  trigger: PredictionWorkerTrigger;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  referenceDates: string[];
  inserted: number;
  reused: number;
  skipped: number;
  errors: number;
  processed: number;
  generated: number;
  details: Array<{
    referenceDate: string;
    session: PredictionSession;
    status: 'GENERATED' | 'SKIPPED' | 'ERROR';
    outcome: PredictionSessionOutcome;
    reason?: string;
    durationMs?: number;
    error?: string;
  }>;
};

function clampInt(value: number | undefined, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

function readIntEnv(name: string, fallback: number, min: number, max: number): number {
  const parsed = Number.parseInt(String(process.env[name] ?? ''), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(parsed)));
}

function readBooleanEnv(name: string, fallback: boolean): boolean {
  const raw = String(process.env[name] ?? '').trim().toLowerCase();
  if (!raw) return fallback;
  return raw === '1' || raw === 'true' || raw === 'yes' || raw === 'on';
}

function startOfUtcDay(value: Date): Date {
  return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
}

function isWeekendUtc(date: Date): boolean {
  const day = date.getUTCDay(); // 0 Sun, 6 Sat
  return day === 0 || day === 6;
}

function formatUtcDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

@Injectable()
export class PredictionWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('PredictionWorker');
  private readonly enabled: boolean;
  private readonly pollIntervalMs: number;
  private readonly startupDelayMs: number;
  private readonly cutoffGraceMs: number;
  private readonly catchupDays: number;
  private readonly now: () => Date;

  private timer: NodeJS.Timeout | null = null;
  private startupTimer: NodeJS.Timeout | null = null;
  private inFlight: Promise<PredictionWorkerBatchResult> | null = null;
  private shuttingDown = false;
  private lastBatch: PredictionWorkerBatchResult | null = null;

  constructor(
    private readonly migrations: MigrationService,
    private readonly predictions: PredictionsService,
    options: PredictionWorkerOptions = {},
  ) {
    this.enabled = options.enabled ?? readBooleanEnv('PREDICTION_WORKER_ENABLED', true);
    const pollSeconds = clampInt(
      options.pollIntervalSeconds ?? readIntEnv('PREDICTION_POLL_INTERVAL_SECONDS', 300, 30, 3600),
      300,
      30,
      3600,
    );
    this.pollIntervalMs = pollSeconds * 1000;
    const startupDelaySeconds = clampInt(
      options.startupDelaySeconds ?? readIntEnv('PREDICTION_STARTUP_DELAY_SECONDS', 10, 0, 120),
      10,
      0,
      120,
    );
    this.startupDelayMs = startupDelaySeconds * 1000;
    const graceSeconds = clampInt(
      options.cutoffGraceSeconds ?? readIntEnv('PREDICTION_CUTOFF_GRACE_SECONDS', 900, 0, 3600),
      900,
      0,
      3600,
    );
    this.cutoffGraceMs = graceSeconds * 1000;
    this.catchupDays = clampInt(
      options.catchupDays ?? readIntEnv('PREDICTION_CATCHUP_DAYS', 1, 0, 7),
      1,
      0,
      7,
    );
    this.now = options.now ?? (() => new Date());
  }

  getStatus() {
    return {
      enabled: this.enabled,
      pollIntervalSeconds: this.pollIntervalMs / 1000,
      startupDelaySeconds: this.startupDelayMs / 1000,
      cutoffGraceSeconds: this.cutoffGraceMs / 1000,
      catchupDays: this.catchupDays,
      lastBatch: this.lastBatch,
    };
  }

  async onModuleInit(): Promise<void> {
    if (!this.enabled) {
      this.logger.log('PREDICTION_WORKER_ENABLED=false : worker de prédictions désactivé.');
      return;
    }
    if (this.shuttingDown) return;

    try {
      await this.migrations.run();
    } catch (error) {
      this.logger.error(
        `Migrations indisponibles, worker de prédictions désactivé: ${(error as Error).message}`,
      );
      return;
    }

    this.logger.log(
      JSON.stringify({
        event: 'prediction.worker.started',
        pollIntervalSeconds: this.pollIntervalMs / 1000,
        startupDelaySeconds: this.startupDelayMs / 1000,
        cutoffGraceSeconds: this.cutoffGraceMs / 1000,
        catchupDays: this.catchupDays,
      }),
    );

    this.startupTimer = setTimeout(() => {
      this.startupTimer = null;
      void this.runCycle('STARTUP');
    }, this.startupDelayMs);
    this.startupTimer.unref?.();

    this.timer = setInterval(() => {
      void this.runCycle('SCHEDULED');
    }, this.pollIntervalMs);
    this.timer.unref?.();
  }

  async onModuleDestroy(): Promise<void> {
    this.shuttingDown = true;
    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.inFlight) {
      this.logger.log('Arrêt du worker de prédictions : attente du cycle en cours.');
      await this.inFlight.catch(() => undefined);
      this.logger.log('Worker de prédictions arrêté proprement.');
    }
  }

  async runCycle(trigger: PredictionWorkerTrigger = 'SCHEDULED'): Promise<PredictionWorkerBatchResult> {
    if (this.inFlight) return this.inFlight;
    if (this.shuttingDown || !this.enabled) return this.emptyBatch(trigger);

    let run: Promise<PredictionWorkerBatchResult>;
    run = this.executeCycle(trigger).finally(() => {
      if (this.inFlight === run) this.inFlight = null;
    });
    this.inFlight = run;
    return run;
  }

  private emptyBatch(trigger: PredictionWorkerTrigger): PredictionWorkerBatchResult {
    const nowIso = this.now().toISOString();
    return {
      event: 'prediction.worker.batch',
      trigger,
      startedAt: nowIso,
      finishedAt: nowIso,
      durationMs: 0,
      referenceDates: [],
      inserted: 0,
      reused: 0,
      skipped: 0,
      errors: 0,
      processed: 0,
      generated: 0,
      details: [],
    };
  }

  private logSessionOutcome(
    trigger: PredictionWorkerTrigger,
    detail: PredictionWorkerBatchResult['details'][number],
  ): void {
    this.logger.log(
      JSON.stringify({
        event: 'prediction.session',
        trigger,
        referenceDate: detail.referenceDate,
        session: detail.session,
        outcome: detail.outcome,
        ...(detail.reason ? { reason: detail.reason } : {}),
        durationMs: detail.durationMs ?? 0,
      }),
    );
  }

  private async executeCycle(trigger: PredictionWorkerTrigger): Promise<PredictionWorkerBatchResult> {
    const startedAt = this.now();
    const startedMs = Date.now();
    const details: PredictionWorkerBatchResult['details'] = [];
    const referenceDates: string[] = [];

    const today = startOfUtcDay(startedAt);
    for (let offset = this.catchupDays; offset >= 0; offset -= 1) {
      const ref = new Date(today.getTime() - offset * 86400000);
      referenceDates.push(formatUtcDate(ref));
    }

    for (const refStr of referenceDates) {
      const refDate = new Date(`${refStr}T00:00:00.000Z`);
      if (isWeekendUtc(refDate)) {
        for (const session of PREDICTION_SESSIONS) {
          const detail: PredictionWorkerBatchResult['details'][number] = {
            referenceDate: refStr,
            session,
            status: 'SKIPPED',
            outcome: 'SKIPPED',
            reason: 'weekend_utc',
          };
          details.push(detail);
          this.logSessionOutcome(trigger, detail);
        }
        continue;
      }

      for (const session of PREDICTION_SESSIONS) {
        const sessionStartMs = Date.now();
        const durationMs = () => Date.now() - sessionStartMs;
        try {
          const window = resolveSessionWindow(session, refDate);
          const cutoffMs = Date.parse(window.dataCutoffAt);
          const eligibleAtMs = cutoffMs + this.cutoffGraceMs;
          if (startedAt.getTime() < eligibleAtMs) {
            const detail: PredictionWorkerBatchResult['details'][number] = {
              referenceDate: refStr,
              session,
              status: 'SKIPPED',
              outcome: 'SKIPPED',
              reason: 'cutoff_not_reached',
              durationMs: durationMs(),
            };
            details.push(detail);
            this.logSessionOutcome(trigger, detail);
            continue;
          }

          const result = await this.predictions.generate({
            referenceDate: refStr,
            sessions: [session],
          });
          const outcome = Array.isArray(result?.outcomes) ? result.outcomes[0] : undefined;
          if (outcome !== 'INSERTED' && outcome !== 'REUSED') {
            const detail: PredictionWorkerBatchResult['details'][number] = {
              referenceDate: refStr,
              session,
              status: 'ERROR',
              outcome: 'ERROR',
              durationMs: durationMs(),
              error: 'outcome_unavailable',
            };
            details.push(detail);
            this.logSessionOutcome(trigger, detail);
            continue;
          }

          const detail: PredictionWorkerBatchResult['details'][number] = {
            referenceDate: refStr,
            session,
            status: 'GENERATED',
            outcome,
            durationMs: durationMs(),
          };
          details.push(detail);
          this.logSessionOutcome(trigger, detail);
        } catch {
          const detail: PredictionWorkerBatchResult['details'][number] = {
            referenceDate: refStr,
            session,
            status: 'ERROR',
            outcome: 'ERROR',
            durationMs: durationMs(),
            error: 'generation_failed',
          };
          details.push(detail);
          this.logSessionOutcome(trigger, detail);
        }
      }
    }

    const inserted = details.filter((d) => d.outcome === 'INSERTED').length;
    const reused = details.filter((d) => d.outcome === 'REUSED').length;
    const skipped = details.filter((d) => d.outcome === 'SKIPPED').length;
    const errors = details.filter((d) => d.outcome === 'ERROR').length;
    const processed = details.length;

    const batch: PredictionWorkerBatchResult = {
      event: 'prediction.worker.batch',
      trigger,
      startedAt: startedAt.toISOString(),
      finishedAt: this.now().toISOString(),
      durationMs: Date.now() - startedMs,
      referenceDates,
      inserted,
      reused,
      skipped,
      errors,
      processed,
      generated: inserted + reused,
      details,
    };

    this.lastBatch = batch;
    this.logger.log(
      JSON.stringify({
        ...batch,
        summary: `inserted=${inserted} reused=${reused} skipped=${skipped} errors=${errors} processed=${processed}`,
      }),
    );
    return batch;
  }
}
