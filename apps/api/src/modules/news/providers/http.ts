import { Logger } from '@nestjs/common';
import type { FetchLike } from './news-provider.interface';

export type JsonFetchErrorCode =
  | 'TIMEOUT'
  | 'NETWORK_DNS'
  | 'NETWORK_TLS'
  | 'NETWORK_CONNECT'
  | 'NETWORK_BODY'
  | 'INVALID_JSON'
  | 'INVALID_CONFIG';

export type JsonFetchResult = {
  status: number;
  ok: boolean;
  data: unknown;
  error?: JsonFetchErrorCode;
  technicalCode?: string;
  durationMs: number;
  attempts: number;
};

type ClassifiedError = {
  error: JsonFetchErrorCode;
  technicalCode: string;
};

const logger = new Logger('NewsFetch');
const MAX_ATTEMPTS = 2;
const RETRY_BACKOFF_MS = 150;
const UNKNOWN_CODE = 'ERR_UNKNOWN';

const DNS_CODES = new Set([
  'EAI_AGAIN',
  'EAI_FAIL',
  'EAI_NONAME',
  'EAI_NODATA',
  'ENODATA',
  'ENOTFOUND',
  'EAI_ADDRFAMILY',
  'EAI_SERVICE',
  'EAI_SOCKTYPE',
  'EAI_BADFLAGS',
  'EAI_OVERFLOW',
  'EAI_MEMORY',
  'EAI_SYSTEM',
]);

const TLS_CODES = new Set([
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'ERR_TLS_CERT',
  'ERR_TLS_REQUIRED_SERVER_NAME',
  'ERR_TLS_DH_PARAM_SIZE',
  'ERR_TLS_INVALID_CONTEXT',
  'ERR_CLIENT_CERT_REQUIRED',
  'ERR_SSL_PROTOCOL_ERROR',
  'ERR_SSL_WRONG_VERSION_NUMBER',
  'ERR_SSL_SSLV3_ALERT_HANDSHAKE_FAILURE',
  'ERR_SSL_TLSV1_ALERT_PROTOCOL_VERSION',
  'ERR_SSL_ALERT_PROTOCOL_VERSION',
  'CERT_HAS_EXPIRED',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_GET_ISSUER_CERT',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
]);

const CONNECT_CODES = new Set([
  'ECONNRESET',
  'ECONNREFUSED',
  'ECONNABORTED',
  'EHOSTUNREACH',
  'EHOSTDOWN',
  'ENETUNREACH',
  'ENETDOWN',
  'ENOTCONN',
  'EADDRNOTAVAIL',
  'EPIPE',
  'ESOCKET',
  'ETIMEDOUT',
  'ERR_NETWORK',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
  'UND_ERR_SOCKET',
  'UND_ERR_DESTROYED',
  'ERR_STREAM_PREMATURE_CLOSE',
  'ERR_STREAM_DESTROYED',
  'ERR_SOCKET_CLOSED',
  'ERR_SOCKET_CLOSED_BEFORE_CONNECTION',
]);

const CONFIG_CODES = new Set([
  'ERR_INVALID_URL',
  'ERR_INVALID_PROTOCOL',
  'ERR_UNESCAPED_CHARACTERS',
  'ERR_INVALID_ARG_VALUE',
  'ERR_INVALID_ARG_TYPE',
  'ERR_INVALID_CHAR',
]);

const RETRYABLE_ERRORS = new Set<JsonFetchErrorCode>(['NETWORK_DNS', 'NETWORK_CONNECT']);

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

