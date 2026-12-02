import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ParseIdPipe } from '../common/id.pipe';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ZodBody } from '../common/swagger';
import { AiService, analyzeSchema } from './ai.service';

const AI_LIMIT = Number(process.env.AI_RATE_LIMIT_PER_MIN ?? 5);

@ApiTags('ai')
@Controller('ai')
export class AiController {
  constructor(private readonly ai: AiService) {}

  @Get('status')
  @ApiOperation({ summary: 'Настроена ли интеграция с LLM (без раскрытия ключа)' })
  status() {
    return this.ai.status();
  }

  @Post('analyze')
  @HttpCode(200)
  @Throttle({ default: { limit: AI_LIMIT, ttl: 60_000 } })
  @ZodBody(analyzeSchema)
  @ApiOperation({
    summary: 'AI-анализ товара или группы товаров',
    description:
      'Идентичные входные данные не отправляются повторно: возвращается сохранённый результат (cached: true). force=true обходит кэш.',
  })
  analyze(@Body() body: unknown) {
    return this.ai.analyze(body);
  }

  @Get('runs')
  @ApiOperation({ summary: 'История AI-анализов (?productId=)' })
  runs(@Query('productId') productId?: string) {
    return this.ai.listRuns(productId);
  }

  @Get('runs/:id')
  run(@Param('id', ParseIdPipe) id: number) {
    return this.ai.getRun(id);
  }
}
