import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { logger: ['error', 'warn'] });
  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port);

  const region = process.env.AWS_REGION ?? 'us-east-1';
  const table = process.env.TABLE_NAME ?? 'social-feed';
  // eslint-disable-next-line no-console
  console.log(`\nsocial-feed API on http://localhost:${port}  (region ${region}, table ${table})`);
  // eslint-disable-next-line no-console
  console.log('Every call logs its real ConsumedCapacity below.\n');
}

bootstrap();
