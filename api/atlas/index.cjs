// @ts-check
/** @typedef {import('../src/places').Place} Place */

/** @param {string} uri */
function atlasPlaces(uri) {
  if (!uri.startsWith('mongodb+srv://') || /[?&](tls|ssl|tlsInsecure|tlsAllowInvalid\w+)=/i.test(uri)) {
    throw Error('Use an Atlas SRV connection with default TLS verification');
  }
  const { MongoClient } = require('mongodb');
  const client = new MongoClient(uri, {
    tls: true, maxPoolSize: 3, serverSelectionTimeoutMS: 5000, connectTimeoutMS: 5000
  });
  return collectionPlaces(client.db('chitos').collection('places'), () => client.close());
}

/**
 * @param {import('mongodb').Collection<{_id: string, name: string, lat: number, lng: number}>} collection
 * @param {() => Promise<void>} close
 */
function collectionPlaces(collection, close) {
  /** @param {Place} p */
  const document = p => ({_id: p.id, name: p.name, lat: p.lat, lng: p.lng});
  return {
    async checkReadAccess() {
      // An empty ID is invalid for a pin. Probe the ID index without scanning the collection.
      await collection.findOne({_id: ''}, {projection: {_id: 1}, maxTimeMS: 5000});
    },
    async list() {
      return collection.find({}, {projection: {name: 1, lat: 1, lng: 1}}).map(
        p => ({id: p._id, name: p.name, lat: p.lat, lng: p.lng})
      ).toArray();
    },
    /** @param {Place} place */
    async add(place) { await collection.insertOne(document(place)); },
    /** @param {string} id */
    async remove(id) { await collection.deleteOne({_id: id}); },
    /** @param {Place[]} places */
    async importMissing(places) {
      for (const p of places) {
        await collection.updateOne({_id: p.id}, {$setOnInsert: document(p)}, {upsert: true});
      }
    },
    close
  };
}
module.exports = {atlasPlaces, collectionPlaces};
