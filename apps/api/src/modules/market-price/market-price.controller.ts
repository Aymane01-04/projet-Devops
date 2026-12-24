import { Controller, Get, Header } from '@nestjs/common';
import { MarketPriceService } from './market-price.service';

@Controller('market-price')
export class MarketPriceController {
  constructor(private readonly marketPrice: MarketPriceService) {}

  @Get('xauusd')
  @Header('Cache-Control', 'no-store')
  xauUsd() {
    return this.marketPrice.getXauUsd();
  }
}
