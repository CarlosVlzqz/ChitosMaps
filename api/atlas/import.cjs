// Explicit, one-time cutover. Never re-import deleted pins on server restart.
const {filePlaces} = require('../dist/places.js');
const {atlasPlaces} = require('./index.cjs');
async function migrate() {
  const places = await filePlaces().list();
  const store = atlasPlaces(process.env.MONGODB_URI);
  try {
    await store.importMissing(places);
    console.info('Finished importing missing places.');
  } finally {
    await store.close();
  }
}
migrate().catch(() => {
  console.error('Import failed. Check the local places file and Atlas configuration.');
  process.exitCode = 1;
});
