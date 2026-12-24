const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Logger } = require('@nestjs/common');

const {
  canonicalizeUrl,
  safeExternalUrl,
  toIsoOrNull,
  hashExternalId,
  readIntEnv,
  formatMarketauxDate,
  escapeLike,
  dedupeArticles,
  isUniqueViolation,
  uniqueViolationConstraint,
  safeNumber,
} = require('../dist/modules/news/news.utils.js');
const { NewsClassifier } = require('../dist/modules/news/news.classifier.js');
const { NewsService } = require('../dist/modules/news/news.service.js');
const { NewsSyncService } = require('../dist/modules/news/news-sync.service.js');
const { NewsDnsWarmupService } = require('../dist/modules/news/dns-warmup.service.js');
const { preflightDns } = require('../dist/modules/news/providers/dns-preflight.js');
const { fetchJson } = require('../dist/modules/news/providers/http.js');
const { MarketauxNewsProvider } = require('../dist/modules/news/providers/marketaux.provider.js');
const { FinnhubNewsProvider } = require('../dist/modules/news/providers/finnhub.provider.js');

function jsonResponse(data, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (typeof data === 'string' ? data : JSON.stringify(data)),
    headers: { get: () => null },
  };
}

function networkError(code, name = 'TypeError') {
  const error = new Error('fetch failed: secret-must-not-leak');
  error.name = name;
  error.cause = { code };
  return error;
}

async function captureWarn(fn) {
  const original = Logger.prototype.warn;
  const messages = [];
  Logger.prototype.warn = (message) => {
    messages.push(String(message));
  };
  try {
    return { value: await fn(), messages };
  } finally {
    Logger.prototype.warn = original;
  }
}

async function captureLog(fn) {
  const original = Logger.prototype.log;
  const messages = [];
  Logger.prototype.log = (message) => {
    messages.push(String(message));
  };
  try {
    return { value: await fn(), messages };
  } finally {
    Logger.prototype.log = original;
  }
}

function providerArticle(overrides = {}) {
  return {
    provider: 'marketaux',
    externalId: 'article-1',
    title: 'Gold price rises',
    description: 'Gold moves higher.',
    summary: null,
    sourceName: 'Example',
    sourceUrl: 'https://www.example.com/gold?utm_source=test',
    canonicalUrl: 'https://example.com/gold',
    imageUrl: null,
    language: 'en',
    publishedAt: '2026-12-05T10:00:00.000Z',
    goldRelevance: null,
    rawMetadata: {},
    ...overrides,
  };
}

test('canonicalizeUrl normalise, supprime le suivi et refuse les protocoles dangereux', () => {
  assert.equal(
    canonicalizeUrl('HTTPS://WWW.Example.com:443/Path/?utm_source=x&b=2#fragment'),
    'https://example.com/Path/?b=2',
  );
  assert.equal(canonicalizeUrl('http://example.com/'), 'https://example.com');
  assert.equal(canonicalizeUrl('javascript:alert(1)'), null);
  assert.equal(canonicalizeUrl('pas une url'), null);
  assert.equal(canonicalizeUrl(null), null);
});

test('safeExternalUrl ne conserve que http et https', () => {
  assert.equal(safeExternalUrl('https://example.com/a?x=1'), 'https://example.com/a?x=1');
  assert.equal(safeExternalUrl('http://example.com/a'), 'http://example.com/a');
  assert.equal(safeExternalUrl('javascript:alert(1)'), null);
  assert.equal(safeExternalUrl(''), null);
});

test('toIsoOrNull convertit les dates valides et rejette les valeurs invalides', () => {
  assert.equal(toIsoOrNull('2026-12-05T10:00:00Z'), '2026-12-05T10:00:00.000Z');
  assert.equal(toIsoOrNull(1765000000000), new Date(1765000000000).toISOString());
  assert.equal(toIsoOrNull('nope'), null);
  assert.equal(toIsoOrNull(null), null);
  assert.equal(toIsoOrNull({}), null);
});

test('hashExternalId est stable et préfixé', () => {
  const first = hashExternalId('url', 'https://example.com/a');
  const second = hashExternalId('url', 'https://example.com/a');
  assert.equal(first, second);
  assert.match(first, /^url:[a-f0-9]{32}$/);
  assert.notEqual(first, hashExternalId('url', 'https://example.com/b'));
});

