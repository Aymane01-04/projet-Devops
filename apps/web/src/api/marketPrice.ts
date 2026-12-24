import { apiRequest } from './http';

export type XauUsdPriceSource = {
  name: string;
  url: string;
};

export type XauUsdPriceQuote = {
  symbol: 'XAUUSD';
  price: number;
  currency: 'USD';
  unit: 'troy_ounce';
  quoteTime: string;
  fetchedAt: string;
  stale: boolean;
  source: XauUsdPriceSource;
};

export function fetchXauUsdPrice(signal?: AbortSignal): Promise<XauUsdPriceQuote> {
  return apiRequest<XauUsdPriceQuote>('/api/market-price/xauusd', { signal });
}
