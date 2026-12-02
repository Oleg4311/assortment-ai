import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { memoryStorage } from 'multer';
import { FxService } from './fx.service';
import { ObservationsService } from './observations.service';
import { buildDefaultRegistry } from './sources';

const MAX_UPLOAD = Number(process.env.CSV_MAX_BYTES ?? 1_048_576);

@ApiTags('market')
@Controller()
export class MarketController {
  private readonly registry = buildDefaultRegistry();

  constructor(
    private readonly fx: FxService,
    private readonly observations: ObservationsService,
  ) {}

  @Get('market/sources')
  @ApiOperation({ summary: 'Реестр источников рыночных данных и их статус' })
  sources() {
    return this.registry.list();
  }

  @Get('market/fx')
  @ApiOperation({ summary: 'Актуальные курсы валют' })
  rates() {
    return this.fx.listLatest();
  }

  @Get('market/fx/:currency/history')
  fxHistory(@Param('currency') currency: string) {
    return this.fx.history(currency.toUpperCase());
  }

  @Post('market/fx/sync')
  @HttpCode(200)
  @ApiOperation({ summary: 'Загрузить официальные курсы ЦБ РФ' })
  sync() {
    return this.fx.syncFromCbr();
  }

  @Put('market/fx/manual')
  @ApiOperation({ summary: 'Ввести курс вручную (помечается как «Ручной ввод»)' })
  manual(@Body() body: unknown) {
    return this.fx.setManual(body);
  }

  @Post('market/price-list')
  @HttpCode(200)
  @ApiOperation({ summary: 'Импорт прайс-листа поставщика (CSV). ?dryRun=true — только проверка' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: MAX_UPLOAD, files: 1 } }))
  priceList(@UploadedFile() file: Express.Multer.File | undefined, @Query('dryRun') dryRun?: string) {
    return this.observations.importPriceList(file, dryRun === 'true');
  }

  @Get('products/:id/observations')
  list(@Param('id', ParseIntPipe) id: number) {
    return this.observations.list(id);
  }

  @Post('products/:id/observations')
  @ApiOperation({ summary: 'Добавить цену поставщика или конкурента со ссылкой на источник' })
  create(@Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    return this.observations.create(id, body);
  }

  @Delete('products/:id/observations/:obsId')
  @HttpCode(204)
  async remove(@Param('id', ParseIntPipe) id: number, @Param('obsId', ParseIntPipe) obsId: number) {
    await this.observations.remove(id, obsId);
  }

  @Get('products/:id/market')
  @ApiOperation({ summary: 'Сравнение с конкурентами и изменения цен' })
  market(@Param('id', ParseIntPipe) id: number) {
    return this.observations.marketView(id);
  }
}