test('readIntEnv applique la valeur par défaut et les bornes', () => {
  const name = 'MARKETSENSE_TEST_INT';
  const previous = process.env[name];
  try {
    delete process.env[name];
    assert.equal(readIntEnv(name, 5, 1, 10), 5);
    process.env[name] = 'abc';
    assert.equal(readIntEnv(name, 5, 1, 10), 5);
    process.env[name] = '0';
    assert.equal(readIntEnv(name, 5, 1, 10), 1);
    process.env[name] = '99';
    assert.equal(readIntEnv(name, 5, 1, 10), 10);
    process.env[name] = '7';
    assert.equal(readIntEnv(name, 5, 1, 10), 7);
  } finally {
    if (previous === undefined) delete process.env[name];
    else process.env[name] = previous;
  }
});

test('formatMarketauxDate produit le format attendu par Marketaux', () => {
  assert.equal(formatMarketauxDate(new Date('2026-12-05T10:11:12.999Z')), '2026-12-05T10:11:12');
});

test('escapeLike échappe les jokers SQL', () => {
  assert.equal(escapeLike('100%_\\'), '100\\%\\_\\\\');
});

test('dedupeArticles déduplique par identifiant et par URL canonique', () => {
  const a = providerArticle({ externalId: 'a', canonicalUrl: 'https://example.com/a' });
  const duplicateId = providerArticle({ externalId: 'a', canonicalUrl: 'https://example.com/other' });
  const duplicateUrl = providerArticle({ externalId: 'b', canonicalUrl: 'https://example.com/a' });
  const c = providerArticle({ externalId: 'c', canonicalUrl: 'https://example.com/c' });

  const result = dedupeArticles([a, duplicateId, duplicateUrl, c]);
  assert.equal(result.duplicates, 2);
  assert.deepEqual(result.unique.map((article) => article.externalId), ['a', 'c']);
});

test('isUniqueViolation et safeNumber traitent les valeurs attendues', () => {
  assert.equal(isUniqueViolation({ code: '23505' }), true);
  assert.equal(isUniqueViolation({ code: '23503' }), false);
  assert.equal(isUniqueViolation(null), false);
  assert.equal(uniqueViolationConstraint({ code: '23505', constraint: 'uq_test' }), 'uq_test');
  assert.equal(uniqueViolationConstraint({ code: '23503' }), null);
  assert.equal(safeNumber(1.5), 1.5);
  assert.equal(safeNumber('2.5'), 2.5);
  assert.equal(safeNumber(''), null);
  assert.equal(safeNumber('abc'), null);
  assert.equal(safeNumber(null), null);
});

test('NewsClassifier classe par mots-clés et laisse les impacts inconnus', () => {
  const classifier = new NewsClassifier();
  const cases = [
    ['Fed signals a rate cut', 'FED'],
    ['CPI inflation cools sharply', 'INFLATION'],
    ['Nonfarm payrolls beat expectations', 'EMPLOYMENT'],
    ['Dollar index rises as yields climb', 'USD'],
    ['Middle East conflict escalates', 'GEOPOLITICS'],
    ['Gold price hits a record', 'GOLD'],
    ['GDP growth slows in the economy', 'ECONOMY'],
    ['Tech earnings beat estimates', 'OTHER'],
  ];

  for (const [title, category] of cases) {
    const result = classifier.classify(providerArticle({ title, description: null, summary: null }));
    assert.equal(result.category, category, title);
    assert.equal(result.sentiment, 'UNKNOWN');
    assert.equal(result.goldImpact, 'UNKNOWN');
    assert.equal(result.impactLevel, 'UNKNOWN');
  }
});

test('Marketaux ne fait aucun appel sans clé API', async () => {
  let called = false;
  const provider = new MarketauxNewsProvider({
    apiKey: '',
    timeoutMs: 1000,
    fetchImpl: async () => {
      called = true;
      return jsonResponse({});
    },
  });

  const result = await provider.fetchNews();
  assert.equal(called, false);
  assert.equal(result.status, 'SKIPPED');
  assert.equal(result.configured, false);
  assert.equal(result.articles.length, 0);
});

