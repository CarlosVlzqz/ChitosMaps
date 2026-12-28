// Keep all driver error details out of diagnostic output. They can contain connection data.
const {atlasPlaces} = require('./index.cjs');

async function check(uri, connect = atlasPlaces) {
  if (!uri) throw Error('Set MONGODB_URI in the backend environment first.');
  try {
    const store = connect(uri);
    try {
      await store.checkReadAccess();
    } finally {
      await store.close();
    }
  } catch (error) {
    if (error.code === 'MODULE_NOT_FOUND') throw Error('Run npm --prefix api/atlas install first.');
    if ([13, 18, 8000].includes(error.code)) throw Error('Check Atlas credentials and permissions on chitos.places.');
    throw Error('Atlas check failed. Check the SRV URI, DNS, network access list and TLS settings.');
  }
}

if (require.main === module) {
  check(process.env.MONGODB_URI).then(() => console.info('Atlas read access verified for chitos.places.'))
    .catch(error => {
      console.error(error.message);
      process.exitCode = 1;
    });
}
module.exports = {check};
