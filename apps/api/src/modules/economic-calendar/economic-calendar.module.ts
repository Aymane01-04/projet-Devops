import { Module } from '@nestjs/common';
import { EconomicCalendarRepository } from './economic-calendar.repository';

@Module({
  providers: [EconomicCalendarRepository],
  exports: [EconomicCalendarRepository],
})
export class EconomicCalendarModule {}