test('Marketaux normalise une réponse valide et construit la requête', async () => {
  let requestedUrl = '';
  const provider = new MarketauxNewsProvider({
    apiKey: 'test-key',
    timeoutMs: 1000,
    now: () => Date.parse('2026-12-05T10:00:00Z'),
    fetchImpl: async (url) => {
      requestedUrl = url;
      return jsonResponse({
        data: [
          {
            uuid: 'm-1',
            title: 'Gold climbs as the Fed signals a rate cut',
            description: 'Gold rose after the Fed meeting.',
            snippet: 'Gold advanced.',
            url: 'https://www.example.com/gold-news/?utm_source=test&utm_medium=email#top',
            image_url: 'https://img.example.com/gold.jpg',
            language: 'en',
            published_at: '2026-12-05T09:30:00Z',
            source: 'Example News',
            relevance_score: 0.87,
            entities: [{ symbol: 'XAUUSD', sentiment_score: 0.4 }],
          },
        ],
      });
    },
  });

  const result = await provider.fetchNews();
  assert.equal(result.status, 'SUCCESS');
  assert.equal(result.articles.length, 1);
  const article = result.articles[0];
  assert.equal(article.provider, 'marketaux');
  assert.equal(article.externalId, 'm-1');
  assert.equal(article.title, 'Gold climbs as the Fed signals a rate cut');
  assert.equal(article.canonicalUrl, 'https://example.com/gold-news');
  assert.equal(article.sourceUrl, 'https://www.example.com/gold-news/?utm_source=test&utm_medium=email#top');
  assert.equal(article.goldRelevance, 0.87);
  assert.equal(article.publishedAt, '2026-12-05T09:30:00.000Z');
  assert.equal(article.rawMetadata.uuid, 'm-1');

  const url = new URL(requestedUrl);
  assert.equal(url.searchParams.get('api_token'), 'test-key');
  assert.equal(url.searchParams.get('language'), 'en');
  assert.equal(url.searchParams.get('limit'), '50');
  assert.equal(url.searchParams.get('group_similar'), 'true');
  assert.equal(url.searchParams.get('published_after'), '2026-12-02T10:00:00');
  assert.match(url.searchParams.get('search'), /gold\|XAUUSD/);
});

test('Marketaux signale les réponses invalides, les limites et les erreurs', async () => {
  const key = { apiKey: 'test-key', timeoutMs: 1000 };

  const invalid = new MarketauxNewsProvider({
    ...key,
    fetchImpl: async () => jsonResponse({ data: 'nope' }),
  });
  assert.equal((await invalid.fetchNews()).status, 'INVALID_RESPONSE');

  const emptyInvalid = new MarketauxNewsProvider({
    ...key,
    fetchImpl: async () => jsonResponse({ data: [{ title: 'Sans identifiant ni URL' }] }),
  });
  assert.equal((await emptyInvalid.fetchNews()).status, 'INVALID_RESPONSE');

  const limited = new MarketauxNewsProvider({
    ...key,
    fetchImpl: async () => jsonResponse({}, 429),
  });
  assert.equal((await limited.fetchNews()).status, 'RATE_LIMITED');

  const refused = new MarketauxNewsProvider({
    ...key,
    fetchImpl: async () => jsonResponse({}, 401),
  });
  const refusedResult = await refused.fetchNews();
  assert.equal(refusedResult.status, 'ERROR');
  assert.match(refusedResult.message, /Clé API refusée/);

  const timeout = new MarketauxNewsProvider({
    ...key,
    fetchImpl: async () => {
      const error = new Error('aborted');
      error.name = 'AbortError';
      throw error;
    },
  });
  assert.equal((await timeout.fetchNews()).status, 'TIMEOUT');

  const network = new MarketauxNewsProvider({
    ...key,
    fetchImpl: async () => {
      throw new Error('network down');
    },
  });
  assert.equal((await network.fetchNews()).status, 'ERROR');

  const invalidJson = new MarketauxNewsProvider({
    ...key,
    fetchImpl: async () => jsonResponse('{', 200),
  });
  assert.equal((await invalidJson.fetchNews()).status, 'INVALID_RESPONSE');
});

test('Marketaux compte les articles ignorés', async () => {
  const provider = new MarketauxNewsProvider({
    apiKey: 'test-key',
    timeoutMs: 1000,
    fetchImpl: async () =>
      jsonResponse({
        data: [
          {
            uuid: 'valid',
            title: 'Gold rises',
            url: 'https://example.com/valid',
            published_at: '2026-12-05T10:00:00Z',
          },
          { uuid: 'invalid', title: 'Sans date', url: 'https://example.com/invalid' },
        ],
      }),
  });

  const result = await provider.fetchNews();
  assert.equal(result.status, 'SUCCESS');
  assert.equal(result.articles.length, 1);
  assert.match(result.message, /1 article\(s\) ignoré/);
});

test('Finnhub ne fait aucun appel sans clé API', async () => {
  let called = false;
  const provider = new FinnhubNewsProvider({
    apiKey: '',
    timeoutMs: 1000,
    fetchImpl: async () => {
      called = true;
      return jsonResponse([]);
    },
  });

  const result = await provider.fetchNews();
  assert.equal(called, false);
  assert.equal(result.status, 'SKIPPED');
  assert.equal(result.configured, false);
});

