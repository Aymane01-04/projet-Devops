import { Module } from '@nestjs/common';
import { readIntEnv } from './market-price.config';
import { MarketPriceController } from './market-price.controller';
import { MarketPriceService } from './market-price.service';
import { XausGoldPriceProvider } from './providers/xaus-gold-price.provider';

@Module({
  controllers: [MarketPriceController],
  providers: [
    {
      provide: XausGoldPriceProvider,
      useFactory: () =>
        new XausGoldPriceProvider({
          timeoutMs: readIntEnv('MARKET_PRICE_TIMEOUT_MS', 8000, 1000, 30000),
        }),
    },
    MarketPriceService,
  ],
})
export class MarketPriceModule {}
