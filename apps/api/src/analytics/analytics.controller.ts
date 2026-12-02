import { Controller, Get, Query } from '@nestjs/common';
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

  @Get('compare')
  @ApiOperation({ summary: 'Сравнение 2–8 товаров по экономике и рынку (?ids=1,2,3)' })
  compare(@Query('ids') ids: string) {
    return this.analytics.compare(ids);
  }
}