test('Finnhub normalise une réponse valide et construit la requête', async () => {
  let requestedUrl = '';
  const provider = new FinnhubNewsProvider({
    apiKey: 'fh-key',
    timeoutMs: 1000,
    fetchImpl: async (url) => {
      requestedUrl = url;
      return jsonResponse([
        {
          category: 'forex',
          datetime: 1765000000,
          headline: 'Dollar slips as Fed cuts rates',
          id: 42,
          image: 'https://img.example.com/fh.jpg',
          related: 'USD',
          source: 'Finance Example',
          summary: 'The dollar weakened.',
          url: 'https://www.finance.example.com/story/1?utm_campaign=x',
        },
      ]);
    },
  });

  const result = await provider.fetchNews();
  assert.equal(result.status, 'SUCCESS');
  const article = result.articles[0];
  assert.equal(article.provider, 'finnhub');
  assert.equal(article.externalId, '42');
  assert.equal(article.title, 'Dollar slips as Fed cuts rates');
  assert.equal(article.description, 'The dollar weakened.');
  assert.equal(article.summary, null);
  assert.equal(article.canonicalUrl, 'https://finance.example.com/story/1');
  assert.equal(article.language, null);
  assert.equal(article.goldRelevance, null);
  assert.equal(article.publishedAt, new Date(1765000000 * 1000).toISOString());

  const url = new URL(requestedUrl);
  assert.equal(url.searchParams.get('category'), 'forex');
  assert.equal(url.searchParams.get('token'), 'fh-key');
});

test('Finnhub signale les réponses invalides et les limites', async () => {
  const key = { apiKey: 'fh-key', timeoutMs: 1000 };

  const invalid = new FinnhubNewsProvider({
    ...key,
    fetchImpl: async () => jsonResponse({}),
  });
  assert.equal((await invalid.fetchNews()).status, 'INVALID_RESPONSE');

  const noUsable = new FinnhubNewsProvider({
    ...key,
    fetchImpl: async () => jsonResponse([{ headline: 'Sans date', id: 1, datetime: 0 }]),
  });
  assert.equal((await noUsable.fetchNews()).status, 'INVALID_RESPONSE');

  const limited = new FinnhubNewsProvider({
    ...key,
    fetchImpl: async () => jsonResponse({}, 429),
  });
  assert.equal((await limited.fetchNews()).status, 'RATE_LIMITED');
});

test('NewsService construit la pagination et masque les champs internes', async () => {
  let receivedFilters = null;
  const row = {
    ...providerArticle(),
    category: 'GOLD',
    sentiment: 'UNKNOWN',
    goldImpact: 'UNKNOWN',
    impactLevel: 'UNKNOWN',
    id: '00000000-0000-4000-8000-000000000001',
    firstSeenAt: '2026-12-05T10:00:00.000Z',
    lastSeenAt: '2026-12-05T10:00:00.000Z',
    createdAt: '2026-12-05T10:00:00.000Z',
    updatedAt: '2026-12-05T10:00:00.000Z',
  };
  const repository = {
    list: async (filters) => {
      receivedFilters = filters;
      return { rows: [row], total: 25 };
    },
    findById: async () => null,
    stats: async () => ({ total: 0 }),
  };
  const service = new NewsService(repository);

  const result = await service.list({ page: 2, pageSize: 10, sort: 'published_desc' });
  assert.equal(result.pagination.page, 2);
  assert.equal(result.pagination.total, 25);
  assert.equal(result.pagination.totalPages, 3);
  assert.equal(result.pagination.hasNext, true);
  assert.equal(result.pagination.hasPrev, true);
  assert.equal(result.data[0].canonicalUrl, undefined);
  assert.equal(result.data[0].rawMetadata, undefined);
  assert.equal(receivedFilters.page, 2);
  assert.equal(receivedFilters.pageSize, 10);

  await assert.rejects(
    () => service.list({ page: 1, pageSize: 12, from: '2026-12-06', to: '2026-12-05', sort: 'published_desc' }),
    /date de début/i,
  );
  await assert.rejects(() => service.findById('missing'), /introuvable/i);
});

