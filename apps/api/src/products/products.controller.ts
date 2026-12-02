import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { memoryStorage } from 'multer';
import { CsvImportService } from './csv-import.service';
import { ProductsService } from './products.service';

const MAX_UPLOAD = Number(process.env.CSV_MAX_BYTES ?? 1_048_576);

@ApiTags('products')
@Controller('products')
export class ProductsController {
  constructor(
    private readonly products: ProductsService,
    private readonly csv: CsvImportService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Список товаров: поиск, фильтры, сортировка, пагинация' })
  list(@Query() query: unknown) {
    return this.products.list(query);
  }

  @Get('categories')
  categories() {
    return this.products.categories();
  }

  @Get('export.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="products.csv"')
  @ApiOperation({ summary: 'Экспорт каталога в CSV (с защитой от формул)' })
  exportCsv() {
    return this.products.exportCsv();
  }

  @Post('import')
  @HttpCode(200)
  @ApiOperation({ summary: 'Импорт CSV. ?dryRun=true — проверка без сохранения' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: MAX_UPLOAD, files: 1 } }))
  import(@UploadedFile() file: Express.Multer.File | undefined, @Query('dryRun') dryRun?: string) {
    return this.csv.import(file, dryRun === 'true');
  }

  @Get(':id')
  get(@Param('id', ParseIntPipe) id: number) {
    return this.products.get(id);
  }

  @Get(':id/scenario')
  @ApiOperation({ summary: 'Сценарий при заданном пользователем количестве (не прогноз спроса)' })
  scenario(@Param('id', ParseIntPipe) id: number, @Query() query: unknown) {
    return this.products.scenario(id, query);
  }

  @Post()
  create(@Body() body: unknown) {
    return this.products.create(body);
  }

  @Patch(':id')
  update(@Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    return this.products.update(id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id', ParseIntPipe) id: number) {
    await this.products.remove(id);
  }
}
