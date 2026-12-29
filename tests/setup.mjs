import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs';
import {parseEnv} from 'node:util';
import {sync} from '../mobile/sync.mjs';
import {check} from '../api/atlas/check.cjs';
import {collectionPlaces} from '../api/atlas/index.cjs';
import {setup} from '../setup-env.mjs';

const origin = 'https://example.invalid';

test('environment setup keeps existing files and isolates public mobile settings', t => {
  const files = new Map();
  t.mock.method(console, 'log', () => {});
  t.mock.method(fs, 'writeFileSync', (url, content, options) => {
    assert.equal(options.mode, 0o600);
    assert.equal(options.flag, 'wx');
    if (files.has(url.href)) throw Object.assign(Error(), {code:'EEXIST'});
    files.set(url.href, content);
  });
  setup({});
  const api = new URL('../api/.env', import.meta.url).href;
  const mobile = new URL('../mobile/.env', import.meta.url).href;
  const settings = parseEnv(files.get(api));
  assert.ok([settings.TRIP_A,settings.TRIP_B].every(s => /^[\w-]{16,128}$/.test(s)));
  assert.ok(settings.TRIP_A !== settings.TRIP_B);
  assert.equal(settings.PORT, '3000');
  assert.ok(!('MONGODB_URI' in settings));
  assert.ok(files.get(mobile).includes('CHITOS_API_ORIGIN'));
  assert.ok(!/TRIP_[AB]|MONGODB_URI/.test(files.get(mobile)));
  files.set(api, 'keep');
  setup({});
  assert.equal(files.get(api), 'keep');
  assert.equal(process.exitCode ?? 0, 0);
});

test('Atlas URI goes only to the private backend settings', t => {
  const files = new Map();
  t.mock.method(console, 'log', () => {});
  t.mock.method(fs, 'writeFileSync', (url, content) => files.set(url.href, content));
  const uri = 'mongodb+srv://cluster.example.invalid/?retryWrites=true&w=majority';
  assert.throws(()=>setup({MONGODB_URI:uri+'\nPORT=1234'}), /SRV URI/);
  assert.throws(()=>setup({CHITOS_API_ORIGIN:uri}), /HTTPS API origin/);
  assert.equal(files.size, 0);
  setup({MONGODB_URI:uri, CHITOS_API_ORIGIN:origin});
  const api = parseEnv(files.get(new URL('../api/.env',import.meta.url).href));
  const mobile = parseEnv(files.get(new URL('../mobile/.env',import.meta.url).href));
  assert.equal(api.MONGODB_URI,uri);
  assert.deepEqual(mobile,{CHITOS_API_ORIGIN:origin});
});

test('default sync creates only Android, disables backups, and reuses the project on resync', t => {
  const commands = [];
  let manifest = '<application android:allowBackup="true"/>';
  let exists = false;
  const execute = (cmd, args) => {
    if (cmd === process.execPath) return;
    commands.push(args);
    if (args[0] === 'add') exists = true;
  };
  t.mock.method(fs, 'existsSync', path => {
    assert.equal(path, 'android');
    return exists;
  });
  t.mock.method(fs, 'readFileSync', path => {
    if (path === 'android/app/src/main/AndroidManifest.xml') return manifest;
    assert.equal(path, 'android/app/src/main/assets/capacitor.plugins.json');
    return 'ChitosStoragePlugin';
  });
  const write = t.mock.method(fs, 'writeFileSync', (path, data) => {
    assert.equal(path, 'android/app/src/main/AndroidManifest.xml');
    manifest = data;
  });
  sync(origin, undefined, execute);
  sync(origin, undefined, execute);
  assert.deepEqual(commands, [['add','android'],['sync','android'],['sync','android']]);
  assert.equal(write.mock.callCount(),1);
  assert.equal(manifest,'<application android:allowBackup="false"/>');
});

test('mobile build rejects invalid targets and non-origin settings before starting', () => {
  const execute = () => assert.fail('Unexpected build');
  assert.throws(()=>sync(origin,'unknown',execute), /Choose android/);
  for (const invalid of ['http://example.invalid', 'https://example.invalid/api', 'https://[']) {
    assert.throws(()=>sync(invalid,'android',execute), /CHITOS_API_ORIGIN/);
  }
});

test('Atlas check issues one read with an ID-only projection and closes the client', async () => {
  const calls = [];
  const store = collectionPlaces({
    async findOne(filter, options) { calls.push([filter,options.projection]); return null; }
  }, async () => { calls.push('closed'); });
  await check('test', ()=>store);
  assert.deepEqual(calls,[[{_id:''},{_id:1}],'closed']);
});

test('Atlas check closes on failure and omits driver details from errors', async () => {
  let closed = false;
  await assert.rejects(check('test', () => ({
    async checkReadAccess() { throw Object.assign(Error('private diagnostic'),{code:18}); },
    async close() { closed = true; }
  })), {message: 'Check Atlas credentials and permissions on chitos.places.'});
  assert.equal(closed,true);
  await assert.rejects(check(undefined), /MONGODB_URI/);
});