test('fetchJson classifie DNS, TLS, reset, timeout et body sans exposer le secret', async () => {
  const url = 'https://api.marketaux.com/v1/news/all?api_token=secret-must-not-leak&search=gold';
  const cases = [
    ['EAI_AGAIN', 'NETWORK_DNS', 2],
    ['ERR_TLS_CERT_ALTNAME_INVALID', 'NETWORK_TLS', 1],
    ['ECONNRESET', 'NETWORK_CONNECT', 2],
  ];

  for (const [code, expected, expectedCalls] of cases) {
    let calls = 0;
    const { value, messages } = await captureWarn(() =>
      fetchJson(url, {
        timeoutMs: 1000,
        fetchImpl: async () => {
          calls += 1;
          throw networkError(code);
        },
      }),
    );

    assert.equal(value.error, expected);
    assert.equal(value.technicalCode, code);
    assert.equal(value.attempts, expectedCalls);
    assert.equal(calls, expectedCalls);
    assert.ok(value.durationMs >= 0);
    assert.equal(messages.length, 1);
    assert.match(messages[0], /^NewsFetch host=api\.marketaux\.com code=/);
    assert.doesNotMatch(messages.join('\n'), /secret-must-not-leak|api_token|search=/);
  }

  let timeoutCalls = 0;
  const timeout = await captureWarn(() =>
    fetchJson(url, {
      timeoutMs: 1000,
      fetchImpl: async () => {
        timeoutCalls += 1;
        throw networkError('ABORT_ERR', 'AbortError');
      },
    }),
  );
  assert.equal(timeout.value.error, 'TIMEOUT');
  assert.equal(timeout.value.technicalCode, 'ABORT_ERR');
  assert.equal(timeout.value.attempts, 1);
  assert.equal(timeoutCalls, 1);

  let bodyCalls = 0;
  const body = await captureWarn(() =>
    fetchJson(url, {
      timeoutMs: 1000,
      fetchImpl: async () => {
        bodyCalls += 1;
        return {
          ok: true,
          status: 200,
          text: async () => {
            throw networkError('ECONNRESET');
          },
        };
      },
    }),
  );
  assert.equal(body.value.error, 'NETWORK_BODY');
  assert.equal(body.value.technicalCode, 'ECONNRESET');
  assert.equal(body.value.attempts, 1);
  assert.equal(bodyCalls, 1);
});

test('fetchJson ne retry pas les erreurs HTTP ni le JSON invalide', async () => {
  for (const status of [401, 429, 500]) {
    let calls = 0;
    const { value, messages } = await captureWarn(() =>
      fetchJson('https://finnhub.io/api/v1/news?token=secret-must-not-leak', {
        timeoutMs: 1000,
        fetchImpl: async () => {
          calls += 1;
          return jsonResponse({}, status);
        },
      }),
    );

    assert.equal(value.status, status);
    assert.equal(value.error, undefined);
    assert.equal(value.attempts, 1);
    assert.equal(calls, 1);
    assert.equal(messages.length, 0);
  }

  let calls = 0;
  const invalid = await captureWarn(() =>
    fetchJson('https://finnhub.io/api/v1/news?token=secret-must-not-leak', {
      timeoutMs: 1000,
      fetchImpl: async () => {
        calls += 1;
        return jsonResponse('{', 200);
      },
    }),
  );
  assert.equal(invalid.value.error, 'INVALID_JSON');
  assert.equal(invalid.value.technicalCode, 'ERR_INVALID_JSON');
  assert.equal(invalid.value.attempts, 1);
  assert.equal(calls, 1);
  assert.equal(invalid.messages.length, 1);
  assert.doesNotMatch(invalid.messages.join('\n'), /token|secret-must-not-leak/);
});

test('Les providers gardent le code technique en interne et préservent le message public', async () => {
  const cases = [
    [
      'marketaux',
      () =>
        new MarketauxNewsProvider({
          apiKey: 'secret-must-not-leak',
          timeoutMs: 1000,
          fetchImpl: async () => {
            throw networkError('EAI_AGAIN');
          },
        }),
    ],
    [
      'finnhub',
      () =>
        new FinnhubNewsProvider({
          apiKey: 'secret-must-not-leak',
          timeoutMs: 1000,
          fetchImpl: async () => {
            throw networkError('EAI_AGAIN');
          },
        }),
    ],
  ];

  for (const [name, create] of cases) {
    const { value, messages } = await captureWarn(() => create().fetchNews());
    assert.equal(value.provider, name);
    assert.equal(value.status, 'ERROR');
    assert.equal(value.message, 'Fournisseur injoignable.');
    assert.equal(value.technicalCode, 'EAI_AGAIN');
    assert.equal(value.attempts, 2);
    assert.ok(value.durationMs >= 0);
    assert.doesNotMatch(messages.join('\n'), /secret-must-not-leak|api_token|token=/);
  }
});

function makeProvider(name, result) {
  return {
    name,
    configured: true,
    fetchNews: async () => result,
  };
}

