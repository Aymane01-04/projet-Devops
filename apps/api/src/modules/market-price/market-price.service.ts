import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { readIntEnv } from './market-price.config';
import type { GoldPriceProviderResult, XauUsdQuote } from './market-price.types';
import { XausGoldPriceProvider } from './providers/xaus-gold-price.provider';

type GoldPriceProvider = {
  fetchXauUsd(): Promise<GoldPriceProviderResult>;
};

function cloneQuote(quote: XauUsdQuote): XauUsdQuote {
  return { ...quote, source: { ...quote.source } };
}

@Injectable()
export class MarketPriceService {
  private readonly ttlMs: number;
  private now: () => number = () => Date.now();
  private cached: XauUsdQuote | null = null;
  private cachedAt = 0;
  private inFlight: Promise<XauUsdQuote> | null = null;

  constructor(private readonly provider: XausGoldPriceProvider) {
    this.ttlMs = readIntEnv('MARKET_PRICE_CACHE_TTL_MS', 30_000, 5_000, 60_000);
  }

  async getXauUsd(): Promise<XauUsdQuote> {
    const now = this.now();
    if (this.cached && now - this.cachedAt < this.ttlMs) {
      return cloneQuote(this.cached);
    }

    if (this.inFlight) {
      return this.inFlight.then(cloneQuote);
    }

    const task = this.refresh();
    this.inFlight = task;
    try {
      return cloneQuote(await task);
    } finally {
      if (this.inFlight === task) this.inFlight = null;
    }
  }

  private async refresh(): Promise<XauUsdQuote> {
    const result = await (this.provider as GoldPriceProvider).fetchXauUsd();
    const now = this.now();

    if (result.ok) {
      const quote = cloneQuote(result.quote);
      this.cached = quote;
      this.cachedAt = now;
      return quote;
    }

    if (this.cached) {
      this.cached = { ...cloneQuote(this.cached), stale: true };
      this.cachedAt = now;
      return cloneQuote(this.cached);
    }

    const failureCode = (result as { code: string }).code;
    throw new ServiceUnavailableException({
      statusCode: 503,
      errorCode: 'MARKET_PRICE_UNAVAILABLE',
      message: 'Le prix spot XAUUSD est temporairement indisponible.',
      providerCode: failureCode,
    });
  }
}
