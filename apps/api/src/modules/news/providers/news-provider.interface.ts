import type { NewsProviderName, ProviderArticle, ProviderFetchStatus } from '../types/news.types';

export const NEWS_PROVIDERS = 'NEWS_PROVIDERS';

export type FetchResponse = {
  ok: boolean;
  status: number;
  text(): Promise<string>;
  headers?: { get(name: string): string | null };
};

export type FetchLike = (
  url: string,
  init?: { signal?: AbortSignal; headers?: Record<string, string> },
) => Promise<FetchResponse>;

export type ProviderFetchResult = {
  provider: NewsProviderName;
  configured: boolean;
  status: ProviderFetchStatus;
  articles: ProviderArticle[];
  httpStatus?: number;
  message?: string;
  technicalCode?: string;
  durationMs?: number;
  attempts?: number;
};

export interface NewsProvider {
  readonly name: NewsProviderName;
  readonly hostname: string;
  readonly configured: boolean;
  fetchNews(): Promise<ProviderFetchResult>;
}
