import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import type { NewsProviderName } from './types/news.types';
import { preflightDns, type DnsPreflightResult } from './providers/dns-preflight';
import { NEWS_PROVIDERS, type NewsProvider } from './providers/news-provider.interface';

export type DnsWarmupResult = DnsPreflightResult & {
  provider: NewsProviderName;
};

@Injectable()
export class NewsDnsWarmupService implements OnModuleInit {
  private readonly logger = new Logger('NewsDnsWarmup');

  constructor(@Inject(NEWS_PROVIDERS) private readonly providers: NewsProvider[]) {}

  onModuleInit(): void {
    void this.warmup().catch(() => undefined);
  }

  async warmup(): Promise<DnsWarmupResult[]> {
    return Promise.all(
      this.providers
        .filter((provider) => provider.configured)
        .map(async (provider) => {
          const result = await this.preflight(provider.hostname);
          this.logger.log(
            `DnsWarmup host=${provider.hostname} result=${result.ok ? 'OK' : 'FAIL'} durationMs=${result.durationMs}`,
          );
          return {
            provider: provider.name,
            hostname: result.hostname,
            ok: result.ok,
            attempts: result.attempts,
            consecutiveSuccesses: result.consecutiveSuccesses,
            code: result.code,
            durationMs: result.durationMs,
          };
        }),
    );
  }

  protected preflight(hostname: string): Promise<DnsPreflightResult> {
    return preflightDns(hostname);
  }
}
