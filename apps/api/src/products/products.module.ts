import { Module } from '@nestjs/common';
import { MarketModule } from '../market/market.module';
import { CsvImportService } from './csv-import.service';
import { ProductsController } from './products.controller';
import { ProductsService } from './products.service';

@Module({
  imports: [MarketModule],
  controllers: [ProductsController],
  providers: [ProductsService, CsvImportService],
  exports: [ProductsService],
})
export class ProductsModule {}
