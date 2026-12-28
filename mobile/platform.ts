import {Capacitor, registerPlugin} from '@capacitor/core';
import {Geolocation, type Position} from '@capacitor/geolocation';
import {LocalNotifications} from '@capacitor/local-notifications';
import type {Permission, Platform, StorageKey} from '../web/src/platform';

declare const CHITOS_API_ORIGIN: string;

interface StorageBridge {
  read(options: {key: StorageKey}): Promise<{value?: string}>;
  write(options: {key: StorageKey; value: string}): Promise<void>;
  clear(): Promise<void>;
}

const name = Capacitor.getPlatform();
if (name !== 'ios' && name !== 'android') throw Error('Native build requires Capacitor');
if (new URL(CHITOS_API_ORIGIN).origin !== CHITOS_API_ORIGIN || !CHITOS_API_ORIGIN.startsWith('https://'))
  throw Error('Invalid API origin');
const storage = registerPlugin<StorageBridge>('ChitosStorage');

function permission(value: string): Permission {
  if (value === 'granted' || value === 'denied') return value;
  return 'prompt';
}

export const platform: Platform = {
  name,
  origin: CHITOS_API_ORIGIN,
  async read(key) {
    const {value} = await storage.read({key});
    if (!value) return;
    if (key !== 'session') return value;
    // Never send a device code from a previous installation to a different server.
    const session: unknown = JSON.parse(value);
    if (session && typeof session === 'object' && 'origin' in session &&
        session.origin === CHITOS_API_ORIGIN && 'code' in session &&
        typeof session.code === 'string') return session.code;
    await storage.clear();
    return;
  },
  write(key, value) {
    return storage.write({key, value: key === 'session'
      ? JSON.stringify({origin: CHITOS_API_ORIGIN, code: value}) : value});
  },
  clear: () => storage.clear(),
  async permissions(request) {
    const geo = await (request === 'location' ? Geolocation.requestPermissions()
      : Geolocation.checkPermissions()).catch(()=>undefined);
    const alerts = await (request === 'notifications' ? LocalNotifications.requestPermissions()
      : LocalNotifications.checkPermissions()).catch(()=>undefined);
    return {
      location: !geo ? 'unavailable' : geo.location !== 'granted' && geo.coarseLocation === 'granted'
        ? 'approximate' : permission(geo.location),
      notifications: alerts ? permission(alerts.display) : 'unavailable'
    };
  },
  async watch(next, fail) {
    const access = await this.permissions('location');
    if (access.location !== 'granted' && access.location !== 'approximate') {
      fail(access.location === 'denied');
      return () => {};
    }
    const id = await Geolocation.watchPosition({
      enableHighAccuracy: true, maximumAge: 0, timeout: 20000, minimumUpdateInterval: 3000
    }, (position: Position | null, error?: unknown) => {
      if (!position || error) {
        void this.permissions().then(status => fail(status.location === 'denied'));
        return;
      }
      const {latitude: lat, longitude: lng, accuracy} = position.coords;
      next({lat, lng, accuracy, at: position.timestamp});
    });
    return () => { void Geolocation.clearWatch({id}).catch(()=>fail(false)); };
  }
};
