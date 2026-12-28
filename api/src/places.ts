import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { ServiceUnavailableException } from '@nestjs/common';

export type Place = { id: string; name: string; lat: number; lng: number };
export interface Places {
  list(): Promise<Place[]>;
  add(place: Place): Promise<void>;
  remove(id: string): Promise<void>;
  close(): Promise<void>;
}

// Project only saved-place fields. In particular, never copy an entire request to storage.
export function validatePlaces(input: unknown): Place[] {
  if (!Array.isArray(input)) throw Error('Invalid saved places');
  const ids = new Set<string>();
  return input.map(({id, name, lat, lng}: Place) => {
    if (typeof id !== 'string' || !/^[\w-]{1,128}$/.test(id) || ids.has(id) ||
        typeof name !== 'string' || !name.trim() || name.length > 80 ||
        !Number.isFinite(lat) || Math.abs(lat) > 90 ||
        !Number.isFinite(lng) || Math.abs(lng) > 180) throw Error('Invalid saved place');
    ids.add(id);
    return {id, name, lat, lng};
  });
}

export const placesFile = resolve(__dirname, '../data/places.json');

export function filePlaces(file = placesFile): Places {
  let places = existsSync(file) ? validatePlaces(JSON.parse(readFileSync(file,'utf8'))) : [];
  function save(next: Place[]) {
    mkdirSync(dirname(file), {recursive: true});
    writeFileSync(file + '.tmp', JSON.stringify(next), {mode: 0o600});
    renameSync(file + '.tmp', file);
    places = next;
  }
  return {
    async list() { return places; },
    async add(place) { save([...places, place]); },
    async remove(id) { save(places.filter(p => p.id !== id)); },
    async close() {}
  };
}

export function createPlaces(): Places {
  const uri = process.env.MONGODB_URI;
  if (uri === undefined) return filePlaces();
  // Driver installation is isolated so existing JSON deployments need no new packages.
  try {
    const { atlasPlaces }: { atlasPlaces(uri: string): Places } = require('../atlas');
    const store = atlasPlaces(uri);
    const unavailable = () => { throw new ServiceUnavailableException('Saved places unavailable'); };
    return {
      list: () => store.list().then(validatePlaces).catch(unavailable),
      add: p => store.add(p).catch(unavailable),
      remove: id => store.remove(id).catch(unavailable),
      close: () => store.close().catch(unavailable)
    };
  } catch {
    throw Error('Check Atlas configuration and the api/atlas driver installation.');
  }
}
