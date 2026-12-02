import { Module } from '@nestjs/common';
import { AnalyticsModule } from '../analytics/analytics.module';
import { AiController } from './ai.controller';
import { AiService } from './ai.service';
import { OpenAiClient } from './openai.client';

@Module({
  imports: [AnalyticsModule],
  controllers: [AiController],
  providers: [AiService, OpenAiClient],
})
export class AiModule {}
