import { Controller, Get, Param, Query } from '@nestjs/common';
import { ParseIdPipe } from '../common/id.pipe';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AnalyticsService } from './analytics.service';

@ApiTags('analytics')
@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get('dashboard')
  @ApiOperation({ summary: 'Сводная статистика и товары, требующие внимания' })
  dashboard() {
    return this.analytics.dashboard();
  }

  @Get('assessments')
  @ApiOperation({ summary: 'Оценка перспективности по правилам для ассортимента (?ids= — подмножество)' })
  assessments(@Query('ids') ids?: string) {
    return this.analytics.assessments(ids);
  }

  @Get('assessments/:id')
  @ApiOperation({ summary: 'Объяснимая оценка товара: вывод, факторы с видом достоверности, источники, следующие шаги' })
  assessment(@Param('id', ParseIdPipe) id: number) {
    return this.analytics.assessment(id);
  }

  @Get('compare')
  @ApiOperation({ summary: 'Сравнение 2–8 товаров по экономике и рынку (?ids=1,2,3)' })
  compare(@Query('ids') ids: string) {
    return this.analytics.compare(ids);
  }
}
