import { Module } from '@nestjs/common';
import { EconomicsService } from '../finance/economics.service';
import { FxService } from './fx.service';
import { MarketController } from './market.controller';
import { ObservationsService } from './observations.service';

@Module({
  controllers: [MarketController],
  providers: [FxService, ObservationsService, EconomicsService],
  exports: [FxService, ObservationsService, EconomicsService],
})
export class MarketModule {}
