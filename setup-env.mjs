import {randomBytes} from 'node:crypto';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';

function create(path, contents) {
  try {
    fs.writeFileSync(new URL(path, import.meta.url), contents, {flag: 'wx', mode: 0o600});
    console.log('Created', path);
  } catch (error) {
    if (error.code === 'EEXIST') {
      console.log('Kept existing', path);
    } else {
      console.error('Could not create', path, error.code);
      process.exitCode = 1;
    }
  }
}

export function setup({MONGODB_URI: uri, CHITOS_API_ORIGIN: origin}) {
  if (uri !== undefined && (!uri.startsWith('mongodb+srv://') || !URL.canParse(uri) ||
      !new URL(uri).hostname || /[\s#"\\]/.test(uri))) {
    throw Error('Expected a single MongoDB Atlas SRV URI. No files created.');
  }
  if (origin !== undefined && (!origin.startsWith('https://') || !URL.canParse(origin) ||
      new URL(origin).origin !== origin)) {
    throw Error('Expected a public HTTPS API origin without a trailing slash. No files created.');
  }

  const code = () => randomBytes(24).toString('base64url');
  create('api/.env', `# Private backend settings. Use the existing device codes for an existing deployment.
TRIP_A=${code()}
TRIP_B=${code()}
PORT=3000

# Leave commented for local JSON. To enable Atlas, supply the full SRV URI.
${uri ? 'MONGODB_URI="' + uri + '"' : '# MONGODB_URI='}
`);

  create('mobile/.env', `# Public build setting. Use the HTTPS origin of the Nest API.
${origin ? 'CHITOS_API_ORIGIN=' + origin : '# CHITOS_API_ORIGIN=https://map.example.org'}
`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) setup(process.env);
