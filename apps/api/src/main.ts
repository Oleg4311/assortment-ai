import 'reflect-metadata';
import './config/load-dotenv';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { loadEnv } from './config/env';
import { DemoService } from './demo/demo.service';
import { setupApp } from './setup-app';

async function bootstrap(): Promise<void> {
  const env = loadEnv();
  const app = await NestFactory.create(AppModule);
  setupApp(app, env.CORS_ORIGIN);
  if (env.AUTO_SEED_DEMO) await app.get(DemoService).load();
  await app.listen(env.PORT, '0.0.0.0');
  new Logger('Bootstrap').log(`API запущен на порту ${env.PORT}, документация: /api/docs`);
}

bootstrap().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
