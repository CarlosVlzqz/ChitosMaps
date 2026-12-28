import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';

const mobile = fileURLToPath(new URL('.', import.meta.url));
const run = (file, args, cwd=mobile) => execFileSync(file, args, {cwd, stdio:'inherit'});

function configureAndroid() {
  const manifest = 'android/app/src/main/AndroidManifest.xml';
  const original = fs.readFileSync(manifest, 'utf8');
  const updated = original.replace(/android:allowBackup="true"/g, 'android:allowBackup="false"');
  if (!updated.includes('android:allowBackup="false"')) throw Error('Check Android backup settings.');
  if (original !== updated) fs.writeFileSync(manifest,updated);
}

function configureIos() {
  // Keep existing usage descriptions and signing settings.
  const plist = 'ios/App/App/Info.plist';
  const descriptions = {
    NSLocationWhenInUseUsageDescription: 'Show your position, check proximity alarms, and share only when you turn sharing on.',
    NSLocationAlwaysAndWhenInUseUsageDescription: 'Use location for an alarm or sharing that you explicitly enable.'
  };
  for (const [key, value] of Object.entries(descriptions)) {
    if (!fs.readFileSync(plist, 'utf8').includes('<key>'+key+'</key>'))
      run('/usr/bin/plutil',['-insert', key, '-string', value, plist]);
  }
}

export function sync(origin, target='android', execute=run) {
  if (!['android','ios','all'].includes(target)) throw Error('Choose android, ios or all.');
  if (!origin?.startsWith('https://') || !URL.canParse(origin) || new URL(origin).origin !== origin)
    throw Error('Set CHITOS_API_ORIGIN to the public HTTPS API origin without a path or trailing slash.');

  execute(process.execPath, ['../node_modules/@angular/cli/bin/ng.js', 'build', '--configuration=mobile',
    '--define=CHITOS_API_ORIGIN='+JSON.stringify(origin)], '../web');

  const cap = (...args) => execute('./node_modules/.bin/cap',args);
  for (const os of target === 'all' ? ['android', 'ios'] : [target]) {
    if (!fs.existsSync(os)) cap('add', os);
    if (os === 'android') configureAndroid();
    else configureIos();
    cap('sync',os);

    const registry = os === 'android' ? 'android/app/src/main/assets/capacitor.plugins.json'
      : 'ios/App/App/capacitor.config.json';
    if (!fs.readFileSync(registry, 'utf8').includes('ChitosStoragePlugin'))
      throw Error('ChitosStorage registration missing from ' + registry);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.chdir(mobile);
  sync(process.env.CHITOS_API_ORIGIN, process.argv[2]);
}