function makeSyncRepository() {
  const stored = [];
  return {
    stored,
    startSyncRun: async () => 'run-id',
    finishSyncRun: async (id, result) => {
      stored.push({ id, result });
    },
    findExistingCanonical: async () => [],
    touchCanonical: async () => 0,
    upsertArticle: async () => ({ inserted: true, id: 'article-id' }),
    getLatestRun: async () => null,
    getLatestSuccessRun: async () => null,
    getProviderSuccessTimes: async () => ({}),
    getProviderCounts: async () => ({}),
  };
}

function assertPublicProviderResult(provider) {
  assert.equal('technicalCode' in provider, false);
  assert.equal('durationMs' in provider, false);
  assert.equal('attempts' in provider, false);
}

test('NewsSyncService échoue avec deux providers en erreur sans exposer les codes techniques', async () => {
  const repository = makeSyncRepository();
  const sync = new NewsSyncService(
    [
      makeProvider('marketaux', {
        provider: 'marketaux',
        configured: true,
        status: 'ERROR',
        articles: [],
        message: 'Fournisseur injoignable.',
        technicalCode: 'EAI_AGAIN',
        durationMs: 120,
        attempts: 2,
      }),
      makeProvider('finnhub', {
        provider: 'finnhub',
        configured: true,
        status: 'ERROR',
        articles: [],
        message: 'Fournisseur injoignable.',
        technicalCode: 'ECONNRESET',
        durationMs: 98,
        attempts: 2,
      }),
    ],
    repository,
    new NewsClassifier(),
    { run: async () => undefined },
  );

  const result = await sync.runSync('MANUAL');
  assert.equal(result.status, 'FAILED');
  assert.equal(result.message, 'Aucun fournisseur n’a pu être interrogé.');
  assert.deepEqual(result.providers.map((provider) => provider.status), ['ERROR', 'ERROR']);
  for (const provider of result.providers) assertPublicProviderResult(provider);
  assert.doesNotMatch(JSON.stringify(result), /EAI_AGAIN|ECONNRESET/);
  assert.equal(repository.stored.length, 1);
  assert.equal(repository.stored[0].result.providers[0].technicalCode, 'EAI_AGAIN');
  assert.equal(repository.stored[0].result.providers[1].technicalCode, 'ECONNRESET');
});

test('NewsSyncService signale PARTIAL avec un provider SUCCESS et masque les détails internes', async () => {
  const repository = makeSyncRepository();
  const sync = new NewsSyncService(
    [
      makeProvider('finnhub', {
        provider: 'finnhub',
        configured: true,
        status: 'SUCCESS',
        articles: [providerArticle({ provider: 'finnhub', externalId: 'success-1' })],
        httpStatus: 200,
        attempts: 1,
        durationMs: 64,
      }),
      makeProvider('marketaux', {
        provider: 'marketaux',
        configured: true,
        status: 'ERROR',
        articles: [],
        message: 'Fournisseur injoignable.',
        technicalCode: 'EAI_AGAIN',
        attempts: 2,
        durationMs: 180,
      }),
    ],
    repository,
    new NewsClassifier(),
    { run: async () => undefined },
  );

  const result = await sync.runSync('MANUAL');
  assert.equal(result.status, 'PARTIAL');
  assert.match(result.message, /Synchronisation partielle/);
  assert.deepEqual(result.providers.map((provider) => provider.status), ['SUCCESS', 'ERROR']);
  for (const provider of result.providers) assertPublicProviderResult(provider);
  assert.doesNotMatch(JSON.stringify(result), /EAI_AGAIN/);
  assert.equal(repository.stored[0].result.providers[1].technicalCode, 'EAI_AGAIN');
});

test('NewsSyncService remplace une erreur brute de provider par un message générique', async () => {
  const repository = makeSyncRepository();
  const provider = {
    name: 'marketaux',
    configured: true,
    fetchNews: async () => {
      throw new Error('token=secret-must-not-leak');
    },
  };
  const sync = new NewsSyncService([provider], repository, new NewsClassifier(), {
    run: async () => undefined,
  });

  const result = await sync.runSync('MANUAL');
  assert.equal(result.status, 'FAILED');
  assert.equal(result.providers[0].message, 'Erreur interne du fournisseur.');
  assert.doesNotMatch(JSON.stringify(result), /secret-must-not-leak/);
  assert.equal(repository.stored[0].result.providers[0].technicalCode, 'ERR_PROVIDER_THROW');
});

