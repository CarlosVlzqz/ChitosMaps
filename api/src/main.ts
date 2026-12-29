import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { resolve } from 'node:path';
import { createPlaces } from './places';
import { Trips } from './trips';

@Module({
  controllers: [Trips],
  providers: [{ provide: 'PLACES', useFactory: createPlaces }]
})
class App {}

async function main() {
  const app = await NestFactory.create<NestExpressApplication>(App);
  app.enableShutdownHooks();
  app.enableCors({
    origin: ['capacitor://localhost', 'https://localhost'],
    methods: ['GET', 'POST', 'DELETE'],
    allowedHeaders: ['Authorization', 'Content-Type'],
    maxAge: 600
  });
  if (process.argv.includes('--swagger') && process.env.NODE_ENV !== 'production') {
    const { setupSwagger } = await import('./swagger');
    setupSwagger(app);
  }
  app.useStaticAssets(resolve(__dirname,'../../web/dist/web/browser'));
  await app.listen(Number(process.env.PORT || 3000), '127.0.0.1');
}
void main();
