export type GoldPriceSource = {
  name: string;
  url: string;
};

export type XauUsdQuote = {
  symbol: 'XAUUSD';
  price: number;
  currency: 'USD';
  unit: 'troy_ounce';
  quoteTime: string;
  fetchedAt: string;
  stale: boolean;
  source: GoldPriceSource;
};

export type GoldPriceFailureCode =
  | 'TIMEOUT'
  | 'RATE_LIMITED'
  | 'NETWORK'
  | 'UPSTREAM_HTTP'
  | 'INVALID_RESPONSE'
  | 'INVALID_CONFIG';

export type GoldPriceProviderResult =
  | { ok: true; quote: XauUsdQuote }
  | {
      ok: false;
      code: GoldPriceFailureCode;
      httpStatus?: number;
      technicalCode?: string;
    };
