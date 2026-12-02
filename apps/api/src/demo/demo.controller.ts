import { Controller, Delete, HttpCode, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { DemoService } from './demo.service';

@ApiTags('demo')
@Controller('demo')
export class DemoController {
  constructor(private readonly demo: DemoService) {}

  @Post('load')
  @HttpCode(200)
  @ApiOperation({ summary: 'Загрузить явно помеченный демонстрационный набор (вымышленные данные)' })
  load() {
    return this.demo.load();
  }

  @Delete()
  @ApiOperation({ summary: 'Удалить только демонстрационные записи' })
  remove() {
    return this.demo.remove();
  }
}
