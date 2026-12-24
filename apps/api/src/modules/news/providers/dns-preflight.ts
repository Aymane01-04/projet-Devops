import { promises as dns } from 'node:dns';

export type DnsPreflightCode = 'EAI_AGAIN' | 'ENOTFOUND' | 'ETIMEOUT' | 'ESERVFAIL' | 'UNKNOWN';

export type DnsPreflightResult = {
  hostname: string;
  ok: boolean;
  attempts: number;
  consecutiveSuccesses: number;
  code: DnsPreflightCode | null;
  durationMs: number;
};

export type DnsLookup = (hostname: string) => Promise<unknown>;

export type DnsPreflightOptions = {
  maxAttempts?: number;
  requiredConsecutiveSuccesses?: number;
  delayMs?: number;
  lookup?: DnsLookup;
  now?: () => number;
  delay?: (ms: number) => Promise<void>;
};

const RETRYABLE_CODES = new Set<DnsPreflightCode>(['EAI_AGAIN']);
const KNOWN_CODES = new Set<DnsPreflightCode>([
  'EAI_AGAIN',
  'ENOTFOUND',
  'ETIMEOUT',
  'ESERVFAIL',
  'UNKNOWN',
]);

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

function normalizeCode(error: unknown): DnsPreflightCode {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code: unknown }).code)
      : '';
  if (KNOWN_CODES.has(code as DnsPreflightCode)) return code as DnsPreflightCode;
  return 'UNKNOWN';
}

function defaultLookup(hostname: string): Promise<unknown> {
  return dns.lookup(hostname, { all: false });
}

function defaultDelay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Préflight DNS borné, sans HTTP, sans clé API et sans synchronisation.
 *
 * Logique :
 * - une résolution réussie ne compte que si elle suit immédiatement une autre résolution réussie ;
 * - deux succès consécutifs sont requis par hostname ;
 * - seul EAI_AGAIN est toléré : il réinitialise le compteur de succès consécutifs ;
 * - ENOTFOUND, ETIMEOUT, ESERVFAIL et les erreurs inconnues échouent immédiatement ;
 * - la boucle s'arrête après maxAttempts (5 par défaut), même si les échecs sont uniquement EAI_AGAIN ;
 * - le résultat ne contient que des codes sanitized, jamais le message d'erreur brut.
 */
export async function preflightDns(
  hostname: string,
  options: DnsPreflightOptions = {},
): Promise<DnsPreflightResult> {
  const maxAttempts = clampInt(options.maxAttempts ?? 5, 2, 20);
  const requiredSuccesses = clampInt(
    options.requiredConsecutiveSuccesses ?? 2,
    1,
    maxAttempts,
  );
  const delayMs = clampInt(options.delayMs ?? 25, 0, 1000);
  const lookup = options.lookup ?? defaultLookup;
  const now = options.now ?? (() => performance.now());
  const delay = options.delay ?? defaultDelay;
  const startedAt = now();

  let attempts = 0;
  let consecutiveSuccesses = 0;
  let firstFailureCode: DnsPreflightCode | null = null;

  const result = (ok: boolean, code: DnsPreflightCode | null): DnsPreflightResult => ({
    hostname,
    ok,
    attempts,
    consecutiveSuccesses,
    code,
    durationMs: Math.max(0, Math.round(now() - startedAt)),
  });

  while (attempts < maxAttempts) {
    attempts += 1;
    try {
      await lookup(hostname);
      consecutiveSuccesses += 1;
    } catch (error) {
      const code = normalizeCode(error);
      consecutiveSuccesses = 0;
      if (firstFailureCode === null) firstFailureCode = code;
      if (!RETRYABLE_CODES.has(code)) return result(false, code);
    }

    if (consecutiveSuccesses >= requiredSuccesses) return result(true, null);
    if (attempts < maxAttempts) await delay(delayMs);
  }

  return result(false, firstFailureCode ?? 'EAI_AGAIN');
}
