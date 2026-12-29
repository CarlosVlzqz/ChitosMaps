import type {IncomingMessage, ServerResponse} from 'node:http';
import type {NestExpressApplication} from '@nestjs/platform-express';
import {openApi} from './openapi';

const route = '/api/docs';
const json = route + '/openapi.json';

function localOnly(req: IncomingMessage, res: ServerResponse, next: () => void) {
  if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(req.headers.host ?? '') ||
      req.headers.forwarded || req.headers['x-forwarded-for'] || req.headers['x-forwarded-host']) {
    res.writeHead(404).end();
    return;
  }
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Security-Policy', "connect-src 'self'; frame-ancestors 'none'");
  next();
}

export function setupSwagger(app: NestExpressApplication) {
  app.use(route, localOnly);
  const http = app.getHttpAdapter();
  http.get(json, (_req: IncomingMessage, res: ServerResponse) => http.reply(res, openApi, 200));

  // Keep the API and OpenAPI export usable in installations without the local UI tooling.
  try {
    require.resolve('@nestjs/swagger');
  } catch {
    http.get(route, (_req: IncomingMessage, res: ServerResponse) => {
      res.writeHead(503, {'Content-Type': 'text/plain; charset=utf-8'});
      res.end('Run npm run setup:swagger at the project root and restart development. OpenAPI JSON is available at ' + json);
    });
    return;
  }
  const {SwaggerModule} = require('@nestjs/swagger');
  SwaggerModule.setup(route, app, openApi, {
    raw: false,
    customSiteTitle: 'Chitos Maps API',
    swaggerOptions: {
      persistAuthorization: false,
      validatorUrl: null,
      queryConfigEnabled: false,
      displayRequestDuration: true
    }
  });
}
