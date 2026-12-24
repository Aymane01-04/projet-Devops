const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
  XausGoldPriceProvider,
  XAUS_SPOT_URL,
} = require('../dist/modules/market-price/providers/xaus-gold-price.provider.js');
const { MarketPriceService } = require('../dist/modules/market-price/market-price.service.js');

function jsonResponse(data, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (typeof data === 'string' ? data : JSON.stringify(data)),
  };
}

function providerPayload(overrides = {}) {
  return {
    xau: { price: 3598.42, currency: 'USD', unit: 'troy_oz' },
    spot_usd_oz: 3598.42,
    data_state: {
      status: 'fresh',
      as_of: '2026-12-23T17:14:09.000Z',
      source: 'upstream',
      age_seconds: 1,
    },
    stale: false,
    price_as_of: '2026-12-23T17:14:09.000Z',
    updated_at: '2026-12-23T17:14:10.000Z',
    ...overrides,
  };
}

function quote(price = 3598.42, stale = false) {
  return {
    symbol: 'XAUUSD',
    price,
    currency: 'USD',
    unit: 'troy_ounce',
    quoteTime: '2026-12-23T17:14:09.000Z',
    fetchedAt: '2026-12-23T17:14:10.000Z',
    stale,
    source: { name: 'XAUS.com', url: 'https://xaus.com/' },
  };
}

test('XausGoldPriceProvider parses a fresh XAUUSD spot quote', async () => {
  let requestedUrl = '';
  let headers = null;
  const provider = new XausGoldPriceProvider({
    timeoutMs: 1000,
    fetchImpl: async (url, init) => {
      requestedUrl = url;
      headers = init.headers;
      return jsonResponse(providerPayload());
    },
  });

  const result = await provider.fetchXauUsd();

  assert.equal(result.ok, true);
  assert.equal(requestedUrl, XAUS_SPOT_URL);
  assert.equal(headers.Accept, 'application/json');
  assert.match(headers['User-Agent'], /^MarketSenseAI\/1\.0/);
  assert.equal(result.quote.symbol, 'XAUUSD');
  assert.equal(result.quote.price, 3598.42);
  assert.equal(result.quote.currency, 'USD');
  assert.equal(result.quote.unit, 'troy_ounce');
  assert.equal(result.quote.quoteTime, '2026-12-23T17:14:09.000Z');
  assert.equal(result.quote.stale, false);
  assert.equal(result.quote.source.name, 'XAUS.com');
  assert.equal(result.quote.source.url, 'https://xaus.com/');
});

test('XausGoldPriceProvider preserves the provider stale flag', async () => {
  const provider = new XausGoldPriceProvider({
    timeoutMs: 1000,
    fetchImpl: async () => jsonResponse(providerPayload({
      stale: true,
      data_state: { status: 'stale', as_of: '2026-12-23T17:14:09.000Z' },
    })),
  });

  const result = await provider.fetchXauUsd();
  assert.equal(result.ok, true);
  assert.equal(result.quote.stale, true);
});

test('XausGoldPriceProvider rejects invalid payloads and maps rate limits', async () => {
  const invalidProvider = new XausGoldPriceProvider({
    timeoutMs: 1000,
    fetchImpl: async () => jsonResponse(providerPayload({ spot_usd_oz: 'not-a-price', xau: null })),
  });
  const invalid = await invalidProvider.fetchXauUsd();
  assert.equal(invalid.ok, false);
  assert.equal(invalid.code, 'INVALID_RESPONSE');

  const unavailableProvider = new XausGoldPriceProvider({
    timeoutMs: 1000,
    fetchImpl: async () => jsonResponse({
      xau: null,
      spot_usd_oz: null,
      data_state: { status: 'unavailable' },
      stale: false,
    }),
  });
  const unavailable = await unavailableProvider.fetchXauUsd();
  assert.equal(unavailable.ok, false);
  assert.equal(unavailable.code, 'INVALID_RESPONSE');

  const rateLimitedProvider = new XausGoldPriceProvider({
    timeoutMs: 1000,
    fetchImpl: async () => jsonResponse('', 429),
  });
  const rateLimited = await rateLimitedProvider.fetchXauUsd();
  assert.equal(rateLimited.ok, false);
  assert.equal(rateLimited.code, 'RATE_LIMITED');
  assert.equal(rateLimited.httpStatus, 429);
});

test('XausGoldPriceProvider reports upstream timeout without hanging', async () => {
  const provider = new XausGoldPriceProvider({
    timeoutMs: 10,
    fetchImpl: (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => {
          const error = new Error('aborted');
          error.name = 'AbortError';
          reject(error);
        });
      }),
  });

  const result = await provider.fetchXauUsd();
  assert.equal(result.ok, false);
  assert.equal(result.code, 'TIMEOUT');
});

test('MarketPriceService caches the quote for the configured TTL', async () => {
  let calls = 0;
  const service = new MarketPriceService({
    fetchXauUsd: async () => {
      calls += 1;
      return { ok: true, quote: quote(3598.42 + calls) };
    },
  });
  service.ttlMs = 1000;
  let now = 5000;
  service.now = () => now;

  const first = await service.getXauUsd();
  const second = await service.getXauUsd();
  assert.equal(calls, 1);
  assert.equal(first.price, second.price);
  assert.notEqual(first, second);

  now += 999;
  await service.getXauUsd();
  assert.equal(calls, 1);

  now += 1;
  await service.getXauUsd();
  assert.equal(calls, 2);
});

test('MarketPriceService preserves the last valid quote and marks it stale on failure', async () => {
  let calls = 0;
  let fail = false;
  const service = new MarketPriceService({
    fetchXauUsd: async () => {
      calls += 1;
      if (fail) return { ok: false, code: 'TIMEOUT', technicalCode: 'ABORT_ERR' };
      return { ok: true, quote: quote(3598.42) };
    },
  });
  service.ttlMs = 1000;
  let now = 5000;
  service.now = () => now;

  const initial = await service.getXauUsd();
  assert.equal(initial.stale, false);
  assert.equal(calls, 1);

  now += 1000;
  fail = true;
  const stale = await service.getXauUsd();
  assert.equal(calls, 2);
  assert.equal(stale.stale, true);
  assert.equal(stale.price, 3598.42);
  assert.equal(stale.quoteTime, initial.quoteTime);

  now += 500;
  const cachedStale = await service.getXauUsd();
  assert.equal(calls, 2);
  assert.equal(cachedStale.stale, true);

  now += 600;
  fail = false;
  const refreshed = await service.getXauUsd();
  assert.equal(calls, 3);
  assert.equal(refreshed.stale, false);
});

test('MarketPriceService throws a 503 with an error code when no valid quote exists', async () => {
  const service = new MarketPriceService({
    fetchXauUsd: async () => ({ ok: false, code: 'NETWORK', technicalCode: 'ECONNREFUSED' }),
  });

  await assert.rejects(service.getXauUsd(), (error) => {
    assert.equal(error.getStatus(), 503);
    const response = error.getResponse();
    assert.equal(response.errorCode, 'MARKET_PRICE_UNAVAILABLE');
    assert.equal(response.providerCode, 'NETWORK');
    return true;
  });
});
