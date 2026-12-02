import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AllExceptionsFilter } from './common/all-exceptions.filter';

/** Общая настройка приложения для main.ts и тестов */
export function setupApp(app: INestApplication, corsOrigin: string): void {
  app.setGlobalPrefix('api');
  app.useGlobalFilters(new AllExceptionsFilter());
  app.enableCors({ origin: corsOrigin.split(',').map((s) => s.trim()) });
  const config = new DocumentBuilder()
    .setTitle('Ассортимент AI — API')
    .setDescription('REST API каталога, финансовой аналитики, рыночных данных и AI-анализа закупок.')
    .setVersion('1.0.0')
    .build();
  SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, config));
}
