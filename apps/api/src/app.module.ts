import { Global, Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AiModule } from './ai/ai.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { ENV, loadEnv } from './config/env';
import { DemoController } from './demo/demo.controller';
import { DemoService } from './demo/demo.service';
import { HealthController } from './health.controller';
import { MarketModule } from './market/market.module';
import { PrismaService } from './prisma/prisma.service';
import { ProductsModule } from './products/products.module';
import { AuthGuard } from './auth/auth.guard';
import { DataVersionInterceptor, DataVersionService } from './common/data-version';
import { AuthModule } from './auth/auth.module';

const env = loadEnv();

@Global()
@Module({
  providers: [{ provide: ENV, useValue: env }, PrismaService, DataVersionService],
  exports: [ENV, PrismaService, DataVersionService],
})
class CoreModule {}

@Module({
  imports: [
    CoreModule,
    AuthModule,
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: env.GENERAL_RATE_LIMIT_PER_MIN }]),
    ProductsModule,
    MarketModule,
    AnalyticsModule,
    AiModule,
  ],
  controllers: [HealthController, DemoController],
  providers: [DemoService, { provide: APP_GUARD, useClass: ThrottlerGuard }, { provide: APP_GUARD, useClass: AuthGuard }, { provide: APP_INTERCEPTOR, useClass: DataVersionInterceptor }],
})
export class AppModule {}
