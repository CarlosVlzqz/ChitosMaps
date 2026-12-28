export type Permission = 'granted' | 'denied' | 'prompt' | 'unavailable' | 'approximate';
export type Access = {location: Permission; notifications: Permission};
export type StorageKey = 'session' | 'places' | 'alarm';
export type Fix = {lat: number; lng: number; accuracy: number; at: number};

export interface Platform {
  name: 'android' | 'ios' | 'web';
  origin: string;
  read(key: StorageKey): Promise<string | undefined>;
  write(key: StorageKey, value: string): Promise<void>;
  clear(): Promise<void>;
  permissions(request?: keyof Access): Promise<Access>;
  watch(next: (fix: Fix) => void, fail: (denied: boolean) => void): Promise<() => void>;
}

export const browser: Platform = {
  name: 'web',
  origin: '',
  async read(key) {
    return sessionStorage.getItem(key === 'session' ? 'trip' : 'chitos.' + key) ?? undefined;
  },
  async write(key, value) {
    sessionStorage.setItem(key === 'session' ? 'trip' : 'chitos.' + key, value);
  },
  async clear() {
    for (const key of ['trip', 'chitos.places', 'chitos.alarm']) sessionStorage.removeItem(key);
  },
  async permissions() {
    let location: Permission = 'unavailable';
    if (navigator.geolocation && isSecureContext) {
      try { location = (await navigator.permissions.query({name: 'geolocation'})).state; }
      catch { location = 'prompt'; }
    }
    // The foreground alarm uses Web Audio, never browser push notifications.
    return {location, notifications: 'unavailable'};
  },
  async watch(next, fail) {
    if (!navigator.geolocation || !isSecureContext) throw Error('GPS requires HTTPS');
    const id = navigator.geolocation.watchPosition(pos => {
      const {latitude: lat, longitude: lng, accuracy} = pos.coords;
      next({lat, lng, accuracy, at: pos.timestamp});
    }, err => fail(err.code === 1), {enableHighAccuracy: true, maximumAge: 0, timeout: 20000});
    return () => navigator.geolocation.clearWatch(id);
  }
};
