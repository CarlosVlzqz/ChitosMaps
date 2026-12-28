import type { Fix, Platform } from './platform';

export type Point = {lat: number; lng: number};
export type Place = Point & {name: string; id: string};
export type Snapshot = {places: Place[]; me: number; revision?: string};
export type State = Snapshot & {other: Fix | null; now: number};
export type Alarm = {destination: Place; radius: number};
export const radii = [250, 500, 1000, 2000, 3000, 5000];

function record(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('Invalid data');
  return input as Record<string, unknown>;
}

function positive(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n >= 0;
}

export function point(input: unknown): Point {
  const {lat, lng} = record(input);
  if (typeof lat !== 'number' || typeof lng !== 'number' ||
      !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat)>90 || Math.abs(lng)>180)
    throw Error('Invalid coordinates');
  return {lat, lng};
}

function place(input: unknown): Place {
  const {id, name} = record(input);
  if (typeof id !== 'string' || !/^[\w-]{1,128}$/.test(id) ||
      typeof name !== 'string' || !name.trim() || name.length>80) throw Error('Invalid place');
  return {...point(input), id, name};
}

function snapshot(input: unknown): Snapshot {
  const {me, places, revision} = record(input);
  if ((me !== 0 && me !== 1) || !Array.isArray(places) ||
      (revision !== undefined && (typeof revision !== 'string' || !/^[a-f0-9]{64}$/.test(revision))))
    throw Error('Invalid saved places');
  const pins = places.map(place);
  if (new Set(pins.map(p => p.id)).size !== pins.length) throw Error('Duplicate places');
  return {me, revision, places: pins};
}

export function parseState(input: unknown, previous?: Snapshot, locationOnly = false): State {
  const raw = record(input);
  const {me, now, other} = raw;
  if (!positive(now) || (previous && previous.me !== me)) throw Error('Invalid device state');
  const pins = previous && (locationOnly ||
    (raw.places === undefined && previous.revision && raw.revision === previous.revision))
    ? previous : snapshot(raw);
  let fix: Fix | null = null;
  if (other !== null) {
    const {accuracy, at} = record(other);
    if (!positive(accuracy) || !positive(at) || at > now) throw Error('Invalid location');
    if (now-at < 60000) fix = {...point(other), accuracy, at};
  }
  return {me: pins.me, revision: pins.revision, places: pins.places, now, other: fix};
}

export class Unauthorized extends Error {}

export class TripApi {
  private writes = Promise.resolve();
  constructor(private readonly platform: Platform) {}

  // Serialize writes so a late refresh can never repopulate a cleared session.
  private enqueue(operation: () => Promise<void>) {
    const result = this.writes.then(operation);
    this.writes = result.catch(() => {});
    return result;
  }

  async restore() {
    const code = await this.platform.read('session');
    if (!code) return;
    const cache = await this.platform.read('places');
    const alarm = await this.platform.read('alarm');
    let pins: Snapshot | undefined;
    let selection: Alarm | undefined;
    try {
      if (cache) pins = snapshot(JSON.parse(cache));
      if (alarm) {
        const {destination, radius} = record(JSON.parse(alarm));
        if (typeof radius === 'number' && radii.includes(radius))
          selection = {destination: place(destination), radius};
      }
    } catch { /* Discard malformed cached data and refresh using the authenticated API. */ }
    return {code, pins, selection};
  }

  cache(state: Snapshot, loginCode?: string) {
    const data = JSON.stringify(snapshot(state));
    return this.enqueue(async () => {
      if (loginCode) await this.platform.clear();
      await this.platform.write('places', data);
      if (loginCode) await this.platform.write('session', loginCode);
    });
  }

  configure(alarm?: Alarm) {
    const value = alarm ? JSON.stringify({destination: place(alarm.destination), radius: alarm.radius}) : '';
    return this.enqueue(() => this.platform.write('alarm', value));
  }

  clear() { return this.enqueue(() => this.platform.clear()); }

  async request(key: string, path: string, method = 'GET', data?: unknown) {
    const response = await fetch(this.platform.origin + '/api/' + path, {
      method, headers: {Authorization: 'Bearer ' + key, 'Content-Type': 'application/json'},
      body: JSON.stringify(data), signal: AbortSignal.timeout(10000),
      redirect: 'error', credentials: 'omit', cache: 'no-store'
    });
    if (response.status === 401) throw new Unauthorized('Check your device code.');
    if (!response.ok) throw Error('Server unavailable.');
    return response;
  }
}
