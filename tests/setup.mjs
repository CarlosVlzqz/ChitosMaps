import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs';
import {sync} from '../mobile/sync.mjs';
import {check} from '../api/atlas/check.cjs';
import {collectionPlaces} from '../api/atlas/index.cjs';

const origin = 'https://example.invalid';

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
