import { Logger } from '@nestjs/common';
import type { GoldPriceProviderResult, GoldPriceSource, XauUsdQuote } from '../market-price.types';

export const XAUS_SPOT_URL = 'https://xaus.com/api/v1/spot?currency=USD&unit=oz&compact=1';
export const XAUS_SOURCE: GoldPriceSource = {
  name: 'XAUS.com',
  url: 'https://xaus.com/',
};

type FetchResponse = {
  ok: boolean;
  status: number;
  text(): Promise<string>;
};

type FetchLike = (
  url: string,
  init?: { signal?: AbortSignal; headers?: Record<string, string> },
) => Promise<FetchResponse>;

type XausGoldPriceProviderOptions = {
  timeoutMs: number;
  fetchImpl?: FetchLike;
};

const logger = new Logger('MarketPriceFetch');
const UNKNOWN_CODE = 'ERR_UNKNOWN';
const MIN_PRICE = 100;
const MAX_PRICE = 100_000;

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function safeCode(error: unknown): string {
  const source = asRecord(error);
  const cause = asRecord(source?.cause);
  const candidates = [cause?.code, source?.code, source?.name];
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(candidate)) {
      return candidate;
    }
  }
  return UNKNOWN_CODE;
}

function toIso(value: unknown): string | null {
  if (typeof value !== 'string' || value.trim() === '') return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function parseQuote(payload: unknown): XauUsdQuote | null {
  const raw = asRecord(payload);
  if (!raw) return null;

  const state = asRecord(raw.data_state);
  const xau = asRecord(raw.xau);
  const price =
    typeof raw.spot_usd_oz === 'number'
      ? raw.spot_usd_oz
      : typeof xau?.price === 'number'
        ? xau.price
        : Number.NaN;

  if (!Number.isFinite(price) || price < MIN_PRICE || price > MAX_PRICE) return null;

  const quoteTime = toIso(raw.price_as_of) ?? toIso(state?.as_of) ?? toIso(raw.updated_at);
  if (!quoteTime) return null;

  const stateStatus = typeof state?.status === 'string' ? state.status.toLowerCase() : null;
  if (stateStatus === 'unavailable') return null;

  return {
    symbol: 'XAUUSD',
    price,
    currency: 'USD',
    unit: 'troy_ounce',
    quoteTime,
    fetchedAt: new Date().toISOString(),
    stale: raw.stale === true || stateStatus === 'stale',
    source: { ...XAUS_SOURCE },
  };
}

export class XausGoldPriceProvider {
  readonly name = 'xaus';
  private readonly timeoutMs: number;
  private readonly fetchImpl: FetchLike;

  constructor(options: XausGoldPriceProviderOptions) {
    this.timeoutMs = options.timeoutMs;
    this.fetchImpl =
      options.fetchImpl ??
      ((url, init) => globalThis.fetch(url, init as RequestInit) as unknown as Promise<FetchResponse>);
  }

  async fetchXauUsd(): Promise<GoldPriceProviderResult> {
    const startedAt = performance.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await this.fetchImpl(XAUS_SPOT_URL, {
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'User-Agent': 'MarketSenseAI/1.0 (+https://marketsense.ai)',
        },
      });

      if (response.status === 429) {
        this.logFailure('RATE_LIMITED', 'HTTP_429', startedAt);
        return { ok: false, code: 'RATE_LIMITED', httpStatus: 429 };
      }

      const text = await response.text();
      if (!response.ok) {
        this.logFailure('UPSTREAM_HTTP', `HTTP_${response.status}`, startedAt);
        return { ok: false, code: 'UPSTREAM_HTTP', httpStatus: response.status };
      }

      let payload: unknown;
      try {
        payload = JSON.parse(text);
      } catch {
        this.logFailure('INVALID_RESPONSE', 'ERR_INVALID_JSON', startedAt);
        return { ok: false, code: 'INVALID_RESPONSE', technicalCode: 'ERR_INVALID_JSON' };
      }

      const quote = parseQuote(payload);
      if (!quote) {
        this.logFailure('INVALID_RESPONSE', 'ERR_INVALID_PAYLOAD', startedAt);
        return { ok: false, code: 'INVALID_RESPONSE', technicalCode: 'ERR_INVALID_PAYLOAD' };
      }

      return { ok: true, quote };
    } catch (error) {
      const technicalCode = safeCode(error);
      if (controller.signal.aborted || technicalCode === 'ABORT_ERR') {
        this.logFailure('TIMEOUT', 'ABORT_ERR', startedAt);
        return { ok: false, code: 'TIMEOUT', technicalCode: 'ABORT_ERR' };
      }
      this.logFailure('NETWORK', technicalCode, startedAt);
      return { ok: false, code: 'NETWORK', technicalCode };
    } finally {
      clearTimeout(timer);
    }
  }

  private logFailure(code: string, technicalCode: string, startedAt: number): void {
    const durationMs = Math.max(0, Math.round(performance.now() - startedAt));
    logger.warn(`MarketPriceFetch code=${code} technicalCode=${technicalCode} durationMs=${durationMs}`);
  }
}
