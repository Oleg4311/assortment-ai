import 'reflect-metadata';
import './config/load-dotenv';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { loadEnv } from './config/env';
import { DemoService } from './demo/demo.service';
import { FxService } from './market/fx.service';
import { setupApp } from './setup-app';

async function bootstrap(): Promise<void> {
  const env = loadEnv();
  const app = await NestFactory.create(AppModule);
  setupApp(app, env.CORS_ORIGIN);
  if (env.AUTO_SEED_DEMO) {
    if (env.APP_MODE === 'demo') {
      // демо-курсы берутся реальные (ЦБ РФ); при недоступности источника остаются «неизвестными»
      await app.get(FxService).syncFromCbr().catch((e: unknown) => new Logger('Bootstrap').warn(`Курсы не загружены: ${e instanceof Error ? e.message : String(e)}`));
    }
    await app.get(DemoService).load();
  }
  await app.listen(env.PORT, '0.0.0.0');
  new Logger('Bootstrap').log(`API запущен на порту ${env.PORT}, документация: /api/docs`);
}

bootstrap().catch((e) => {
  console.error(e);
  // отказ запуска (например, деморежим на базе владельца) должен завершать процесс, а не оставлять его висеть
  process.exit(1);
});
