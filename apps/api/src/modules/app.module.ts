import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { HealthController } from './health.controller';
import { MetricsController } from './metrics.controller';
import { AuthModule } from './auth/auth.module';
import { FundamentalAnalysisModule } from './fundamental-analysis/fundamental-analysis.module';
import { MarketPriceModule } from './market-price/market-price.module';
import { NewsModule } from './news/news.module';
import { PredictionsModule } from './predictions/predictions.module';

@Module({
  imports: [
    DatabaseModule,
    AuthModule,
    NewsModule,
    MarketPriceModule,
    FundamentalAnalysisModule,
    PredictionsModule,
  ],
  controllers: [HealthController, MetricsController],
})
export class AppModule {}
