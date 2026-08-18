import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // Global validation pipe
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,           // DTO'da olmayan alanları sil
      forbidNonWhitelisted: true, // Bilinmeyen alan gelirse hata fırlat
      transform: true,           // String'den number'a otomatik dönüşüm
      transformOptions: {
        enableImplicitConversion: true,
      },
    }),
  );

  // CORS (mobile app için)
  app.enableCors({
    origin: '*', // Production'da kısıtla
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'PUT', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  });

  // Global prefix
  app.setGlobalPrefix('api/v1');

  const port = process.env.PORT ?? 3000;
  await app.listen(port);

  console.log(`\n🚀 FİNANSİM API çalışıyor: http://localhost:${port}/api/v1`);
}

bootstrap();
