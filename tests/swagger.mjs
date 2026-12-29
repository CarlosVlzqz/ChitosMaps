import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {createRequire} from 'node:module';
import {IncomingMessage, ServerResponse} from 'node:http';
import {PassThrough} from 'node:stream';
import {Module, RequestMethod} from '@nestjs/common';
import {METHOD_METADATA, PATH_METADATA} from '@nestjs/common/constants.js';
import {NestFactory} from '@nestjs/core';
import {openApi} from '../api/src/openapi.ts';
import {setupSwagger} from '../api/src/swagger.ts';

process.env.TRIP_A = randomUUID();
process.env.TRIP_B = randomUUID();
const {Trips} = await import('../api/src/trips.ts');

test('Swagger covers every Nest route and requires a bearer device code', () => {
  const prefix = Reflect.getMetadata(PATH_METADATA, Trips);
  const routes = [];
  for (const name of Object.getOwnPropertyNames(Trips.prototype)) {
    const handler = Trips.prototype[name];
    const method = Reflect.getMetadata(METHOD_METADATA, handler);
    if (method === undefined) continue;
    const path = Reflect.getMetadata(PATH_METADATA, handler).replace(/:(\w+)/g,'{$1}');
    routes.push(RequestMethod[method] + ' /' + prefix + '/' + path);
  }
  const documented = Object.entries(openApi.paths).flatMap(([path, methods]) =>
    Object.entries(methods).map(([method, operation]) => {
      assert.ok(operation.responses[401]);
      assert.ok(!operation.security);
      return method.toUpperCase()+' '+path;
    }));
  assert.deepEqual(documented.sort(),routes.sort());
  assert.deepEqual(openApi.security,[{deviceCode:[]}]);
  assert.equal(openApi.components.securitySchemes.deviceCode.scheme,'bearer');
  for (const secret of [process.env.TRIP_A,process.env.TRIP_B])
    assert.ok(!JSON.stringify(openApi).includes(secret));
});

test('Swagger distinguishes optional place lists, missing partner fixes and optional timestamps', () => {
  const {State, Location, LocationUpdate} = openApi.components.schemas;
  assert.ok(!State.required.includes('places'));
  assert.equal(Location.properties.other.nullable,true);
  assert.ok(!LocationUpdate.required.includes('at'));
  assert.equal(LocationUpdate.properties.accuracy.minimum,0);
  assert.equal(openApi.paths['/api/state'].get.parameters[0].required,false);
});

// Exercise the Express middleware without opening a network port or using a real account.
async function request(app, url, headers = {}) {
  const stream = new PassThrough();
  const req = new IncomingMessage(stream);
  req.method = 'GET';
  req.url = url;
  req.headers = {host:'127.0.0.1:3000',...headers};
  const res = new ServerResponse(req);
  res.assignSocket(stream);
  const finished = once(res,'finish');
  app.getHttpAdapter().getInstance()(req,res);
  await finished;
  const response = stream.read().toString();
  stream.destroy();
  return {status:res.statusCode, body:response.slice(response.indexOf('\r\n\r\n')+4)};
}

test('local documentation serves the contract and rejects forwarded requests', async t => {
  class App {}
  Module({})(App);
  const app = await NestFactory.create(App,{logger:false});
  t.after(()=>app.close());
  setupSwagger(app);
  await app.init();
  const url = '/api/docs/openapi.json';
  const json = await request(app,url);
  assert.equal(json.status,200);
  assert.deepEqual(JSON.parse(json.body),openApi);
  assert.equal((await request(app,url,{host:'example.invalid'})).status,404);
  assert.equal((await request(app,'/api/docs',{'x-forwarded-for':'192.0.2.1'})).status,404);
  const ui = await request(app,'/api/docs');
  const fromApi = createRequire(new URL('../api/package.json', import.meta.url));
  try {
    fromApi.resolve('@nestjs/swagger');
  } catch {
    assert.equal(ui.status,503);
    assert.match(ui.body,/setup:swagger/);
    return;
  }
  assert.equal(ui.status,200);
  assert.match(ui.body,/swagger-ui-bundle\.js/);
  const init = await request(app,'/api/docs/swagger-ui-init.js');
  assert.equal(init.status,200);
  assert.ok(init.body.includes('/api/state'));
});
