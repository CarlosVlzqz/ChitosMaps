/** @typedef {{lat:number,lng:number}} Point */
/** @param {Point} a @param {Point} b */
export function meters(a,b) {
  const rad = Math.PI / 180;
  const h = Math.sin((b.lat-a.lat)*rad/2)**2 +
    Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((b.lng-a.lng)*rad/2)**2;
  return 12742000 * Math.asin(Math.sqrt(Math.min(1,h)));
}

/** @param {Set<string>} inside @param {string} id @param {number} distance */
export function entered(inside,id,distance,radius=500) {
  if (distance > radius * 1.2) inside.delete(id);
  if (distance > radius || inside.has(id)) return false;
  inside.add(id);
  return true;
}

/**
 * @param {Set<string>} inside
 * @param {Array<Point & {id:string,name:string}>} places
 * @param {string} target Empty for all saved pins.
 * @param {Point & {at:number}} fix
 * @param {number} now
 */
export function arrivals(inside,places,target,fix,now,radius=500) {
  if (now - fix.at > 30000) return [];
  return places.filter(p => (!target || p.id === target) &&
    entered(inside,p.id,meters(fix,p),radius)).map(p => p.name);
}

/** @param {string} query */
export function coordinates(query) {
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)\s*,\s*[+-]?(?:\d+\.?\d*|\.\d+)$/.test(query.trim())) return;
  const [lat,lng] = query.split(',').map(Number);
  if (Math.abs(lat)>90 || Math.abs(lng)>180) return null;
  return {lat,lng};
}

/**
 * @template {Point} T
 * @param {T[]} places
 * @param {Point} origin
 */
export function nearest(places,origin) {
  return [...places].sort((a,b)=>meters(origin,a)-meters(origin,b));
}
