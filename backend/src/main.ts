import { BadRequestException, Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { RequestTraceInterceptor } from './common/interceptors/request-trace.interceptor';

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create(AppModule);
  const configService = app.get(ConfigService);

  app.setGlobalPrefix('api');

  const corsOriginRaw = configService.get<string>(
    'CORS_ORIGIN',
    'http://localhost:4200',
  );
  const allowedOrigins = corsOriginRaw
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.enableCors({
    origin: allowedOrigins,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
    exposedHeaders: [
      'X-Request-Id',
      'X-Response-Time-Ms',
      'X-Cache',
      'X-Data-Source',
      'X-Cache-Key',
      'X-Cache-Ttl-Remaining',
      'X-Cache-Bypass-Reason',
    ],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
      exceptionFactory: (errors) =>
        new BadRequestException({
          message: 'Validation failed',
          details: errors.map((err) => ({
            field: err.property,
            constraints: Object.values(err.constraints ?? {}),
          })),
        }),
    }),
  );

  app.useGlobalInterceptors(new RequestTraceInterceptor());
  app.useGlobalFilters(new AllExceptionsFilter());

  const port = Number(configService.get<string>('PORT', '3000'));
  await app.listen(port);
  logger.log(`NestJS Inventory API running at http://localhost:${port}/api`);
}

bootstrap();