function errorName(error: unknown): string {
  const source = asRecord(error);
  return typeof source?.name === 'string' ? source.name : '';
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

function hostnameOf(url: string): string {
  try {
    const hostname = new URL(url).hostname;
    return /^[a-z0-9.-]{1,253}$/i.test(hostname) ? hostname : 'unknown';
  } catch {
    return 'unknown';
  }
}

function classifyFetchError(error: unknown, aborted: boolean): ClassifiedError {
  if (aborted || errorName(error) === 'AbortError') {
    return { error: 'TIMEOUT', technicalCode: 'ABORT_ERR' };
  }
  const code = safeCode(error);
  if (CONFIG_CODES.has(code)) return { error: 'INVALID_CONFIG', technicalCode: code };
  if (DNS_CODES.has(code)) return { error: 'NETWORK_DNS', technicalCode: code };
  if (TLS_CODES.has(code)) return { error: 'NETWORK_TLS', technicalCode: code };
  return { error: 'NETWORK_CONNECT', technicalCode: code };
}

function classifyBodyError(error: unknown, aborted: boolean): ClassifiedError {
  if (aborted || errorName(error) === 'AbortError') {
    return { error: 'TIMEOUT', technicalCode: 'ABORT_ERR' };
  }
  return { error: 'NETWORK_BODY', technicalCode: safeCode(error) };
}

function failureResult(
  classified: ClassifiedError,
  startedAt: number,
  attempts: number,
): JsonFetchResult {
  return {
    status: 0,
    ok: false,
    data: null,
    error: classified.error,
    technicalCode: classified.technicalCode,
    durationMs: Math.max(0, Math.round(performance.now() - startedAt)),
    attempts,
  };
}

function logFailure(hostname: string, result: JsonFetchResult): void {
  logger.warn(
    `NewsFetch host=${hostname} code=${result.technicalCode ?? result.error ?? UNKNOWN_CODE} durationMs=${result.durationMs}`,
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchJson(
  url: string,
  options: { timeoutMs: number; fetchImpl: FetchLike },
): Promise<JsonFetchResult> {
  const hostname = hostnameOf(url);
  const startedAt = performance.now();
  const finalize = (result: JsonFetchResult): JsonFetchResult => {
    if (result.error) logFailure(hostname, result);
    return result;
  };

  if (!Number.isFinite(options.timeoutMs) || options.timeoutMs <= 0) {
    return finalize(
      failureResult({ error: 'INVALID_CONFIG', technicalCode: 'ERR_INVALID_TIMEOUT' }, startedAt, 0),
    );
  }

  let attempts = 0;
  let lastResult: JsonFetchResult | null = null;

  while (attempts < MAX_ATTEMPTS) {
    attempts += 1;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs);
    let shouldRetry = false;

    try {
      const response = await options.fetchImpl(url, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });

      let text: string;
      try {
        text = await response.text();
      } catch (error) {
        return finalize(failureResult(classifyBodyError(error, controller.signal.aborted), startedAt, attempts));
      }

      const durationMs = Math.max(0, Math.round(performance.now() - startedAt));
      if (!response.ok) {
        return { status: response.status, ok: false, data: null, durationMs, attempts };
      }

      try {
        return {
          status: response.status,
          ok: true,
          data: text ? JSON.parse(text) : null,
          durationMs,
          attempts,
        };
      } catch {
        return finalize(
          failureResult({ error: 'INVALID_JSON', technicalCode: 'ERR_INVALID_JSON' }, startedAt, attempts),
        );
      }
    } catch (error) {
      const classified = classifyFetchError(error, controller.signal.aborted);
      lastResult = failureResult(classified, startedAt, attempts);
      shouldRetry = RETRYABLE_ERRORS.has(classified.error) && attempts < MAX_ATTEMPTS;
      if (!shouldRetry) break;
    } finally {
      clearTimeout(timer);
    }

    if (shouldRetry) await sleep(RETRY_BACKOFF_MS);
  }

  return finalize(lastResult ?? failureResult({ error: 'NETWORK_CONNECT', technicalCode: UNKNOWN_CODE }, startedAt, attempts));
}

export function defaultFetch(): FetchLike {
  return (url, init) => globalThis.fetch(url, init as RequestInit) as unknown as ReturnType<FetchLike>;
}
