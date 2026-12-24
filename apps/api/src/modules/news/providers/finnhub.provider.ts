import type { NewsProviderName, ProviderArticle } from '../types/news.types';
import { canonicalizeUrl, hashExternalId, safeExternalUrl, toIsoOrNull } from '../news.utils';
import { fetchJson, type JsonFetchResult } from './http';
import type { FetchLike, NewsProvider, ProviderFetchResult } from './news-provider.interface';

const FINNHUB_URL = 'https://finnhub.io/api/v1/news';
const FINNHUB_HOSTNAME = new URL(FINNHUB_URL).hostname;

type FinnhubOptions = {
  apiKey?: string;
  timeoutMs: number;
  fetchImpl?: FetchLike;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

function technicalFields(result: JsonFetchResult) {
  return {
    technicalCode: result.technicalCode,
    durationMs: result.durationMs,
    attempts: result.attempts,
  };
}

function unixSecondsToIso(value: unknown): string | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null;
  return toIsoOrNull(new Date(value * 1000));
}

export class FinnhubNewsProvider implements NewsProvider {
  readonly name: NewsProviderName = 'finnhub';
  readonly hostname: string = FINNHUB_HOSTNAME;
  readonly configured: boolean;
  private readonly apiKey: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: FetchLike;

  constructor(options: FinnhubOptions) {
    this.apiKey = (options.apiKey ?? '').trim();
    this.configured = this.apiKey.length > 0;
    this.timeoutMs = options.timeoutMs;
    this.fetchImpl = options.fetchImpl ?? ((url, init) => globalThis.fetch(url, init as RequestInit) as never);
  }

  async fetchNews(): Promise<ProviderFetchResult> {
    if (!this.configured) {
      return {
        provider: this.name,
        configured: false,
        status: 'SKIPPED',
        articles: [],
        message: 'FINNHUB_API_KEY non configurée.',
      };
    }

    const params = new URLSearchParams({ category: 'forex', token: this.apiKey });
    const result = await fetchJson(`${FINNHUB_URL}?${params.toString()}`, {
      timeoutMs: this.timeoutMs,
      fetchImpl: this.fetchImpl,
    });

    if (result.error === 'TIMEOUT') {
      return {
        provider: this.name,
        configured: true,
        status: 'TIMEOUT',
        articles: [],
        message: 'Délai dépassé.',
        ...technicalFields(result),
      };
    }
    if (result.error?.startsWith('NETWORK_') || result.error === 'INVALID_CONFIG') {
      return {
        provider: this.name,
        configured: true,
        status: 'ERROR',
        articles: [],
        message: 'Fournisseur injoignable.',
        ...technicalFields(result),
      };
    }
    if (result.error === 'INVALID_JSON') {
      return {
        provider: this.name,
        configured: true,
        status: 'INVALID_RESPONSE',
        articles: [],
        httpStatus: result.status,
        ...technicalFields(result),
      };
    }
    if (result.status === 429) {
      return { provider: this.name, configured: true, status: 'RATE_LIMITED', articles: [], httpStatus: 429, ...technicalFields(result) };
    }
    if (result.status === 401 || result.status === 403) {
      return { provider: this.name, configured: true, status: 'ERROR', articles: [], httpStatus: result.status, message: 'Clé API refusée par Finnhub.', ...technicalFields(result) };
    }
    if (!result.ok) {
      return { provider: this.name, configured: true, status: 'ERROR', articles: [], httpStatus: result.status, ...technicalFields(result) };
    }
    if (!Array.isArray(result.data)) {
      return { provider: this.name, configured: true, status: 'INVALID_RESPONSE', articles: [], httpStatus: result.status, ...technicalFields(result) };
    }

    const data = result.data;
    const articles: ProviderArticle[] = [];
    for (const raw of data) {
      const item = asRecord(raw);
      if (!item) continue;

      const title = asText(item.headline);
      const publishedAt = unixSecondsToIso(item.datetime);
      if (!title || !publishedAt) continue;

      const sourceUrl = safeExternalUrl(asText(item.url));
      const canonicalUrl = canonicalizeUrl(sourceUrl);
      const providerId = typeof item.id === 'number' || (typeof item.id === 'string' && item.id.trim() !== '')
        ? String(item.id).trim()
        : null;
      const externalId = providerId ?? (canonicalUrl ? hashExternalId('url', canonicalUrl) : null);
      if (!externalId) continue;

      const summary = asText(item.summary);

      articles.push({
        provider: this.name,
        externalId,
        title,
        description: summary,
        summary: null,
        sourceName: asText(item.source),
        sourceUrl,
        canonicalUrl,
        imageUrl: safeExternalUrl(asText(item.image)),
        language: null,
        publishedAt,
        goldRelevance: null,
        rawMetadata: item,
      });
    }

    if (data.length > 0 && articles.length === 0) {
      return {
        provider: this.name,
        configured: true,
        status: 'INVALID_RESPONSE',
        articles: [],
        httpStatus: result.status,
        message: 'Réponse Finnhub sans article exploitable.',
        ...technicalFields(result),
      };
    }

    return {
      provider: this.name,
      configured: true,
      status: 'SUCCESS',
      articles,
      httpStatus: result.status,
      message: data.length > articles.length ? `${data.length - articles.length} article(s) ignoré(s) pour données incomplètes.` : undefined,
      ...technicalFields(result),
    };
  }
}