test('NewsSyncService getStatus n’expose pas les codes techniques persistés', async () => {
  const base = makeSyncRepository();
  const repository = {
    ...base,
    getLatestRun: async () => ({
      id: 'run-id',
      triggerSource: 'STARTUP',
      status: 'FAILED',
      startedAt: new Date('2026-12-20T18:43:38.000Z'),
      finishedAt: new Date('2026-12-20T18:43:44.000Z'),
      durationMs: 5055,
      providers: [
        {
          provider: 'marketaux',
          configured: true,
          status: 'ERROR',
          fetched: 0,
          inserted: 0,
          updated: 0,
          duplicates: 0,
          errors: 0,
          message: 'Fournisseur injoignable.',
          technicalCode: 'EAI_AGAIN',
          attempts: 2,
          durationMs: 5055,
        },
      ],
      articlesFetched: 0,
      articlesInserted: 0,
      articlesUpdated: 0,
      duplicatesSkipped: 0,
      errorMessage: 'Aucun fournisseur n’a pu être interrogé.',
    }),
  };
  const sync = new NewsSyncService(
    [
      makeProvider('marketaux', {
        provider: 'marketaux',
        configured: true,
        status: 'ERROR',
        articles: [],
        message: 'Fournisseur injoignable.',
      }),
    ],
    repository,
    new NewsClassifier(),
    { run: async () => undefined },
  );

  const status = await sync.getStatus();
  assert.equal(status.providers[0].message, 'Fournisseur injoignable.');
  assert.doesNotMatch(JSON.stringify(status), /EAI_AGAIN|technicalCode|attempts/);
});

function dnsError(code) {
  const error = new Error('secret-must-not-leak');
  error.code = code;
  return error;
}

function dnsResult(hostname, overrides = {}) {
  return {
    hostname,
    ok: true,
    attempts: 2,
    consecutiveSuccesses: 2,
    code: null,
    durationMs: 12,
    ...overrides,
  };
}

function makeDnsProvider(name, hostname, configured) {
  return {
    name,
    hostname,
    configured,
    fetchNews: async () => ({
      provider: name,
      configured,
      status: 'SKIPPED',
      articles: [],
    }),
  };
}

class TestWarmupService extends NewsDnsWarmupService {
  constructor(providers, preflightImpl) {
    super(providers);
    this.preflightImpl = preflightImpl;
  }

  async preflight(hostname) {
    return this.preflightImpl(hostname);
  }
}

test('preflightDns tolère un EAI_AGAIN isolé puis exige deux succès consécutifs', async () => {
  let calls = 0;
  let clock = 0;
  const result = await preflightDns('api.marketaux.com', {
    lookup: async () => {
      calls += 1;
      if (calls === 1) throw dnsError('EAI_AGAIN');
    },
    delay: async () => undefined,
    now: () => (clock += 10),
  });

  assert.equal(calls, 3);
  assert.equal(result.ok, true);
  assert.equal(result.attempts, 3);
  assert.equal(result.consecutiveSuccesses, 2);
  assert.equal(result.code, null);
  assert.doesNotMatch(JSON.stringify(result), /secret-must-not-leak|EAI_AGAIN/);
});

test('preflightDns réussit après deux succès immédiats sans attempt supplémentaire', async () => {
  let calls = 0;
  const result = await preflightDns('finnhub.io', {
    lookup: async () => {
      calls += 1;
    },
    delay: async () => undefined,
  });

  assert.equal(calls, 2);
  assert.equal(result.ok, true);
  assert.equal(result.attempts, 2);
  assert.equal(result.consecutiveSuccesses, 2);
  assert.equal(result.code, null);
});

test('preflightDns échoue après épuisement des tentatives sur EAI_AGAIN répétés', async () => {
  let calls = 0;
  const result = await preflightDns('api.marketaux.com', {
    lookup: async () => {
      calls += 1;
      throw dnsError('EAI_AGAIN');
    },
    maxAttempts: 4,
    delay: async () => undefined,
  });

  assert.equal(calls, 4);
  assert.equal(result.ok, false);
  assert.equal(result.attempts, 4);
  assert.equal(result.consecutiveSuccesses, 0);
  assert.equal(result.code, 'EAI_AGAIN');
  assert.doesNotMatch(JSON.stringify(result), /secret-must-not-leak/);
});

test('preflightDns échoue immédiatement sur ENOTFOUND permanent', async () => {
  let calls = 0;
  const result = await preflightDns('api.marketaux.com', {
    lookup: async () => {
      calls += 1;
      throw dnsError('ENOTFOUND');
    },
    delay: async () => undefined,
  });

  assert.equal(calls, 1);
  assert.equal(result.ok, false);
  assert.equal(result.attempts, 1);
  assert.equal(result.consecutiveSuccesses, 0);
  assert.equal(result.code, 'ENOTFOUND');
  assert.doesNotMatch(JSON.stringify(result), /secret-must-not-leak/);
});

