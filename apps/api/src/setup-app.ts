import { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AllExceptionsFilter } from './common/all-exceptions.filter';
import { serveStaticSite } from './common/static-site';

/** Общая настройка приложения для main.ts и тестов */
export function setupApp(app: INestApplication, corsOrigin: string): void {
  app.setGlobalPrefix('api');
  // API отдаёт только JSON; CSP для Swagger UI не навязываем, остальные защитные заголовки включены
  app.use(helmet({ contentSecurityPolicy: false }));
  // За обратным прокси (nginx) лимиты частоты должны считаться по реальному адресу клиента
  const hops = Number(process.env.TRUST_PROXY ?? 0);
  if (hops > 0) (app as NestExpressApplication).set('trust proxy', hops);
  if (process.env.STATIC_DIR) serveStaticSite(app as NestExpressApplication, process.env.STATIC_DIR);
  app.useGlobalFilters(new AllExceptionsFilter());
  app.enableCors({ origin: corsOrigin.split(',').map((s) => s.trim()) });
  const config = new DocumentBuilder()
    .setTitle('Ассортимент AI — API')
    .setDescription('REST API каталога, финансовой аналитики, рыночных данных и AI-анализа закупок.')
    .setVersion('1.0.0')
    .build();
  SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, config));
}