test('les providers exposent uniquement leur hostname DNS public', () => {
  const marketaux = new MarketauxNewsProvider({ timeoutMs: 8000 });
  const finnhub = new FinnhubNewsProvider({ timeoutMs: 8000 });

  assert.equal(marketaux.hostname, 'api.marketaux.com');
  assert.equal(finnhub.hostname, 'finnhub.io');
  assert.equal(marketaux.configured, false);
  assert.equal(finnhub.configured, false);
});

test('DnsWarmup ignore les providers non configurés et n’appelle pas fetchNews', async () => {
  const calls = [];
  let newsCalls = 0;
  const unconfigured = makeDnsProvider('marketaux', 'api.marketaux.com', false);
  unconfigured.fetchNews = async () => {
    newsCalls += 1;
    return { provider: 'marketaux', configured: false, status: 'SKIPPED', articles: [] };
  };
  const configured = makeDnsProvider('finnhub', 'finnhub.io', true);
  const service = new TestWarmupService([unconfigured, configured], async (hostname) => {
    calls.push(hostname);
    return dnsResult(hostname);
  });

  const results = await service.warmup();

  assert.deepEqual(calls, ['finnhub.io']);
  assert.equal(newsCalls, 0);
  assert.equal(results.length, 1);
  assert.equal(results[0].provider, 'finnhub');
  assert.equal(results[0].hostname, 'finnhub.io');
});

test('DnsWarmup est non bloquant au démarrage et logge uniquement hostname, résultat et durée', async () => {
  let resolveLookup;
  const pending = new Promise((resolve) => {
    resolveLookup = resolve;
  });
  const service = new TestWarmupService(
    [makeDnsProvider('finnhub', 'finnhub.io', true)],
    async () => pending,
  );

  const { messages } = await captureLog(async () => {
    const started = process.hrtime.bigint();
    service.onModuleInit();
    const elapsedMs = Number(process.hrtime.bigint() - started) / 1_000_000;
    assert.ok(elapsedMs < 50, `onModuleInit bloqué pendant ${elapsedMs} ms`);
    resolveLookup(dnsResult('finnhub.io', { code: 'EAI_AGAIN' }));
    await new Promise((resolve) => setImmediate(resolve));
  });

  assert.equal(messages.length, 1);
  assert.match(messages[0], /^DnsWarmup host=finnhub\.io result=OK durationMs=\d+$/);
  assert.doesNotMatch(messages.join('\n'), /secret-must-not-leak|https?:\/\/|apiKey|token|stack|EAI_AGAIN/);
});

test('DnsWarmup ne propage aucun champ sensible dans son résultat', async () => {
  const service = new TestWarmupService(
    [makeDnsProvider('marketaux', 'api.marketaux.com', true)],
    async (hostname) =>
      dnsResult(hostname, {
        message: 'secret-must-not-leak',
        stack: 'secret-must-not-leak',
        token: 'secret-must-not-leak',
      }),
  );

  const { value } = await captureLog(async () => service.warmup());

  assert.deepEqual(Object.keys(value[0]).sort(), [
    'attempts',
    'code',
    'consecutiveSuccesses',
    'durationMs',
    'hostname',
    'ok',
    'provider',
  ]);
  assert.doesNotMatch(JSON.stringify(value), /secret-must-not-leak/);
});

test('DnsWarmup ne déclenche ni HTTP ni NewsSync', async () => {
  let syncCalls = 0;
  let fetchCalls = 0;
  const originalSync = NewsSyncService.prototype.runSync;
  const originalFetch = globalThis.fetch;
  NewsSyncService.prototype.runSync = async () => {
    syncCalls += 1;
    throw new Error('sync must not run');
  };
  globalThis.fetch = async () => {
    fetchCalls += 1;
    throw new Error('http must not run');
  };

  try {
    const service = new TestWarmupService(
      [makeDnsProvider('finnhub', 'finnhub.io', true)],
      async (hostname) => dnsResult(hostname),
    );
    const { value } = await captureLog(async () => service.warmup());
    assert.equal(value.length, 1);
    assert.equal(syncCalls, 0);
    assert.equal(fetchCalls, 0);
  } finally {
    NewsSyncService.prototype.runSync = originalSync;
    globalThis.fetch = originalFetch;
  }
});
